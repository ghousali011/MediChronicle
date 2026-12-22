import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 850 },
    timezoneId: "Asia/Karachi",
  });
  p.setDefaultTimeout(8000);
  let processed = false;
  await p.route("**/api/*", async (r) => {
    const action = r.request().url().split("/").pop();
    const data = {
      me: { name: "Demo", email: "sample@example.com" },
      home: {
        profiles: [{ id: "d", data: { Name: "Demo", Relationship: "Self" } }],
      },
      list: {
        upload: { formats: ["image/jpeg"], limit: 2 },
        records: [
          {
            id: "rx",
            kind: "Prescription",
            date: "2026-01-01",
            data: { Medicines: "Demo medicine" },
            items: [
              {
                name: "Demo medicine",
                use: "Currently taking",
                strength: "5 mg",
              },
            ],
          },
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
    if (action === "addDocument") {
      const body = r.request().postDataBuffer().toString();
      assert.match(body, /2026-08-26T00:00/);
      assert.match(body, /2026-08-25T19:00/);
      processed = true;
    }
    return r.fulfill({ json: data[action] });
  });
  await p.goto("http://127.0.0.1:3169/");
  await p.getByText(/Past due date/).waitFor();
  await p.getByText("Upload prescription", { exact: true }).click();
  const file = p.locator("input[capture=environment]");
  await p.locator("dialog input[type=checkbox]").first().check();
  await p.locator("dialog input[type=checkbox]").last().check();
  await file.setInputFiles("public/icon-512.png");
  await p.getByRole("button", { name: "Rotate preview" }).click();
  await p.locator("dialog button[type=submit]").click();
  await p.getByText("Changes saved").waitFor();
  await p.getByLabel("Open menu").click();
  await p.getByText("Medications", { exact: true }).last().click();
  await p.getByLabel("Medication status").selectOption("Currently taking");
  await p.locator(".medicineTile").getByText("Demo medicine 5 mg").waitFor();
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  console.log("Passed camera input, resize, rotation and medicines");
} finally {
  await browser.close();
}
