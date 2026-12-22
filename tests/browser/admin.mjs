import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  for (const width of [1280, 390]) {
    const p = await browser.newPage({ viewport: { width, height: 850 } });
    p.setDefaultTimeout(8000);
    const session = {
      sessions: [{ id: "a", current: true, expires: new Date() }],
      permissions: { chat: true, document: true, sharedAI: true },
      history: [],
    };
    await p.route("**/api/*", (r) =>
      r.fulfill({
        json: {
          me: { admin: true },
          overview: { accounts: [], usage: [], keys: [], audit: [] },
          deployment: {
            at: new Date(),
            checks: [
              { name: "SMTP connection", ok: true },
              { name: "Scheduled tasks", ok: false, help: "Verify scheduler" },
            ],
          },
          operations: {
            at: new Date(),
            elapsed: 20,
            ready: 2,
            stats: [
              {
                provider: "Gemini",
                model: "test",
                outcome: "success",
                _count: 3,
                _sum: { tokens: 40, latency: 300 },
              },
            ],
          },
          auditHistory: [
            {
              id: "x",
              action: "admin login MFA",
              actor: "test",
              at: new Date(),
            },
          ],
          security: session,
          beginFactor: { ticket: "test", uri: "otpauth://totp/test" },
        }[r.request().url().split("/").pop()],
      }),
    );
    await p.goto("http://127.0.0.1:3169/admin");
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    await click("Operations");
    await click("Run checks");
    await p.getByText("Verify scheduler").waitFor();
    await p.getByText(/100% success/).waitFor();
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click("Audit logs");
    await p.getByText(/admin login MFA/).waitFor();
    await click("Security");
    await p.getByLabel("Current password").fill("synthetic");
    await click("Set up authenticator");
    await p.getByLabel("Authenticator code").waitFor();
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    console.log("Admin panels passed", width);
    await p.close();
  }
} finally {
  await browser.close();
}
