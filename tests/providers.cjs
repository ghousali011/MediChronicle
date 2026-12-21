// Loaded only by the isolated integration test server.
const { S3Client } = require("@aws-sdk/client-s3");
const store = new Map();
S3Client.prototype.send = async ({ input, constructor }) => {
  if (constructor.name === "PutObjectCommand") store.set(input.Key, input.Body);
  if (constructor.name === "DeleteObjectCommand") store.delete(input.Key);
  return { Body: { transformToByteArray: async () => store.get(input.Key) } };
};
const real = global.fetch;
let preferred;
global.fetch = async (url, options) => {
  if (!String(url).startsWith("https://generativelanguage.googleapis.com/"))
    return real(url, options);
  if (process.env.TEST_CALL_LOG)
    require("node:fs").appendFileSync(process.env.TEST_CALL_LOG, "call\n");
  if (!options.body)
    return Response.json({
      models: [
        {
          name: "models/gemini-test",
          supportedGenerationMethods: ["generateContent"],
        },
      ],
    });
  const key = options.headers["x-goog-api-key"];
  const body = options.body;
  if (body.includes("Connection check.")) {
    if (url.includes("gemini-denied:"))
      return Response.json({ error: { message: key } }, { status: 403 });
    if (url.includes("gemini-limited:"))
      return Response.json({}, { status: 429 });
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: { parts: [{ text: JSON.stringify({ ok: true }) }] },
        },
      ],
    });
  }
  if (body.includes("private-marker"))
    return Response.json({}, { status: 400 });
  if (body.includes("first question")) preferred = key;
  if (body.includes("quota question") && preferred === key)
    return Response.json({}, { status: 429 });
  if (body.includes("bad key")) return Response.json({}, { status: 401 });
  if (body.includes("safety test"))
    return Response.json({ candidates: [{ finishReason: "SAFETY" }] });
  const lab = {
    Laboratory: "Synthetic",
    Patient: null,
    Results: "Sample",
    Notes: null,
    Date: null,
    OCR: "Synthetic Sample",
    Uncertainty: "Date",
  };
  const value = body.includes("inlineData")
    ? body.includes("Doctor, Patient")
      ? {
          Doctor: "Synthetic Doctor",
          Patient: "Ali",
          Medicines: "DemoTab",
          Date: "2026-02-05",
          OCR: "Ali DemoTab",
        }
      : lab
    : { answer: key === preferred ? "preferred" : "alternate", sources: [1] };
  return Response.json({
    candidates: [
      {
        finishReason: "STOP",
        content: { parts: [{ text: JSON.stringify(value) }] },
      },
    ],
  });
};
