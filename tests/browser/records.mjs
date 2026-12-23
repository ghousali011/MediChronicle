import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  for (const width of [1280, 390]) {
    const p = await browser.newPage({
      viewport: { width, height: 820 },
      timezoneId: "Asia/Karachi",
    });
    p.setDefaultTimeout(8000);
    p.on("pageerror", (err) => console.error(err.message));
    const labs = ["14.2", "14.0", "12", "Negative"].map((value, i) => ({
      id: "L" + i,
      ...(i === 0
        ? {
            mime: "application/pdf",
            status: "verified",
            extraction: { OCR: "Sample transcription" },
          }
        : {}),
      profileId: "d",
      version: "ver",
      kind: "Lab",
      date: "2026-01-0" + (i + 1) + "T00:00",
      data: { Laboratory: "Sample", Results: value },
      items: [
        {
          name: i === 3 ? "Virus" : "Hb",
          unit: i === 2 ? "mg/dL" : "g/dL",
          value,
          range: "12–16",
          flag: "",
          specimen: "Blood",
        },
      ],
    }));
    let request;
    await p.route("**/api/*", async (r) => {
      const action = r.request().url().split("/").pop();
      const data = {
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
            ...labs,
          ],
          shares: [],
          reminders: [],
        },
        previewDocument: {
          extraction: {
            Date: "2026-08-26",
            Medicines: "Synthetic",
            Items: JSON.stringify([
              { name: "Test medicine", strength: "10 mg" },
            ]),
          },
        },
        reprocess: {
          reviewProof: "test-proof",
          extraction: {
            OCR: "Sample transcription",
            Date: "2024-10-17T16:55",
            Items: JSON.stringify(
              Array.from({ length: 13 }, (_, i) => ({
                name: "Demo " + i,
                value: "15",
                unit: "g/dl",
                range: "13 - 17",
                flag: i === 1 ? "L" : "",
              })),
            ),
          },
        },
        addDocument: {},
        revisions: [],
      };
      if (action === "addDocument")
        request = r.request().postDataBuffer().toString();
      return r.fulfill({ json: data[action] });
    });
    await p.goto("http://127.0.0.1:3169/");
    await p.getByText("Upload prescription", { exact: true }).click();
    await p.locator("dialog input[type=checkbox]").first().check();
    await p.locator("input[type=file]").setInputFiles({
      name: "sample.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4"),
    });
    await p.getByLabel("Related visit").selectOption("t");
    await p.getByLabel("Reported use").selectOption("Currently taking");
    await p.getByRole("button", { name: "Add medicine", exact: true }).click();
    await p.getByLabel("Medicine name").last().fill("Other medicine");
    await p.getByLabel("Reported use").last().selectOption("Not taken");
    const overflow = await p
      .locator("dialog")
      .evaluate((e) => e.scrollWidth - e.clientWidth);
    assert.ok(overflow < 3, "dialog overflow " + overflow);
    await p.locator("dialog button[type=submit]").click();
    await p.getByText("Changes saved").waitFor();
    assert.match(request, /"visitId":"t"/);
    assert.match(request, /"use":"Not taken"/);
    assert.match(request, /"use":"Currently taking"/);
    if (width === 390)
      await p.getByRole("button", { name: "Open menu" }).click();
    await p
      .getByRole("button", { name: /^Lab reports/ })
      .first()
      .click();
    await p.getByLabel("Compare test").waitFor();
    assert.equal(
      await p.locator('select[aria-label="Compare test"] option').count(),
      3,
    );
    assert.equal(
      await p.getByRole("img", { name: /Results in chronological/ }).count(),
      1,
    );
    await p.getByLabel("Compare test").selectOption({ index: 1 });
    assert.equal(
      await p.getByRole("img", { name: /Results in chronological/ }).count(),
      0,
    );
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await p.getByText("Reprocess document", { exact: true }).click();
    await p.getByText("Reformat saved text with Gemini").click();
    await p.locator("dialog .reviewRow").last().waitFor();
    assert.equal(await p.locator("dialog .reviewRow").count(), 13);
    assert.equal(await p.locator("dialog .printedFlag").count(), 1);
    assert.equal(
      await p.locator("dialog input[name=date]").inputValue(),
      "2024-10-17T16:55",
    );
    await p.getByLabel("Test name").first().fill("Reviewed");
    await p.locator(".reviewRow").first().getByText("Details").click();
    await p.locator(".reviewRow").first().getByLabel("Specimen").fill("Blood");
    assert.ok(
      await p
        .locator("dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
    );
    await p.keyboard.press("Escape");
    console.log("Passed", width);
    await p.close();
  }
} finally {
  await browser.close();
}
