import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 840 },
    timezoneId: "Asia/Karachi",
  });
  p.setDefaultTimeout(8000);
  let processed = 0,
    previews = 0,
    originals = 0;
  await p.route("**/api/*", async (r) => {
    const action = r.request().url().split("/").pop();
    if (action === "previewDocument") previews++;
    if (action === "saveOriginal") {
      const body = r.request().postDataBuffer().toString();
      assert.doesNotMatch(body, /"aiConsent"|"extraction"|"data"/);
      originals++;
      return r.fulfill({ json: {} });
    }
    if (action === "file")
      return r.fulfill({
        headers: { "Content-Disposition": "attachment" },
        body: "synthetic",
      });
    const data = {
      security: { sessions: [], permissions: {}, history: [] },
      export: {
        profiles: [
          { id: "d", records: [{ id: "file", mime: "application/pdf" }] },
        ],
      },
      me: { name: "Demo", email: "sample@example.com" },
      home: {
        profiles: [{ id: "d", data: { Name: "Demo", Relationship: "Self" } }],
      },
      list: {
        upload: { formats: ["application/pdf"], limit: 2 },
        records: [
          {
            id: "t",
            kind: "Visit",
            data: { Doctor: "Demo", "Follow-up": "2020-01-01" },
            date: "2020-01-01T00:00",
          },
        ],
        shares: [],
        reminders: [],
      },
      previewDocument: {
        extraction: { Date: "2026-08-26", Medicines: "Synthetic" },
      },
      addDocument: {},
    };
    if (
      action === "previewDocument" &&
      r.request().postDataBuffer().toString().includes("three.pdf")
    )
      return r.fulfill({ status: 422, json: { error: "No usable details" } });
    if (action === "addDocument") {
      const body = r.request().postDataBuffer().toString();
      if (processed === 2) {
        assert.match(body, /three.pdf/);
        assert.match(body, /"manual":true/);
        assert.match(body, /checked manually/);
        assert.doesNotMatch(body, /"extraction"/);
      } else {
        assert.match(body, /2026-08-26T00:00/);
        assert.match(body, /2026-08-25T19:00/);
      }
      processed++;
    }
    return r.fulfill({ json: data[action] });
  });
  await p.goto("http://127.0.0.1:3169/");
  await p.getByText(/Past due date/).waitFor();
  await p.getByText("Upload prescription", { exact: true }).click();
  const file = p.locator("input[type=file]");
  assert.equal(await file.isDisabled(), true);
  assert.equal(await file.getAttribute("accept"), "application/pdf");
  await p.getByText(/up to 2 MB/).waitFor();
  await p.locator("dialog input[type=checkbox]").first().check();
  await file.setInputFiles(
    ["one", "two", "three"].map((n) => ({
      name: n + ".pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4"),
    })),
  );
  await p.getByText("Continue in background").click();
  await p.getByText(/Review uploads · 2 ready/).click();
  await p.locator("dialog button[type=submit]").click();
  await p.getByText("two.pdf").waitFor();
  await p.locator("dialog button[type=submit]").click();
  await p.getByText("Enter manually and keep file").click();
  await p.locator('dialog [name="Notes"]').fill("checked manually");
  await p.locator("dialog button[type=submit]").click();
  await p.getByText("Changes saved").waitFor();
  assert.equal(processed, 3);
  const start = previews;
  const single = {
    name: "three.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  };
  await p.getByText("Upload prescription", { exact: true }).click();
  await p.getByRole("button", { name: "Add without extraction" }).click();
  assert.equal(await file.isDisabled(), false);
  await file.setInputFiles(single);
  await p.getByRole("button", { name: "Save file", exact: true }).click();
  await p.locator("dialog[open]").waitFor({ state: "hidden" });
  assert.equal(previews, start);
  assert.equal(originals, 1);
  await p.getByText("Upload lab report", { exact: true }).click();
  await p.locator("dialog input[type=checkbox]").first().check();
  await file.setInputFiles(single);
  await p.getByText("Retry extraction").waitFor();
  await p.getByRole("button", { name: "Add without extraction" }).click();
  await p.locator("dialog[open]").waitFor({ state: "hidden" });
  assert.equal(originals, 2);
  assert.equal(previews, start + 1);
  await p.getByLabel(/Notifications ·/).click();
  await p.getByText("Manage reminders", { exact: true }).click();
  await p.getByText("Add reminder").click();
  await p.locator("input[type=time]").waitFor();
  await p.getByText("Time (Asia/Karachi)").waitFor();
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.getByRole("button", { name: "Close", exact: true }).click();
  await p.getByLabel("Open menu").click();
  await p.getByText("Settings", { exact: true }).last().click();
  p.once("dialog", (d) => d.accept());
  const downloading = p.waitForEvent("download");
  await p.getByText(/Download complete history/).click();
  assert.equal((await downloading).suggestedFilename(), "MediChronicle.zip");
  await p.reload();
  await p.context().setOffline(true);
  await p.reload();
  await p.getByText(/You’re offline/).waitFor();
  console.log("Passed ZIP, offline, queue, notifications, clock, SW");
} finally {
  await browser.close();
}
