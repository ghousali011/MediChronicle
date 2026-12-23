// Keep provider response bodies and submitted credentials out of user-visible errors.
export const failures: Record<string, string> = {
  quota:
    "Gemini quota or rate limit reached. Check the project's limits in Google AI Studio.",
  invalid:
    "Google rejected the API key. Replace the key or check its restrictions.",
  permission:
    "Google denied access. Check project permissions, API restrictions and region.",
  unavailable:
    "Model unavailable for this key. Load the available models and select another.",
  server: "Google's Gemini service is temporarily unavailable.",
  network: "Could not connect to Gemini. Check server network access.",
  timeout: "Gemini timed out. Try again or choose a faster model.",
  request: "Gemini rejected the request. Check model input and JSON support.",
  refused: "Gemini declined the request.",
  documentFormat:
    "Gemini returned unreadable document data. Retry or enter details manually.",
  empty:
    "Gemini found no usable document details. Try a clearer scan or enter details manually.",
  truncated:
    "Gemini stopped before finishing the document. Try a shorter PDF or enter details manually.",
  malformed: "Gemini did not return the expected structured response.",
  decrypt:
    "The saved key cannot be decrypted. Restore KEY_SECRET or replace this key.",
};
export function classify(
  status: number,
  body: { error?: { details?: { reason?: string }[]; status?: string } },
) {
  const details = body?.error?.details;
  if (status === 429 || body?.error?.status === "RESOURCE_EXHAUSTED")
    return "quota";
  if (
    status === 401 ||
    (Array.isArray(details) &&
      details.some((d) => d?.reason === "API_KEY_INVALID"))
  )
    return "invalid";
  if (status === 404) return "unavailable";
  if (status === 403) return "permission";
  if (status >= 500) return "server";
  return "request";
}
