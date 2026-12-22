import { chromium } from "playwright";
import assert from "node:assert/strict";

export async function walkthrough(origin, person, token) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  try {
    const p = await browser.newPage();
    p.setDefaultTimeout(8000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    await p.goto(origin);
    await click("Create account");
    await p.locator("[name=email]").fill(person.email);
    await click("Send verification link");
    await p.getByText(/Check your inbox to finish registration/).waitFor();
    await p.goto("about:blank");
    await p.goto(origin + "/#verify=" + token());
    await p.locator("[name=name]").fill(person.name);
    await p.locator("[name=password]").fill(person.password);
    await click("Finish registration");
    await p.locator("[name=email]").fill(person.email);
    await p.locator("[name=password]").fill(person.password);
    await click("Sign in");
    await click("Add medical visit");
    await p.locator("dialog [name=Doctor]").fill("Synthetic Doctor");
    await click("Save visit");
    await p.getByText("Changes saved").waitFor();
    await click("Visits");
    await p.getByText("Synthetic Doctor", { exact: true }).first().waitFor();
    await click("AI assistant");
    await p.locator("textarea").last().fill("I have chest pain");
    await click("Send");
    await p
      .getByText(/If this is happening now/)
      .first()
      .waitFor();
    await click("New chat");
    await p.locator("textarea").last().fill("hello");
    await click("Send");
    await p
      .getByText(/How are you feeling today/)
      .first()
      .waitFor();
    await click("Share history");
    await p.locator("[name=record]").first().check();
    p.once("dialog", (d) => d.accept());
    const generated = p.waitForResponse((r) => r.url().endsWith("/api/share"));
    await click("Generate QR code");
    const { url } = await (await generated).json();
    const guest = await browser.newPage();
    guest.setDefaultTimeout(10000);
    await guest.goto(url);
    await guest.getByText("Recent history").waitFor();
    await click("Revoke access");
    await guest.getByText("Access expired or unavailable").waitFor();
    await guest.close();
    await click("My profiles");
    await click("Add family profile");
    await p.locator("dialog [name=Name]").fill("Synthetic Family");
    await click("Save profile");
    await p.getByText("Changes saved").waitFor();
    await click("Visits");
    await p.getByText(/No matching records for Synthetic Family/).waitFor();
    await click("Settings");
    await p.getByText("Signed-in sessions").waitFor();
    await click("Sign out");
    await p.getByText("Welcome back").waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
