import { check } from "./db";

// Use deployment configuration only. Never derive email or QR links from request headers.
export function appOrigin() {
  const productionHost =
    process.env.VERCEL_ENV === "production" &&
    process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const configured =
    process.env.APP_URL?.trim() ||
    (productionHost ? "https://" + productionHost : "");
  check(configured, "APP_URL is missing from this deployment.", 503);
  const value = configured.replace(/^(["'])(.*)\1$/, "$2").trim();
  const url = URL.parse(value);
  check(
    url &&
      /^https?:\/\/[^/?#\\\s@]+\/*$/i.test(value) &&
      (!process.env.VERCEL || url.protocol === "https:"),
    "Invalid APP_URL. Set the site origin without a path, query or fragment.",
    503,
  );
  return url.origin;
}

export function checkRequest(headers: Headers) {
  check(headers.get("x-mc") === "1", "Missing or invalid X-MC header.");
  const origin = headers.get("origin");
  check(
    origin && origin !== "null",
    "Request origin is missing or unavailable.",
  );
  check(
    origin === appOrigin(),
    "Request origin does not match the deployed APP_URL.",
  );
}
