// Loaded only by the isolated integration test server.
const { S3Client } = require("@aws-sdk/client-s3");
const store = new Map();
S3Client.prototype.send = async ({ input, constructor }) => {
  if (constructor.name === "PutObjectCommand") store.set(input.Key, input.Body);
  if (constructor.name === "DeleteObjectCommand") store.delete(input.Key);
  return { Body: { transformToByteArray: async () => store.get(input.Key) } };
};
const real = global.fetch;
let preferred, groqLimited;
global.fetch = async (url, options) => {
  if (String(url) === "https://api.groq.com/openai/v1/chat/completions") {
    const key = options.headers.Authorization;
    const body = JSON.parse(options.body);
    if (
      !key.startsWith("Bearer gsk_") ||
      !["qwen/qwen3.8-27b", "test/alternate"].includes(body.model) ||
      !body.messages[1].content ||
      options.body.includes("private-marker")
    )
      return Response.json({}, { status: 400 });
    if (body.messages[1].content.includes("groq-document")) {
      if (options.body.includes("inlineData"))
        return Response.json({}, { status: 400 });
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                Patient: "Lee",
                items: [
                  { name: "Hb", value: "11", unit: "g/dL", range: "12-16" },
                ],
              }),
            },
          },
        ],
      });
    }
    groqLimited ??= key;
    if (groqLimited === key) return Response.json({}, { status: 429 });
    return Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: {
            content: JSON.stringify({
              answer: "Groq reply",
              sources: [1, 999],
            }),
          },
        },
      ],
    });
  }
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
  const generation = JSON.parse(body).generationConfig;
  if (generation.responseSchema?.properties?.items) {
    if (
      body.includes("inlineData") ||
      !body.includes("transcription") ||
      generation.responseSchema.properties.items.items.properties.name.type !==
        "STRING"
    )
      return Response.json({}, { status: 400 });
    if (body.includes("groq-document"))
      return Response.json({}, { status: 503 });
    if (body.includes("repair-document")) {
      const items = [{ name: "Hb", value: "11", unit: "g/dL", range: "12-16" }];
      if (body.includes("Correct the listed omissions"))
        items.push({ name: "MCV", value: "88", unit: "fL", range: "83-101" });
      return Response.json({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [{ text: JSON.stringify({ Patient: "Lee", items }) }],
            },
          },
        ],
      });
    }
    const result = generation.responseSchema.properties.Results
      ? {
          Laboratory: "Synthetic",
          Patient: "Lee",
          items: [{ name: "Hb", value: "14.2", unit: "g/dL", range: "12–16" }],
        }
      : {
          Patient: "Ali",
          Doctor: "Synthetic Doctor",
          items: [{ name: "DemoTab", strength: "1 mg", use: "Completed" }],
        };
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: { parts: [{ text: JSON.stringify(result) }] },
        },
      ],
    });
  }
  if (
    !body.includes("inlineData") &&
    generation.responseSchema?.properties?.sources?.items?.type !== "INTEGER"
  )
    return Response.json({}, { status: 400 });
  if (body.includes("Connection check.")) {
    if (url.includes("gemini-denied:"))
      return Response.json({ error: { message: key } }, { status: 403 });
    if (url.includes("gemini-limited:"))
      return Response.json({}, { status: 429 });
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [
              {
                text: JSON.stringify(
                  body.includes("inlineData")
                    ? { ok: true }
                    : { answer: "ok", sources: [] },
                ),
              },
            ],
          },
        },
      ],
    });
  }
  if (
    body.includes("I took Panadol") ||
    body.includes("Which acetaminophen experiences")
  ) {
    const payload = JSON.parse(body);
    const { input } = JSON.parse(payload.contents[0].parts[0].text);
    if (!payload.generationConfig.responseSchema.properties.memory)
      return Response.json({}, { status: 400 });
    const reply = input.question.startsWith("Which acetaminophen")
      ? {
          answer:
            input.recall?.length === 1 &&
            input.recall[0].message.startsWith("I took Panadol")
              ? "Matched one"
              : "Incorrect recall",
          sources: [],
        }
      : {
          answer: "Noted",
          sources: [],
          memory: {
            quote: input.question,
            category: "Medication experience",
            medicine: "Panadol",
            effect: "felt better",
            reaction: "invented reaction",
          },
        };
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: { parts: [{ text: JSON.stringify(reply) }] },
        },
      ],
    });
  }
  if (body.includes("memory-check")) {
    const request = JSON.parse(body);
    const { input } = JSON.parse(request.contents[0].parts[0].text);
    const doctor =
      request.systemInstruction.parts[0].text.includes("Assist a clinician");
    const answer = doctor
      ? "doctor"
      : input.recall?.some((r) => r.message === "Earlier headache message")
        ? "on"
        : "off";
    if (
      input.records[0]?.data.Notes !== "Saved headache report" ||
      (doctor && input.recall)
    )
      return Response.json({}, { status: 400 });
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [{ text: JSON.stringify({ answer, sources: [1] }) }],
          },
        },
      ],
    });
  }
  if (body.includes("phase-seven trend")) {
    const { input } = JSON.parse(JSON.parse(body).contents[0].parts[0].text);
    if (
      input.earlier?.[0] !== "Show my latest lab report" ||
      input.history.length !== 8 ||
      input.records.length !== 2
    )
      return Response.json({}, { status: 400 });
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [
              {
                text: JSON.stringify({
                  answer: "Review [1, 2, 999]",
                  sources: [],
                }),
              },
            ],
          },
        },
      ],
    });
  }
  if (body.includes("private-marker"))
    return Response.json({}, { status: 400 });
  if (
    body.includes("Prepare a concise clinical handover") ||
    body.includes("phase4-question")
  ) {
    const { input } = JSON.parse(JSON.parse(body).contents[0].parts[0].text);
    if (
      input.focus !==
        (body.includes("phase4-question") ? "Lab trends" : "Handover") ||
      input.records.length !== 1 ||
      input.history?.length
    )
      return Response.json({}, { status: 400 });
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [
              {
                text: JSON.stringify({
                  answer: "Evidence [1] unknown [999]",
                  sources: [999],
                }),
              },
            ],
          },
        },
      ],
    });
  }
  if (body.includes("follow-up check")) {
    const { input } = JSON.parse(JSON.parse(body).contents[0].parts[0].text);
    if (
      input.history?.[0]?.answer !== "Earlier answer" ||
      input.records.length !== 1
    )
      return Response.json({}, { status: 400 });
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [
              {
                text: JSON.stringify({
                  answer: "Context received",
                  sources: [],
                }),
              },
            ],
          },
        },
      ],
    });
  }
  if (body.includes("synthetic-history")) {
    const request = JSON.parse(body);
    const { input } = JSON.parse(request.contents[0].parts[0].text);
    const chat = input.question.includes("prescription count");
    if (
      !request.systemInstruction.parts[0].text.includes(
        chat
          ? "question-specific evidence"
          : "one integrated clinical overview",
      )
    )
      return Response.json({}, { status: 400 });
    const ids = input.records
      ? input.records.flatMap((r) => [
          r.source,
          ...(r.repeats ?? []).map((x) => x.source),
        ])
      : input.briefs.flatMap((b) => b.sources);
    if (
      chat &&
      input.question.includes("duplicate") &&
      input.records?.length !== 1
    )
      return Response.json({}, { status: 400 });
    ids.sort((a, b) => a - b);
    const answer = input.partial
      ? "synthetic-history"
      : "Reviewed " + new Set(ids).size + " prescriptions";
    const sources = input.partial ? ids : [ids[0], ids.at(-1), 201];
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: { parts: [{ text: JSON.stringify({ answer, sources }) }] },
        },
      ],
    });
  }
  if (
    !body.includes("inlineData") &&
    url.endsWith("/gemini-other:generateContent")
  ) {
    return Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [
              { thought: true, text: "private reasoning" },
              { text: '{"answer":"Alternate ' },
              { text: 'model reply","sources":["1",1,900]}' },
            ],
          },
        },
      ],
    });
  }
  if (body.includes("simulate unavailable"))
    return Response.json({}, { status: 404 });
  if (body.includes("simulate outage"))
    return Response.json({}, { status: 503 });
  if (body.includes("first question")) preferred = key;
  if (body.includes("quota question") && preferred === key)
    return Response.json({}, { status: 429 });
  if (body.includes("bad key")) return Response.json({}, { status: 401 });
  if (body.includes("safety test"))
    return Response.json({ candidates: [{ finishReason: "SAFETY" }] });
  if (body.includes("inlineData")) {
    const schema = generation.responseSchema;
    if (
      !schema?.required.includes("OCR") ||
      schema.properties.OCR.type !== "STRING"
    )
      return Response.json({}, { status: 400 });
    const marker = Buffer.from(
      JSON.parse(body).contents[0].parts[1].inlineData.data,
      "base64",
    ).toString();
    const respond = (text) =>
      Response.json({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }],
      });
    if (marker.endsWith("groq-document") || marker.endsWith("repair-document"))
      return respond(
        JSON.stringify({
          OCR: marker + " Lee\nHb 11 g/dL 12-16\nMCV 88 fL 83-101",
        }),
      );
    if (marker.endsWith("always-empty")) return respond("{}");
    if (
      marker.endsWith("retry") &&
      !body.includes("Return only one JSON object.")
    )
      return respond("{");
    if (marker.endsWith("timeout-fallback")) {
      if (!url.includes("gemini-other:"))
        throw new DOMException("Timed out", "TimeoutError");
      if (process.env.SLOW_DOCUMENT_TEST) {
        await new Promise((resolve) => setTimeout(resolve, 19000));
        options.signal.throwIfAborted();
      }
    }
    if (marker.endsWith("switch") && !url.includes("gemini-other:"))
      return respond("bad");
    if (marker.endsWith("partial"))
      return respond(
        JSON.stringify(
          body.includes("Read this Lab")
            ? {
                Results: [{ test: "Hb", value: 0, unit: "g/dL" }],
                Notes: { sample: "synthetic" },
                Specimen: 5,
              }
            : {
                Medicines: [
                  { medicine: "Example", strength: 2, use: "Completed" },
                ],
                Instructions: ["one", "two"],
              },
        ),
      );
  }
  const value = body.includes("inlineData")
    ? {
        OCR: body.includes("Read this Lab")
          ? "Synthetic Sample Lee Hb 14.2 g/dL 12–16"
          : "Synthetic Doctor Ali DemoTab 1 mg",
      }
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
