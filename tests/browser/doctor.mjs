import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  // Full Chromium includes the PDF viewer. Headless Shell can download PDFs instead.
  ...(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : { channel: "chromium" }),
});
try {
  for (const width of [1280, 390]) {
    const p = await browser.newPage({ viewport: { width, height: 850 } });
    const pdf = await p.pdf();
    p.setDefaultTimeout(15000);
    let restricted = false,
      calls = [],
      expired = false;
    await p.route("**/api/*", async (route) => {
      const b = route.request().postDataJSON(),
        action = route.request().url().split("/").pop();
      if (action === "sharedFile" && b.ref === "1")
        return route.fulfill({ contentType: "application/pdf", body: pdf });
      if (action === "sharedFile")
        return route.fulfill({
          contentType: "image/png",
          body: Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
            "base64",
          ),
        });
      if (action === "sharedAsk") calls.push(b);
      await route.fulfill({
        status: expired ? 410 : 200,
        json:
          action === "shared"
            ? {
                data: {
                  Name: "Ali",
                  Gender: "Male",
                  Allergies: "Penicillin",
                  Conditions: "Asthma",
                },
                snapshot: "s",
                scope: restricted
                  ? []
                  : ["Questions", "Summary", "Handover", "Originals"],
                expires: new Date(Date.now() + 3600000),
                records: Array.from({ length: 8 }, (_, i) => ({
                  items:
                    i === 1
                      ? [
                          {
                            name: "Hb",
                            value: "14",
                            unit: "g/dL",
                            collected: "2026-01-01",
                            flag: "H",
                          },
                          {
                            name: "Hb",
                            value: "12",
                            unit: "g/dL",
                            collected: "2025-05-01",
                          },
                        ]
                      : [],
                  mime:
                    i === 1
                      ? "application/pdf"
                      : i === 0 || i === 7
                        ? "image/png"
                        : null,
                  kind: i === 1 ? "Lab" : "Prescription",
                  date: "2026-01-0" + (8 - i),
                  data:
                    i === 1
                      ? { Laboratory: "Clinic", Results: "Normal" }
                      : {
                          Doctor: "Dr Smith",
                          Medicines: i === 7 ? "Panadol" : "Test",
                        },
                  source: i + 1,
                  ref: String(i),
                })),
              }
            : { question: b.question, answer: "Reply text", sources: [1] },
      });
    });
    await p.goto("http://127.0.0.1:3169/shared#abc");
    const click = async (name) => {
      if (
        width === 390 &&
        ["Overview", "Handover", "Document gallery"].includes(name)
      )
        await p.getByLabel("Toggle navigation").click();
      await p.getByRole("button", { name, exact: true }).first().click();
    };
    await p.getByText("Recent history").waitFor();
    await p.getByLabel("Activity window").selectOption("12");
    await p.getByLabel("Activity record type").selectOption("Lab");
    await p.locator(".monthBars button:enabled").click();
    assert.equal(await p.locator(".monthDetails button").count(), 1);
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await p.locator(".monthDetails button").click();
    await click("Close");
    if (width === 390) await p.getByLabel("Toggle navigation").click();
    await p
      .getByRole("button", { name: /Lab reports/ })
      .first()
      .click();
    await p.getByText("Lab trends").waitFor();
    await p.getByLabel("Lab history window").selectOption("30");
    await p.getByText(/Charts require/).waitFor();
    await p.getByLabel(/List only results/).check();
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click("Overview");

    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click("AI summary");
    await click("Generate summary");
    await p.getByText("Reply text").waitFor();
    assert.equal(await p.locator(".entry").count(), 4);
    assert.equal(await p.getByText("Medical visits").count(), 0);
    await p.getByLabel("Search all shared records").fill("Panadol");
    await p
      .getByRole("button", { name: /Prescriptions.*1/ })
      .first()
      .click();
    assert.equal(await p.locator(".entry").count(), 1);
    await p.locator(".entry").click();
    await p.getByAltText("Original shared document").waitFor();
    await click("Close");
    await click("Overview");
    await p.getByText("Reply text").waitFor();
    assert.equal(calls.length, 1);
    await click("Clinical review");
    await p.locator(".reviewList input").nth(0).check();
    await p.locator(".reviewList input").nth(1).check();
    await click("Prepare comparison in chat");
    assert.match(
      await p.getByLabel("Question", { exact: true }).inputValue(),
      /Compare sources/,
    );
    await click("Close chat");
    await click("Handover");
    await click("Draft AI handover");
    await p.locator(".report").getByText("Reply text").waitFor();
    await p.evaluate(() => {
      window.print = () => {
        window.printState = [
          location.hash,
          document.body.classList.contains("printingHandover"),
        ];
      };
    });
    await click("Print or save PDF");
    await p.waitForFunction(() => window.printState);
    assert.deepEqual(await p.evaluate(() => window.printState), ["", true]);
    assert.equal(new URL(p.url()).hash, "#abc");
    await click("Overview");
    await click("Ask AI");
    for (const q of ["medicine", "which one?"]) {
      await p.getByLabel("Question", { exact: true }).fill(q);
      await click("Send");
      await p
        .locator(".chatLog strong")
        .getByText(q, { exact: true })
        .waitFor();
    }
    assert.equal(calls.at(-1).history.length, 1);
    await p.locator(".chatLog").getByText("Source 1").first().click();
    await click("Close");
    await click("New chat");
    await p.getByLabel("Conversations").selectOption("0");
    await p.locator(".chatLog strong").last().waitFor();
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click("Close chat");
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click("Document gallery");
    await p.locator(".mcTiles button").first().waitFor();
    for (const tile of await p.locator(".mcTiles button").all()) {
      await tile.scrollIntoViewIfNeeded();
      await tile.locator("img").waitFor();
    }
    assert.equal(await p.locator(".mcTiles img").count(), 3);
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await p.locator(".mcTiles button").first().click();
    await p.locator(".mcSurface img").waitFor();
    if (width === 390) {
      const box = await p.locator(".mcSurface").boundingBox();
      await p.mouse.move(box.x + 200, box.y + 80);
      await p.mouse.down();
      await p.mouse.move(box.x + 50, box.y + 80);
      await p.mouse.up();
    } else await p.keyboard.press("ArrowRight");
    await p.locator('.mcSurface img[alt*="2026-01-01"]').waitFor();
    await click("Compare");
    await p.locator(".mcSurface img").nth(1).waitFor();
    await p.keyboard.press("Escape");
    const opened = p.waitForEvent("popup");
    await p.locator(".mcTiles button").nth(1).click();
    const tab = await opened;
    await tab.waitForURL(/^blob:/);
    await tab.close();
    await p.getByLabel("Search documents").fill("Panadol");
    assert.equal(await p.locator(".mcTiles button").count(), 1);
    restricted = true;
    await p.reload();
    await p.getByText("Recent history").waitFor();
    for (const name of ["Ask AI", "Handover", "AI summary", "Document gallery"])
      assert.equal(
        await p
          .getByRole("button", { name, exact: true, includeHidden: true })
          .count(),
        0,
      );
    expired = true;
    await p
      .getByText("Access expired or unavailable")
      .waitFor({ timeout: 7000 });
    console.log("Passed", width);
    await p.close();
  }
} finally {
  await browser.close();
}
