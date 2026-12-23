import { URI } from "otpauth";
import { execFileSync } from "node:child_process";
import { SMTPServer } from "smtp-server";
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  renameSync,
  mkdtempSync,
  rmSync,
  existsSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { Client } from "pg";
import { setTimeout as delay } from "node:timers/promises";
const origin = "http://127.0.0.1:3137";
function session() {
  let cookie = "";
  return async (action, body = {}, status = 200, file) => {
    if (["ask", "extract", "previewDocument"].includes(action))
      body = {
        aiConsent: action === "ask" ? "chat-v1" : "document-v1",
        ...body,
      };
    const form = new FormData();
    if (file) {
      form.set("file", file);
      form.set("body", JSON.stringify(body));
    }
    const r = await fetch(origin + "/api/" + action, {
      method: "POST",
      body: file ? form : JSON.stringify(body),
      headers: { cookie, origin, "x-mc": "1" },
    });
    if (r.headers.has("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    const result = r.headers.has("content-disposition")
      ? await r.text()
      : await r.json();
    assert.equal(r.status, status, action + " " + (result.error || ""));
    return result;
  };
}
test("MediChronicle isolated PostgreSQL integration", async (t) => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(
    ["127.0.0.1", "localhost"].includes(url.hostname) &&
      url.pathname.endsWith("_test"),
  );
  const sql = new Client({ connectionString: url.href });
  await sql.connect();
  const schema = "test_" + randomBytes(8).toString("hex");
  await sql.query("CREATE SCHEMA " + schema + "; SET search_path TO " + schema);
  t.after(async () => {
    await sql.query("DROP SCHEMA " + schema + " CASCADE");
    await sql.end();
  });
  await sql.query(
    readFileSync("prisma/migrations/001_init/migration.sql", "utf8"),
  );
  await sql.query(
    readFileSync(
      "prisma/migrations/002_pending_registration/migration.sql",
      "utf8",
    ),
  );
  await sql.query(
    readFileSync("prisma/migrations/003_file_cleanup/migration.sql", "utf8"),
  );
  await sql.query(
    readFileSync(
      "prisma/migrations/004_clinical_records/migration.sql",
      "utf8",
    ),
  );
  await sql.query(
    readFileSync("prisma/migrations/005_security/migration.sql", "utf8"),
  );
  url.searchParams.set("options", "-c search_path=" + schema);
  const local = process.env.TEST_STORAGE !== "r2";
  const root = mkdtempSync(join(tmpdir(), "mc-files-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const inbox = new Map();
  const rejectAddress = randomUUID() + "@example.com";
  const smtp = new SMTPServer({
    disabledCommands: ["AUTH", "STARTTLS"],
    hideSTARTTLS: true,
    onData(stream, session, done) {
      let body = "";
      stream.on("data", (chunk) => {
        body += chunk;
      });
      stream.on("end", () => {
        if (session.envelope.rcptTo[0].address === rejectAddress)
          return done(new Error("Simulated rejection"));
        inbox.set(session.envelope.rcptTo[0].address, body);
        done();
      });
    },
  });
  await new Promise((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  t.after(() => smtp.close());
  const callLog = join(root, "gemini-calls");
  const env = {
    TEST_CALL_LOG: callLog,
    ...process.env,
    STORAGE_PROVIDER: local ? "local" : "r2",
    LOCAL_UPLOAD_DIR: join(root, "uploads"),
    DB_SCHEMA: schema,
    APP_URL: `  "${origin}/"  `,
    DATABASE_URL: url.href,
    KEY_SECRET: randomBytes(32).toString("hex"),
    SESSION_SECRET: randomBytes(32).toString("hex"),
    CRON_SECRET: randomUUID(),
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtp.server.address().port),
    SMTP_USER: "",
    SMTP_PASS: "",
    SMTP_SECURE: "false",
    EMAIL_FROM: "sender@example.com",
    R2_ACCOUNT_ID: "test",
    R2_BUCKET: "test",
    R2_ACCESS_KEY_ID: "test",
    R2_SECRET_ACCESS_KEY: "test",
  };
  await t.test(
    "read-only migration verifier accepts matching ledger and rejects drift",
    async () => {
      // The integration suite applies SQL directly. This isolated fixture exercises ledger checks.
      await sql.query(
        'CREATE TABLE "_prisma_migrations"(migration_name text,checksum text, finished_at timestamptz,rolled_back_at timestamptz)',
      );
      for (const name of readdirSync("prisma/migrations").filter((n) =>
        /^\d+_/.test(n),
      )) {
        const checksum = createHash("sha256")
          .update(readFileSync("prisma/migrations/" + name + "/migration.sql"))
          .digest("hex");
        await sql.query(
          'INSERT INTO "_prisma_migrations" VALUES ($1,$2,now(),null)',
          [name, checksum],
        );
      }
      const verify = () =>
        execFileSync(process.execPath, ["scripts/verify-migrations.mjs"], {
          env,
          stdio: "pipe",
          timeout: 15000,
        });
      assert.match(verify().toString(), /Verified migration ledger/);
      const {
        rows: [first],
      } = await sql.query(
        'SELECT * FROM "_prisma_migrations" ORDER BY migration_name LIMIT 1',
      );
      const changeChecksum = (value) =>
        sql.query(
          'UPDATE "_prisma_migrations" SET checksum=$1 WHERE migration_name=$2',
          [value, first.migration_name],
        );
      await changeChecksum("invalid");
      assert.throws(verify);
      await changeChecksum(first.checksum);
    },
  );
  const server = spawn(
    process.execPath,
    [
      "--require",
      "./tests/providers.cjs",
      "node_modules/next/dist/bin/next",
      "start",
      "-p",
      "3137",
      "-H",
      "127.0.0.1",
    ],
    { env, stdio: "inherit" },
  );
  t.after(() => server.kill());
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw Error("Test server failed");
    if (await fetch(origin).catch(() => false)) break;
    await delay(200);
  }
  await t.test(
    "normalized application URL still rejects foreign origins and missing headers",
    async () => {
      for (const [headers, message] of [
        [
          { origin: "https://another.vercel.app", "x-mc": "1" },
          /does not match/,
        ],
        [{ "x-mc": "1" }, /origin is missing/],
        [{ origin }, /X-MC/],
      ]) {
        const r = await fetch(origin + "/api/me", {
          method: "POST",
          headers,
          body: "{}",
        });
        assert.equal(r.status, 403);
        assert.match((await r.json()).error, message);
      }
    },
  );
  const a = session(),
    b = session(),
    admin = session(),
    guest = session();
  const user = () => ({
    name: "Synthetic",
    email: randomUUID() + "@example.com",
    password: randomUUID(),
  });
  const first = user(),
    second = user(),
    staff = user();
  await guest("home", {}, 401);
  function emailToken(email, purpose) {
    const message = inbox.get(email);
    const prefix = origin + "/#" + purpose + "=";
    assert.ok(message?.includes(prefix));
    const token = message.split(prefix)[1].split(/\s/)[0];
    assert.equal(token.length, 43);
    return token;
  }
  async function noAccount(email) {
    const result = await sql.query('SELECT 1 FROM "Account" WHERE email=$1', [
      email,
    ]);
    assert.equal(result.rowCount, 0);
  }
  async function register(client, person) {
    await client("register", { email: person.email });
    await noAccount(person.email);
    await client("login", person, 401);
    const token = emailToken(person.email, "verify");
    await client("verify", {
      token,
      name: person.name,
      password: person.password,
    });
    await client("verify", { token }, 403);
    await client("login", person);
  }
  await t.test(
    "delivery failure and expired or superseded links leave no account",
    async () => {
      await guest("register", { email: rejectAddress }, 503);
      await noAccount(rejectAddress);
      assert.equal(
        (
          await sql.query(
            'SELECT 1 FROM "PendingRegistration" WHERE email=$1',
            [rejectAddress],
          )
        ).rowCount,
        0,
      );
      const person = user();
      await guest("register", person);
      const old = emailToken(person.email, "verify");
      await guest("register", person);
      await guest("verify", { ...person, token: old }, 403);
      const token = emailToken(person.email, "verify");
      await sql.query(
        'UPDATE "PendingRegistration" SET expires=now() WHERE email=$1',
        [person.email],
      );
      await guest("verify", { ...person, token }, 403);
      await noAccount(person.email);
    },
  );
  await t.test(
    "six-character passwords, normalized email, legacy recovery and session invalidation",
    async () => {
      const person = { ...user(), password: "Six!42" },
        client = session();
      await client("register", {
        email: " " + person.email.toUpperCase() + " ",
      });
      const token = emailToken(person.email, "verify");
      await client("verify", { ...person, password: "short", token }, 400);
      await noAccount(person.email);
      await client("verify", { ...person, token });
      await client("login", {
        ...person,
        email: " " + person.email.toUpperCase() + " ",
      });
      const before = await client("home");
      await sql.query('UPDATE "Account" SET verified=false WHERE email=$1', [
        person.email,
      ]);
      await client("home", {}, 401);
      await client("login", person, 403);
      await client("forgot", person);
      const reset = emailToken(person.email, "reset");
      await client("reset", { token: reset, password: "short" }, 400);
      await client("reset", { token: reset, password: "New!42" });
      await client("login", { ...person, password: "New!42" });
      assert.deepEqual(await client("home"), before);
    },
  );
  await t.test(
    "SMTP verification and one-time reset invalidate existing sessions",
    async () => {
      const person = user(),
        client = session();
      await register(client, person);
      await guest("forgot", { email: person.email });
      const token = emailToken(person.email, "reset"),
        password = randomUUID();
      await guest("reset", { token, password });
      await guest("reset", { token, password }, 403);
      await client("home", {}, 401);
      await client("login", person, 401);
      await client("login", { ...person, password });
    },
  );
  if (process.env.BROWSER_E2E === "1")
    await t.test(
      "browser registration, visit, chat, revocation, profile isolation and logout",
      async () => {
        const { walkthrough } = await import("./browser/account.mjs");
        const person = user();
        await walkthrough(origin, person, () =>
          emailToken(person.email, "verify"),
        );
      },
    );
  await register(a, first);
  await register(b, second);
  await register(admin, staff);
  await sql.query('UPDATE "Account" SET admin=true WHERE email=$1', [
    staff.email,
  ]);
  await t.test("administrator code required and consumed once", async () => {
    await admin("overview", {}, 401);
    const { challenge } = await admin("login", staff);
    assert.equal(challenge.length, 43);
    const code = inbox.get(staff.email).match(/code is (\d{8})/)[1];
    await admin("adminCode", { token: challenge, code: "00000000" }, 403);
    await admin("overview", {}, 401);
    await admin("adminCode", { token: challenge, code });
    await guest("adminCode", { token: challenge, code }, 403);
  });
  await t.test(
    "production diagnostics are admin-only and contain no credentials",
    async () => {
      await guest("deployment", {}, 401);
      await a("deployment", {}, 403);
      const before = inbox.size;
      const { checks } = await admin("deployment");
      for (const label of [
        "Migration history",
        "Database tables",
        "SMTP connection",
        "Document write, read and deletion",
        "Server secrets",
      ])
        assert.equal(checks.find((c) => c.name === label)?.ok, true, label);
      assert.equal(checks.find((c) => c.name === "AI task routing").ok, false);
      assert.equal(inbox.size, before);
      for (const value of [
        env.DATABASE_URL,
        env.SESSION_SECRET,
        env.KEY_SECRET,
        staff.email,
        first.email,
      ])
        assert.ok(!JSON.stringify(checks).includes(value));
    },
  );
  await t.test(
    "registration gives an existing account the same response without issuing a new link",
    async () => {
      const previous = inbox.get(first.email);
      assert.deepEqual(
        await guest("register", { email: first.email }),
        await guest("register", { email: user().email }),
      );
      assert.equal(inbox.get(first.email), previous);
    },
  );
  await t.test(
    "admin model discovery, generation and redacted test failures",
    async () => {
      const key = randomUUID();
      await guest("testKey", { key, model: "gemini-test" }, 401);
      await a("discoverModels", { key }, 403);
      const listing = await admin("discoverModels", { key });
      assert.deepEqual(listing.models, ["gemini-test"]);
      const result = await admin("testKey", {
        key,
        model: "models/gemini-test",
        image: true,
      });
      assert.match(result.message, /passed image/);
      for (const [model, code] of [
        ["gemini-denied", 403],
        ["gemini-limited", 429],
      ]) {
        const error = await admin("testKey", { key, model }, 422);
        assert.ok(error.error.includes(String(code)));
        assert.ok(!JSON.stringify(error).includes(key));
      }
    },
  );
  await t.test(
    "saving key permissions and routing makes zero Gemini calls even during cooldown",
    async () => {
      const calls = () =>
        readFileSync(callLog, "utf8").trim().split("\n").length;
      const before = calls();
      const key = randomUUID();
      await admin("addKey", {
        label: "Offline",
        key,
        models: ["gemini-denied"],
        enabled: true,
      });
      const { keys, config } = await admin("overview");
      const id = keys[0].id;
      const models = [
        "gemini-denied",
        "gemini-limited",
        ...Array.from({ length: 21 }, (_, i) => "gemini-example-" + i),
      ];
      await admin("updateKey", { id, models, enabled: true });
      await admin("updateKey", { id, models, enabled: false });
      await sql.query('UPDATE "ApiKey" SET cooldown=$1 WHERE id=$2', [
        new Date(Date.now() + 60000),
        id,
      ]);
      await admin("updateKey", { id, models, enabled: true });
      const saved = (await admin("overview")).keys[0];
      assert.deepEqual(saved.models, models);
      assert.ok(saved.enabled && Date.parse(saved.cooldown) > Date.now());
      await admin("configure", {
        data: {
          ...config,
          models: [...config.models, ...models],
          mapping: { ...config.mapping, Question: "gemini-limited" },
        },
      });
      assert.equal(
        (await admin("overview")).config.mapping.Question,
        "gemini-limited",
      );
      await admin("configure", { data: config });
      assert.equal(calls(), before);
      await admin("testKey", { id, model: "gemini-limited" }, 422);
      assert.equal(calls(), before + 1);
      await admin("deleteKey", { id });
    },
  );
  const profileId = (await a("home")).profiles[0].id;
  const other = (await b("home")).profiles[0].id;
  const family = (await a("profile", { data: { Name: "Child" } })).id;
  const entry = {
    profileId,
    kind: "Visit",
    date: new Date(),
    data: { Doctor: "Visit" },
  };
  const visit = await a("create", entry);
  const hidden = await a("create", {
    ...entry,
    data: { Doctor: "private-marker" },
  });
  await t.test(
    "ownership, family isolation and administrator boundaries",
    async () => {
      await b("list", { profileId }, 403);
      await b("delete", { profileId: other, id: visit.id }, 403);
      await a("delete", { profileId: family, id: visit.id }, 403);
      await a("overview", {}, 403);
      for (const action of ["list", "file", "ask", "export"])
        await admin(action, { profileId, id: visit.id }, 403);
      assert.ok(
        !JSON.stringify(await admin("overview")).includes("private-marker"),
      );
    },
  );
  const share = async (scope = [], ids = [visit.id]) => ({
    token: (await a("share", { profileId, scope, ids })).url.split("#")[1],
  });
  await t.test(
    "admin authenticator enrollment and one-use verification",
    async () => {
      const password = staff.password;
      await a("beginFactor", { password }, 403);
      const { uri, ticket } = await admin("beginFactor", { password });
      const otp = URI.parse(uri);
      const prior = otp.generate({ timestamp: Date.now() - 20000 });
      await admin("enableFactor", { password, ticket, code: prior });
      assert.equal((await admin("security")).mfa, true);
      const device = session();
      const login = await device("login", staff);
      assert.equal(login.authenticator, true);
      const payload = {
        token: login.challenge,
        code: inbox.get(staff.email).match(/code is (\d{8})/)[1],
      };
      await device("adminCode", payload, 400);
      await device("adminCode", { ...payload, authenticator: prior }, 403);
      await device("adminCode", {
        ...payload,
        authenticator: otp.generate({ timestamp: Date.now() + 30000 }),
      });
      const security = await admin("security");
      assert.ok(!JSON.stringify(security).includes(otp.secret.base32));
      await admin("endSession", { all: true });
      await device("operations", {}, 401);
    },
  );
  await t.test(
    "session ownership, AI opt-outs and shared link controls",
    async () => {
      const device = session();
      await device("login", first);
      const { sessions } = await a("security");
      const id = sessions.find((s) => !s.current).id;
      await b("endSession", { id }, 404);
      await a("endSession", { id });
      await device("home", {}, 401);
      const link = await share(["Questions"]);
      const s = (await a("list", { profileId })).shares[0];
      await b("shortenShare", { id: s.id, profileId: other, minutes: 5 }, 409);
      await a("shortenShare", { profileId, id: s.id, minutes: 5 });
      assert.ok(
        Date.parse((await guest("shared", link)).expires) <=
          Date.now() + 300000,
      );
      await a("permissions", { chat: false, sharedAI: false, document: false });
      await a("ask", { profileId, question: "Review my history" }, 403);
      await guest("sharedAsk", { ...link, question: "Review records" }, 403);
      assert.deepEqual((await guest("shared", link)).scope, []);
      await a("revokeAll", { profileId });
      await guest("shared", link, 410);
      await a("permissions", { chat: true, sharedAI: true, document: true });
      await a("operations", {}, 403);
      assert.ok((await admin("operations")).sessions > 0);
      await admin("retention", { days: 30, confirmed: true });
      assert.equal((await admin("operations")).policy.days, 30);
      assert.ok((await admin("auditHistory", { q: "retention" })).length);
    },
  );
  await t.test(
    "calendar dates, long fields, stale edits and completed follow-ups",
    async () => {
      const created = await a("create", {
        profileId,
        kind: "Prescription",
        date: "2026-08-25T19:00:00Z",
        localTime: "2026-08-26T00:00",
        data: { Medicines: "x".repeat(13000), "Follow-up": "2026-08-30" },
      });
      const { records, upload } = await a("list", { profileId });
      assert.ok(upload.limit && upload.formats.length);
      assert.equal(
        records.find((e) => e.id === created.id).date,
        "2026-08-26T00:00",
      );
      const key = await share([], [created.id]);
      const r = await guest("shared", key);
      assert.equal(r.records[0].date, "2026-08-26T00:00");
      const req = { profileId, id: created.id, version: created.version };
      const updated = await a("finishFollowUp", req);
      assert.equal(updated.data["Follow-up status"], "Completed");
      await a("delete", req, 409);
      await guest("heartbeat", { ...key, snapshot: r.snapshot }, 410);
      await a("delete", { ...req, version: updated.version });
    },
  );
  await t.test(
    "individual usage, encounter permissions, revisions and lab values",
    async () => {
      const patient = session();
      await register(patient, user());
      const pid = (await patient("home")).profiles[0].id;
      const encounter = await patient("create", {
        ...entry,
        profileId: pid,
        data: { Doctor: "private-clinician" },
      });
      const rx = {
        profileId: pid,
        date: entry.date,
        kind: "Prescription",
        data: {},
        visitId: encounter.id,
        items: [
          { name: "Item A", strength: "5 mg", use: "Currently taking" },
          { name: "Item B", use: "Not taken" },
        ],
      };
      await patient("create", { ...rx, visitId: visit.id }, 400);
      await patient(
        "create",
        {
          ...rx,
          items: [
            { name: "Medicine", started: "2025-05-10", stopped: "2025-04-10" },
          ],
        },
        400,
      );
      const saved = await patient("create", rx);
      const key = async (ids) => ({
        token: (
          await patient("share", { profileId: pid, scope: [], ids })
        ).url.split("#")[1],
      });
      const link = await key([saved.id]);
      const view = await guest("shared", link);
      assert.equal(view.records[0].items[1].use, "Not taken");
      assert.equal(view.records[0].visitSource, undefined);
      assert.ok(
        !JSON.stringify(view).includes(encounter.id) &&
          !JSON.stringify(view).includes("private-clinician"),
      );
      const both = await guest("shared", await key([saved.id, encounter.id]));
      assert.equal(
        both.records.find((e) => e.kind === "Prescription").visitSource,
        both.records.find((e) => e.kind === "Visit").source,
      );
      const updated = await patient("edit", {
        ...rx,
        id: saved.id,
        version: saved.version,
        items: [{ name: "Item A", use: "Stopped", reaction: "Rash" }],
      });
      await guest("heartbeat", { ...link, snapshot: view.snapshot }, 410);
      await a("revisions", { profileId, id: saved.id }, 403);
      const history = await patient("revisions", {
        profileId: pid,
        id: saved.id,
      });
      assert.equal(history[0].snapshot.items.length, 2);
      await patient(
        "edit",
        { ...rx, id: saved.id, version: saved.version },
        409,
      );
      await patient(
        "create",
        {
          ...rx,
          kind: "Symptom",
          items: undefined,
          data: { Symptom: "Headache", Severity: "11" },
        },
        400,
      );
      await patient(
        "create",
        {
          ...rx,
          kind: "Lab",
          data: {
            "Report date": "2026-01-01",
            "Collection date": "2026-02-01",
          },
          items: [],
        },
        400,
      );
      const episode = await patient("create", {
        ...rx,
        kind: "Symptom",
        items: undefined,
        data: { Symptom: "Headache", Severity: "5", Outcome: "Recovered" },
      });
      assert.equal(episode.data.Severity, "5");
      const allergy = await patient("create", {
        ...rx,
        kind: "Allergy",
        items: undefined,
        data: { Allergen: "Example", "Reaction severity": "Mild" },
      });
      assert.equal(allergy.data["Reaction severity"], "Mild");

      const lab = await patient("create", {
        profileId: pid,
        kind: "Lab",
        data: {},
        date: entry.date,
        visitId: encounter.id,
        items: [
          {
            name: "Hb",
            value: "14.20",
            unit: "g/dL",
            range: "12-16",
            collected: "2026-01-01",
          },
          { name: "Screen", value: "Negative" },
        ],
      });
      const rows = (await patient("list", { profileId: pid })).records;
      assert.equal(rows.find((e) => e.id === lab.id).items[0].value, "14.20");
      assert.equal(rows.find((e) => e.id === saved.id).items.length, 1);
      await patient("delete", { profileId: pid, id: encounter.id });
      assert.equal(
        (await patient("list", { profileId: pid })).records.find(
          (e) => e.id === saved.id,
        ).visitId,
        undefined,
      );
      await patient("delete", {
        profileId: pid,
        id: saved.id,
        version: updated.version,
      });
      assert.equal(
        (
          await sql.query('SELECT * FROM "RecordRevision" WHERE "entryId"=$1', [
            saved.id,
          ])
        ).rowCount,
        0,
      );
    },
  );
  await t.test(
    "pre-migration patient and doctor history can still be read",
    async () => {
      const testLink = await share();
      await sql.query(
        'ALTER TABLE "LabObservation" RENAME TO "PendingObservation"',
      );
      try {
        assert.ok(
          (await a("list", { profileId })).records.some(
            (e) => e.id === visit.id,
          ),
        );
        assert.equal((await guest("shared", testLink)).records.length, 1);
      } finally {
        await sql.query(
          'ALTER TABLE "PendingObservation" RENAME TO "LabObservation"',
        );
      }
    },
  );
  const link = await share(["Questions"]);
  await t.test("scoped and revocable anonymous access", async () => {
    const r = await guest("shared", link);
    assert.equal(r.records.length, 1);
    assert.ok(!JSON.stringify(r).includes(visit.id));
    assert.deepEqual(r.data, {});
    await guest("sharedFile", { ...link, ref: r.records[0].ref }, 403);
    await admin("shared", link, 403);
    await share();
    const { shares } = await a("list", { profileId });
    await a("revoke", { profileId, id: shares[0].id });
    assert.equal((await guest("shared", link)).records.length, 1);
    const expired = await share();
    await sql.query('UPDATE "Share" SET expires=now() WHERE id=$1', [
      (await a("list", { profileId })).shares[0].id,
    ]);
    await guest("shared", expired, 410);
  });
  await t.test(
    "global routing, preference, quota fallback, safety and limited context",
    async () => {
      for (const label of ["one", "two", "excluded"]) {
        const key = randomUUID();
        await admin("addKey", { key, label, models: ["gemini-2.5-flash"] });
        const { keys } = await admin("overview");
        assert.ok(!JSON.stringify(keys).includes(key));
        const k = keys.find((x) => x.label === label);
        await admin("updateKey", {
          id: k.id,
          enabled: true,
          models: [label === "excluded" ? "gemini-other" : "gemini-2.5-flash"],
        });
      }
      const ask = (question) => guest("sharedAsk", { ...link, question });
      assert.equal((await ask("first question")).answer, "preferred");
      assert.equal(
        (await b("ask", { profileId: other, question: "next question" })).data
          .answer,
        "preferred",
      );
      assert.equal((await ask("quota question")).answer, "alternate");
      await guest("sharedAsk", { ...link, question: "safety test" }, 422);
      const { usage, keys } = await admin("overview");
      assert.equal(usage.length, 5);
      assert.ok(keys.some((k) => k.cooldown));
      assert.ok(
        usage.every(
          (r) => r.key !== keys.find((k) => k.label === "excluded").id,
        ),
      );
    },
  );
  await t.test(
    "document schema, partial rows, recovery, manual provenance and vision fallback",
    async () => {
      const a = session();
      await register(a, user());
      const profileId = (await a("home")).profiles[0].id;
      const file = (id) =>
        new File(["%PDF-1.4 " + id], "test.pdf", { type: "application/pdf" });
      for (const kind of ["Lab", "Prescription"]) {
        const doc = { profileId, kind };
        const { extraction } = await a(
          "previewDocument",
          doc,
          200,
          file("partial"),
        );
        assert.match(extraction.Uncertainty, /transcription unavailable/);
        const [row] = JSON.parse(extraction.Items);
        assert.equal(row.use, undefined);
        if (kind === "Lab") {
          assert.equal(row.value, "0");
          assert.equal(extraction.Specimen, "5");
          assert.match(extraction.Notes, /synthetic/);
        } else {
          assert.equal(row.strength, "2");
          assert.equal(extraction.Instructions, "one\ntwo");
        }
        assert.ok(
          (await a("previewDocument", doc, 200, file("retry"))).extraction.OCR,
        );
        const count = (await admin("overview")).usage.length;
        assert.match(
          (await a("previewDocument", doc, 422, file("always-empty"))).error,
          /no usable/,
        );
        assert.equal((await admin("overview")).usage.length, count + 2);
        const manual = {
          ...doc,
          date: "2026-02-05T12:00:00Z",
          manual: true,
          data: { Notes: "Reviewed manually" },
        };
        await a(
          "addDocument",
          { ...manual, extraction: { OCR: "forged" } },
          409,
          file("partial"),
        );
        const saved = await a("addDocument", manual, 200, file("partial"));
        assert.equal(saved.status, "manual");
        assert.equal(saved.extraction, null);
        assert.equal(
          await a("file", { profileId, id: saved.id }),
          "%PDF-1.4 partial",
        );
        await a("delete", { profileId, id: saved.id });
      }
      const { config } = await admin("overview");
      await admin("configure", {
        data: {
          ...config,
          models: [...config.models, "gemini-other"],
          mapping: { ...config.mapping, Prescription: "gemini-other" },
        },
      });
      try {
        const result = await a(
          "previewDocument",
          { profileId, kind: "Lab" },
          200,
          file("switch"),
        );
        assert.equal(result.extraction.Laboratory, "Synthetic");
        const recovered = await a(
          "previewDocument",
          { profileId, kind: "Lab" },
          200,
          file("timeout-fallback"),
        );
        assert.equal(recovered.extraction.Laboratory, "Synthetic");
        const { usage } = await admin("overview");
        const [fallback, primary] = usage.filter((r) => r.task === "Lab");
        assert.equal(primary.outcome, "timeout");
        assert.equal(fallback.outcome, "success");
        assert.equal(fallback.retry, 1);
        assert.notEqual(primary.key, fallback.key);
      } finally {
        await admin("configure", { data: config });
      }
    },
  );
  await t.test(
    "formatting repairs omissions and reprocessing is version-bound and preview-only",
    async () => {
      const client = session();
      await register(client, user());
      const profileId = (await client("home")).profiles[0].id;
      const doc = { profileId, kind: "Lab" };
      const file = new File(["%PDF-1.4 repair-document"], "lab.pdf", {
        type: "application/pdf",
      });
      const draft = await client("previewDocument", doc, 200, file);
      assert.equal(JSON.parse(draft.extraction.Items).length, 2);
      assert.match(draft.extraction.Review, /Repair/);
      const initial = {
        ...doc,
        date: "2026-01-01",
        data: { Results: "Reviewed value" },
      };
      const saved = await client(
        "addDocument",
        { ...initial, ...draft },
        200,
        file,
      );
      const request = {
        profileId,
        id: saved.id,
        version: saved.version,
        reuse: true,
      };
      await client("reprocess", request, 403);
      const count = (await admin("overview")).usage.filter(
        (r) => r.task === "Lab",
      ).length;
      const next = await client("reprocess", {
        ...request,
        aiConsent: "document-v1",
      });
      assert.equal(
        (await admin("overview")).usage.filter((r) => r.task === "Lab").length,
        count,
      );
      assert.equal(
        (await client("list", { profileId })).records[0].data.Results,
        "Reviewed value",
      );
      const edit = {
        ...initial,
        ...request,
        ...next,
        confirm: true,
        items: JSON.parse(next.extraction.Items),
      };
      await client("edit", { ...edit, extraction: { OCR: "forged" } }, 409);
      assert.equal((await client("edit", edit)).status, "verified");
      await client("edit", edit, 409);
      await client("delete", { profileId, id: saved.id });
    },
  );
  await t.test(
    "file-only upload needs no clinical data or AI and preserves original bytes",
    async () => {
      const calls = readFileSync(callLog, "utf8");
      for (const kind of ["Prescription", "Lab"]) {
        const request = { profileId, kind };
        const pdf = "%PDF-1.4 private " + kind;
        const file = new File([pdf], "private.pdf", {
          type: "application/pdf",
        });
        await b("saveOriginal", request, 403, file);
        await a("saveOriginal", request, 400);
        const saved = await a("saveOriginal", request, 200, file);
        assert.equal(saved.status, "File only");
        assert.equal(saved.extraction, null);
        assert.equal(saved.verifiedAt, null);
        assert.ok(Math.abs(Date.now() - Date.parse(saved.date)) < 30000);
        const req = { profileId, id: saved.id };
        assert.equal(await a("file", req), pdf);
        await b("file", req, 403);
        await a("delete", req);
      }
      assert.equal(readFileSync(callLog, "utf8"), calls);
    },
  );
  await t.test(
    "file-only previews are private and corrections persist only on Add",
    async () => {
      for (const kind of ["Prescription", "Lab"]) {
        const doc = { profileId, kind };
        const pdf = "%PDF-1.4 " + kind;
        const file = new File([pdf], "sample.pdf", { type: "application/pdf" });
        const before = await a("list", { profileId });
        await b("previewDocument", doc, 403, file);
        await a("previewDocument", { ...doc, aiConsent: null }, 403, file);
        const draft = await a("previewDocument", doc, 200, file);
        assert.deepEqual(
          (await a("list", { profileId })).records,
          before.records,
        );
        const field = kind === "Lab" ? "Results" : "Medicines";
        assert.ok(draft.extraction[field]);
        const [firstItem] = JSON.parse(draft.extraction.Items);
        assert.equal(firstItem.name, kind === "Lab" ? "Hb" : "DemoTab");
        assert.equal(firstItem.use, undefined);
        const body = {
          ...doc,
          ...draft,
          date: "2026-02-05T12:00:00Z",
          data: { [field]: "Corrected" },
        };
        await a("addDocument", { ...body, profileId: family }, 409, file);
        await a(
          "addDocument",
          body,
          409,
          new File([pdf + "!"], "other.pdf", { type: file.type }),
        );
        await a(
          "addDocument",
          { ...body, extraction: { OCR: "Changed" } },
          409,
          file,
        );
        const saved = await a("addDocument", body, 200, file);
        const row = (await a("list", { profileId })).records.find(
          (r) => r.id === saved.id,
        );
        assert.equal(row.status, "verified");
        assert.equal(row.data[field], "Corrected");
        assert.deepEqual(row.extraction, draft.extraction);
        assert.equal(await a("file", { profileId, id: saved.id }), pdf);
        await a("delete", { profileId, id: saved.id });
      }
    },
  );
  await t.test(
    "private upload, AI draft, patient verification and original bytes",
    async (t) => {
      const record = { ...entry, kind: "Lab", data: { Laboratory: "Manual" } };
      const pdf = "%PDF-1.4 synthetic";
      await a(
        "create",
        record,
        400,
        new File(["bad"], "bad.pdf", { type: "application/pdf" }),
      );
      await a(
        "create",
        record,
        400,
        new File([pdf + "x".repeat(4000000)], "big.pdf", {
          type: "application/pdf",
        }),
      );
      const { id } = await a(
        "create",
        record,
        200,
        new File([pdf], "test.pdf", { type: "application/pdf" }),
      );
      const path = join(root, "uploads", "lab-reports", id + ".pdf");
      if (local) assert.equal(readFileSync(path, "utf8"), pdf);
      await b("file", { profileId: other, id }, 403);
      await admin("file", { profileId, id }, 403);
      await guest("file", { profileId, id }, 401);
      const draft = await a("extract", { profileId, id });
      assert.equal(draft.status, "unverified");
      assert.equal(draft.verifiedAt, null);
      const saved = await a("edit", {
        ...record,
        id,
        confirm: true,
        data: { Results: "Corrected" },
      });
      assert.equal(saved.status, "verified");
      assert.equal(
        saved.extraction.OCR,
        "Synthetic Sample Lee Hb 14.2 g/dL 12–16",
      );
      assert.equal(await a("file", { profileId, id }), pdf);
      if (local)
        await t.test(
          "encrypted backup verifies and restores an original to an isolated schema",
          async () => {
            const archive = join(root, "snapshot");
            const target = schema + "_restore";
            const vars = {
              ...env,
              BACKUP_KEY: randomBytes(32).toString("hex"),
            };
            const recovery = (mode, extra = {}) =>
              execFileSync(
                process.execPath,
                ["scripts/recovery.mjs", mode, archive],
                { env: { ...vars, ...extra }, stdio: "pipe", timeout: 30000 },
              );
            recovery("backup");
            recovery("verify");
            assert.throws(() =>
              recovery("verify", {
                BACKUP_KEY: randomBytes(32).toString("hex"),
              }),
            );
            assert.throws(() => recovery("restore", { RESTORE_EMPTY: "yes" }));
            await sql.query("CREATE SCHEMA " + target);
            try {
              const { rows } = await sql.query(
                "SELECT tablename FROM pg_tables WHERE schemaname=$1",
                [schema],
              );
              for (const { tablename } of rows)
                await sql.query(
                  "CREATE TABLE " +
                    target +
                    '."' +
                    tablename +
                    '" (LIKE "' +
                    tablename +
                    '" INCLUDING ALL)',
                );
              const destination = join(root, "recovered");
              recovery("restore", {
                RESTORE_EMPTY: "yes",
                DB_SCHEMA: target,
                LOCAL_UPLOAD_DIR: destination,
              });
              assert.equal(
                readFileSync(
                  join(destination, "lab-reports", id + ".pdf"),
                  "utf8",
                ),
                pdf,
              );
              assert.equal(
                (await sql.query("SELECT 1 FROM " + target + '."Session"'))
                  .rowCount,
                0,
              );
              assert.equal(
                (
                  await sql.query(
                    "SELECT 1 FROM " + target + '."Share" WHERE revoked=false',
                  )
                ).rowCount,
                0,
              );
              assert.equal(
                (
                  await sql.query(
                    "SELECT 1 FROM " + target + '."Entry" WHERE id=$1',
                    [id],
                  )
                ).rowCount,
                1,
              );
            } finally {
              await sql.query("DROP SCHEMA " + target + " CASCADE");
            }
          },
        );
      const allowed = await share(["Originals"], [id]);
      const ref = (await guest("shared", allowed)).records[0].ref;
      assert.equal(await guest("sharedFile", { ...allowed, ref }), pdf);
      await a("revoke", {
        profileId,
        id: (await a("list", { profileId })).shares[0].id,
      });
      await guest("sharedFile", { ...allowed, ref }, 410);
      await guest("shared", allowed, 410);
      const directory = join(root, "uploads", "lab-reports");
      if (local) renameSync(directory, directory + "-offline");
      await a("delete", { profileId, id });
      await a("file", { profileId, id }, 403);
      if (local) {
        const queued = await sql.query(
          'SELECT id FROM "FileCleanup" WHERE id=$1',
          [id],
        );
        assert.equal(queued.rowCount, 1);
        renameSync(directory + "-offline", directory);
        assert.ok(existsSync(path));
        const retry = await fetch(origin + "/api/reminders", {
          headers: { authorization: "Bearer " + env.CRON_SECRET },
        });
        assert.equal(retry.status, 200);
      }
      assert.equal(
        (await sql.query('SELECT id FROM "FileCleanup" WHERE id=$1', [id]))
          .rowCount,
        0,
      );
      assert.equal(existsSync(path), false);
      const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      );
      for (const [kind, folder] of [
        ["Prescription", "prescriptions"],
        ["Document", "documents"],
      ]) {
        const img = await a(
          "create",
          { ...record, kind, data: {} },
          200,
          new File([png], "../../private.png", { type: "image/png" }),
        );
        const dest = join(root, "uploads", folder, img.id + ".png");
        if (local) assert.deepEqual(readFileSync(dest), png);
        const images = await share(["Originals"], [img.id]);
        const sharedImage = await guest("shared", images);
        const preview = {
          ...images,
          ref: sharedImage.records[0].ref,
          snapshot: sharedImage.snapshot,
          thumbnail: true,
        };
        assert.match(await guest("sharedFile", preview), /^RIFF....WEBP/s);
        await guest("sharedFile", { ...preview, snapshot: "changed" }, 410);
        await a("delete", { profileId, id: img.id });
        await guest("sharedFile", preview, 410);
        assert.equal(existsSync(dest), false);
      }
    },
  );

  await t.test(
    "concurrent questions preserve one global routing preference",
    async () => {
      const replies = await Promise.all(
        [1, 2, 3].map((n) =>
          b("ask", { profileId: other, question: "Concurrent " + n }),
        ),
      );
      assert.ok(replies.every((r) => r.data.answer === "alternate"));
      const routes = (await admin("overview")).routes.filter((r) =>
        r.scope.startsWith("Question/"),
      );
      assert.equal(routes.length, 1);
      assert.ok(routes[0].key);
    },
  );
  await t.test(
    "record changes remove access and account deletion invalidates sessions",
    async () => {
      const person = user(),
        c = session();
      await register(c, person);
      const pid = (await c("home")).profiles[0].id;
      const item = await c("create", { ...entry, profileId: pid });
      const { url } = await c("share", {
        profileId: pid,
        scope: [],
        ids: [item.id],
      });
      const token = url.split("#")[1];
      const original = await guest("shared", { token });
      assert.equal(original.records.length, 1);
      await guest("heartbeat", { token, snapshot: original.snapshot });
      await c("edit", {
        ...entry,
        id: item.id,
        profileId: pid,
        data: { Doctor: "Changed" },
      });
      assert.equal((await guest("shared", { token })).records.length, 0);
      await guest("heartbeat", { token, snapshot: original.snapshot }, 410);
      await c(
        "deleteAccount",
        { profileId: pid, password: "wrong-password" },
        403,
      );
      await c("deleteAccount", { profileId: pid, password: person.password });
      await guest("shared", { token }, 410);
      await c("home", {}, 401);
    },
  );
  await t.test(
    "both chat paths and the admin diagnostic follow a reassigned Chat model",
    async () => {
      const { config, keys } = await admin("overview");
      const alternate = keys.find((k) => k.label === "excluded");
      const update = {
        ...config,
        mapping: { ...config.mapping, Question: "gemini-other" },
      };
      await admin("configure", { data: update });
      await admin("testChat", {}, 503);
      await admin("configure", {
        data: { ...update, models: [...config.models, "gemini-other"] },
      });
      try {
        await b("testChat", {}, 403);
        await admin("testKey", {
          id: alternate.id,
          model: "gemini-other",
          image: false,
        });
        await admin("testChat");
        const question = "What is recorded?";
        const patient = await b("ask", { profileId: other, question });
        assert.equal(patient.data.answer, "Alternate model reply");
        assert.deepEqual(patient.data.links, []);
        const chatLink = await share(["Questions", "Summary"]);
        const shared = await guest("sharedAsk", { ...chatLink, question });
        assert.equal(shared.answer, "Alternate model reply");
        assert.deepEqual(shared.sources, [1]);
        const { usage } = await admin("overview");
        assert.ok(
          usage
            .slice(0, 3)
            .every(
              (r) =>
                r.task === "Question" &&
                r.key === alternate.id &&
                r.model === "gemini-other",
            ),
        );
      } finally {
        await admin("configure", { data: config });
      }
    },
  );
  await t.test(
    "Summary inherits a ready Chat route and Groq rotates keys after failure",
    async (t) => {
      const { config } = await admin("overview");
      const model = "qwen/qwen3.8-27b";
      const summaryLink = await share(["Summary", "Questions"]);
      const summarize = (specialty) =>
        guest("sharedAsk", { ...summaryLink, summary: true, specialty });
      const data = {
        ...config,
        models: ["gemini-other"],
        mapping: { ...config.mapping, Question: "gemini-other" },
      };
      await admin("configure", { data });
      assert.equal(
        (await summarize("Full history")).answer,
        "Alternate model reply",
      );
      assert.equal((await admin("overview")).usage[0].task, "Summary");
      for (const label of ["groq1", "groq2"])
        await admin("addKey", {
          label,
          key: "gsk_" + randomUUID(),
          models: [model],
          enabled: true,
        });
      try {
        await admin("configure", { data: { ...data, models: [] } });
        assert.equal((await summarize("Cardiology")).answer, "Groq reply");
        const { keys, usage } = await admin("overview");
        assert.equal(usage[0].model, model);
        assert.equal(usage[0].task, "Specialty");
        assert.ok(keys.some((k) => k.label.startsWith("groq") && k.cooldown));
        await admin("configure", { data: config });
        await t.test(
          "Groq transcription fallback requires separate consent",
          async () => {
            const client = session();
            await register(client, user());
            const profileId = (await client("home")).profiles[0].id;
            const file = new File(["%PDF-1.4 groq-document"], "example.pdf", {
              type: "application/pdf",
            });
            const doc = { profileId, kind: "Lab" };
            const without = await client("previewDocument", doc, 200, file);
            assert.match(without.extraction.Review, /Partial draft/);
            assert.equal((await admin("overview")).usage[0].provider, "Gemini");
            const withConsent = await client(
              "previewDocument",
              { ...doc, groqConsent: "document-text-v1" },
              200,
              file,
            );
            assert.equal(
              JSON.parse(withConsent.extraction.Items)[0].value,
              "11",
            );
            assert.equal((await admin("overview")).usage[0].provider, "Groq");
          },
        );
        const answer = await guest("sharedAsk", {
          ...summaryLink,
          question: "simulate outage",
        });
        assert.equal(answer.answer, "Groq reply");
        assert.deepEqual(answer.sources, [1]);
        await t.test(
          "patient chat switches on a Gemini 404 and uses the configured Groq model",
          async () => {
            const groqTarget = "test/alternate";
            await admin("configure", { data: { ...config, groqTarget } });
            const reply = await a("ask", {
              profileId: family,
              question: "simulate unavailable",
            });
            assert.equal(reply.data.answer, "Groq reply");
            const { usage } = await admin("overview");
            assert.equal(usage[0].model, groqTarget);
            assert.equal(usage[1].outcome, "unavailable");
            assert.equal(usage[0].outcome, "success");
            await admin("testChat", { provider: "groq" });
            assert.equal((await admin("overview")).usage[0].model, groqTarget);
          },
        );
        await t.test(
          "missing legacy Gemini mapping uses Groq and reports cooldown when no key is ready",
          async () => {
            await sql.query(
              `UPDATE "Settings" SET data=data #- '{mapping,Question}'`,
            );
            await admin("testChat");
            assert.equal(
              (await admin("overview")).usage[0].model,
              "test/alternate",
            );
            await sql.query(
              `UPDATE "ApiKey" SET cooldown=now()+interval '1 minute' WHERE label IN ('groq1','groq2')`,
            );
            const failure = await admin("testChat", {}, 503);
            assert.match(
              failure.error,
              /Groq skipped because all keys are cooling down/,
            );
          },
        );
      } finally {
        await admin("configure", { data: config });
        for (const k of (await admin("overview")).keys.filter((k) =>
          k.label.startsWith("groq"),
        ))
          await admin("deleteKey", { id: k.id });
      }
    },
  );
  await t.test(
    "one doctor overview covers 200 shared prescriptions across batches and excludes private records",
    async () => {
      const { rows } = await sql.query(
        `INSERT INTO "Entry" (id,version,"profileId",kind,date,data)
      SELECT 'rx-'||i,'version-'||i,$1,'Prescription',now()-i*interval '1 day',
      jsonb_build_object('Medicines',case when i=201 then 'private-marker' else 'synthetic-history'||i||repeat('a',650) end)
      FROM generate_series(1,201) i RETURNING id`,
        [profileId],
      );
      const selected = rows.map((r) => r.id).filter((id) => id !== "rx-201");
      const token = await share(["Summary"], selected);
      for (const specialty of ["Full history", "Cardiology"]) {
        const result = await guest("sharedAsk", {
          ...token,
          specialty,
          summary: true,
        });
        assert.equal(result.recordCount, 200);
        assert.equal(result.answer, "Reviewed 200 prescriptions");
        assert.deepEqual(result.sources, [1, 200]);
      }
      await guest("sharedAsk", { ...token, question: "Show more" }, 403);
    },
  );
  await t.test(
    "shared chat combines 200 authorized records and ignores a private prescription",
    async () => {
      const token = await share(
        ["Questions"],
        Array.from({ length: 200 }, (_, i) => "rx-" + (i + 1)),
      );
      const result = await guest("sharedAsk", {
        ...token,
        question: "What is the prescription count?",
      });
      assert.equal(result.answer, "Reviewed 200 prescriptions");
      assert.deepEqual(result.sources, [1, 200]);
    },
  );
  await t.test(
    "patient chat compresses repeats while keeping the oldest source link",
    async () => {
      await sql.query(
        `INSERT INTO "Entry" (id,version,"profileId",kind,date,data)
    SELECT 'repeat-'||i,'repeat-version-'||i,$1,'Prescription',now()-i*interval '1 day',
    jsonb_build_object('Medicines','synthetic-history') FROM generate_series(1,80) i`,
        [family],
      );
      const { data } = await a("ask", {
        profileId: family,
        question: "What is the duplicate prescription count?",
      });
      assert.equal(data.answer, "Reviewed 80 prescriptions");
      assert.deepEqual(data.links, ["repeat-1", "repeat-80"]);
      assert.deepEqual(data.sourceVersions, [
        "repeat-version-1",
        "repeat-version-80",
      ]);
      await a(
        "ask",
        {
          profileId: family,
          question: "Test missing consent",
          aiConsent: null,
        },
        403,
      );
    },
  );
  await t.test(
    "shared follow-ups forward bounded chat context with current permissions",
    async () => {
      const session = await share(["Questions"]);
      const { snapshot } = await guest("shared", session);
      const request = {
        ...session,
        snapshot,
        question: "follow-up check",
        history: [{ question: "Earlier question", answer: "Earlier answer" }],
      };
      await guest(
        "sharedAsk",
        { ...request, history: Array(9).fill(request.history[0]) },
        400,
      );
      const answer = await guest("sharedAsk", request);
      assert.equal(answer.answer, "Context received");
      await guest(
        "sharedAsk",
        { ...request, summary: true, specialty: "Full history" },
        403,
      );
    },
  );
  await t.test(
    "patient threads are scoped, renamed and deleted as a unit",
    async () => {
      const pid = (await a("profile", { data: { Name: "Chat test" } })).id;
      const request = { profileId: pid, question: "Patient test" };
      const thread = (await a("ask", request)).data.thread;
      const second = await a("ask", {
        ...request,
        thread,
        question: "Follow up",
      });
      assert.equal(second.data.thread, thread);
      const independent = await a("ask", request);
      assert.notEqual(independent.data.thread, thread);
      await b("deleteChat", { profileId: other, thread }, 403);
      await a("renameChat", { profileId: pid, thread, title: "My notes" });
      const list = async () => (await a("list", { profileId: pid })).records;
      assert.ok((await list()).some((r) => r.data.title === "My notes"));
      await a("deleteChat", { profileId: pid, thread });
      assert.deepEqual(
        (await list()).map((r) => r.id),
        [independent.id],
      );
    },
  );
  await t.test(
    "batch logging is atomic and prescription use can be corrected",
    async () => {
      const pid = (await a("profile", { data: { Name: "Meds" } })).id;
      const req = {
        profileId: pid,
        date: new Date(),
        items: [{ Medicine: "One" }, { Medicine: "Two" }],
      };
      await a(
        "logMedicines",
        { ...req, items: [req.items[0], { Reason: "missing name" }] },
        400,
      );
      assert.equal((await a("list", { profileId: pid })).records.length, 0);
      assert.equal((await a("logMedicines", req)).count, 2);
      const rx = {
        profileId: pid,
        date: new Date(),
        kind: "Prescription",
        data: { Medicines: "Test" },
      };
      const record = await a("create", rx);
      assert.equal(record.data["Medicine use"], "Assumed taken (unconfirmed)");
      await a("edit", {
        ...rx,
        id: record.id,
        data: { ...rx.data, "Medicine use": "Not taken" },
      });
      const { records } = await a("list", { profileId: pid });
      assert.equal(
        records.find((r) => r.id === record.id).data["Medicine use"],
        "Not taken",
      );
    },
  );
  await t.test(
    "companion separates saved reports, opt-in cross-chat recall and shared access",
    async () => {
      const patient = session();
      await register(patient, user());
      const pid = (await patient("home")).profiles[0].id;
      const ask = async (question, opts = {}) =>
        (await patient("ask", { profileId: pid, question, ...opts })).data;
      const before = (await admin("overview")).usage.length;
      assert.match(
        (await ask("I have chest pain")).answer,
        /emergency services/,
      );
      assert.match((await ask("?")).answer, /explain/);
      assert.match((await ask("nice bro")).answer, /welcome/);
      assert.equal((await admin("overview")).usage.length, before);
      const item = {
        profileId: pid,
        kind: "Memory",
        date: new Date(),
        data: {
          Notes: "Saved headache report",
          Severity: "4",
          Duration: "2 hours",
        },
      };
      const note = await patient("create", item);
      await ask("Earlier headache message");
      assert.equal((await ask("memory-check headache off")).answer, "off");
      assert.equal(
        (await ask("memory-check headache on", { recall: true })).answer,
        "on",
      );
      const sharing = { profileId: pid, scope: ["Questions"], ids: [note.id] };
      await patient("share", sharing, 400);
      const token = (
        await patient("share", { ...sharing, includeMemories: true })
      ).url.split("#")[1];
      const view = await guest("shared", { token });
      assert.equal(view.records.length, 1);
      assert.equal(view.records[0].status, "Patient reported");
      const handoff = await guest("sharedAsk", {
        token,
        question: "memory-check doctor",
        recall: true,
      });
      assert.equal(handoff.answer, "doctor");
      await patient("edit", {
        ...item,
        id: note.id,
        data: { Notes: "Corrected report" },
      });
      assert.equal((await guest("shared", { token })).records.length, 0);
      await patient("delete", { id: note.id, profileId: pid });
      assert.ok(
        !(await patient("list", { profileId: pid })).records.some(
          (e) => e.kind === "Memory",
        ),
      );
    },
  );
  await t.test(
    "memory review is private, traceable, scoped and versioned",
    async () => {
      const patient = session();
      await register(patient, user());
      const profileId = (await patient("home")).profiles[0].id;
      const ask = (question, recall = false) =>
        patient("ask", { profileId, question, recall });
      const first = await ask("I took Panadol and felt better");
      assert.equal(first.data.draft.Medicine, "Panadol");
      assert.equal(first.data.draft.Effect, "felt better");
      assert.equal(first.data.draft.Reaction, "");
      const list = async () =>
        (await patient("list", { profileId })).records.filter(
          (r) => r.kind === "Memory",
        );
      assert.equal((await list()).length, 0);
      const unrelated = await ask("I have a fever");
      assert.equal(
        (await ask("Which acetaminophen experiences?", true)).data.answer,
        "Matched one",
      );
      const review = {
        profileId,
        source: first.id,
        data: first.data.draft,
        date: first.date,
      };
      await b("reviewMemory", { ...review, profileId: other }, 403);
      const saved = await patient("reviewMemory", review);
      await patient("reviewMemory", review, 409);
      assert.deepEqual(saved.extraction.messages, [first.id]);
      const { url } = await patient("share", {
        profileId,
        ids: [saved.id],
        scope: [],
        includeMemories: true,
      });
      const token = url.split("#")[1];
      const view = await guest("shared", { token });
      assert.equal(view.records.length, 1);
      assert.ok(!JSON.stringify(view).includes(first.id));
      const second = await ask("My headache improved");
      const merge = {
        ...review,
        source: second.id,
        id: saved.id,
        version: saved.version,
        data: { ...review.data, Notes: "Updated patient account" },
      };
      await patient("reviewMemory", { ...merge, version: "obsolete" }, 409);
      const updated = await patient("reviewMemory", merge);
      assert.deepEqual(updated.extraction.messages, [first.id, second.id]);
      assert.equal((await list()).length, 1);
      assert.equal((await guest("shared", { token })).records.length, 0);
      await patient("reviewMemory", {
        profileId,
        source: unrelated.id,
        dismiss: true,
      });
      await patient("reviewMemory", { ...review, source: unrelated.id }, 409);
      assert.equal((await ask("Should I take Panadol?")).data.draft, undefined);
      await patient("deleteChat", { profileId, thread: first.data.thread });
      assert.equal((await list()).length, 1);
      await patient("delete", { profileId, id: saved.id });
      assert.equal((await list()).length, 0);
    },
  );
  await t.test(
    "check-ins retain progress, stop on recovery and remove old shared versions",
    async () => {
      const note = await a("create", {
        profileId,
        kind: "Memory",
        date: new Date(),
        data: { Category: "Symptom", Notes: "Test fever", Severity: "6" },
      });
      const { url } = await a("share", {
        profileId,
        ids: [note.id],
        scope: [],
        includeMemories: true,
      });
      const body = {
        profileId,
        id: note.id,
        version: note.version,
        outcome: "Improving",
        severity: "3",
        next: "2099-01-01",
      };
      await b("checkIn", body, 403);
      const update = await a("checkIn", body);
      await a("checkIn", body, 409);
      assert.equal(
        (await guest("shared", { token: url.split("#")[1] })).records.length,
        0,
      );
      const recovered = await a("checkIn", {
        ...body,
        outcome: "Recovered",
        severity: "0",
        version: update.version,
      });
      assert.match(
        recovered.data["Check-ins"],
        /Improving · 3\/10[\s\S]*Recovered · 0\/10/,
      );
      assert.equal(recovered.data["Follow-up"], "");
      assert.equal(recovered.data.Severity, "6");
    },
  );
  await t.test(
    "private reminders require opt-in, batch emails and advance without logging doses",
    async () => {
      const day = new Date().toISOString().slice(0, 10);
      const payload = {
        profileId,
        day,
        data: {
          title: "private-medication",
          type: "Medication",
          email: false,
          until: "2099-01-01",
        },
      };
      await a("scheduleReminder", payload, 400);
      payload.data.confirmed = true;
      const local = await a("scheduleReminder", payload);
      await a("share", { profileId, ids: [local.id], scope: [] }, 400);
      const job = () =>
        fetch(origin + "/api/reminders", {
          headers: { authorization: "Bearer " + env.CRON_SECRET },
        }).then((r) => r.json());
      assert.equal((await fetch(origin + "/api/reminders")).status, 401);
      const stale = randomUUID();
      await sql.query(
        `INSERT INTO "Usage" (id,key,model,task,latency,tokens,retry,outcome,at) VALUES ($1,'old','old','Question',10,1,0,'success',now()-interval '31 days')`,
        [stale],
      );
      assert.equal((await job()).sent, 0);
      assert.equal(
        (await sql.query('SELECT 1 FROM "Usage" WHERE id=$1', [stale]))
          .rowCount,
        0,
      );
      assert.ok((await admin("operations")).policy.checked);
      assert.ok(
        (await admin("operations")).stats.some(
          (s) => s.provider === "Gemini" && s._count > 0,
        ),
      );
      const timed = {
        ...payload,
        day: "2098-01-01",
        data: {
          ...payload.data,
          email: true,
          zone: "Asia/Karachi",
          time: "09:15",
        },
      };
      await a(
        "scheduleReminder",
        { ...timed, data: { ...timed.data, zone: "Invalid/Zone" } },
        400,
      );
      await a(
        "scheduleReminder",
        { ...timed, data: { ...timed.data, time: "26:55" } },
        400,
      );
      const later = await a("scheduleReminder", timed);
      assert.equal(later.data.time, "09:15");
      assert.equal(later.data.zone, "Asia/Karachi");
      assert.equal((await job()).sent, 0);
      await a("removeReminder", {
        profileId,
        id: later.id,
        version: later.version,
      });
      const single = await a("scheduleReminder", {
        ...payload,
        data: { ...payload.data, until: undefined, email: true },
      });
      assert.equal((await job()).sent, 1);
      await a("removeReminder", {
        profileId,
        id: single.id,
        version: single.version,
      });
      payload.data.email = true;
      const email = await a("scheduleReminder", payload);
      await a("scheduleReminder", payload);
      await b(
        "removeReminder",
        { profileId, id: email.id, version: email.version },
        403,
      );
      const responses = await Promise.all([job(), job()]);
      assert.equal(
        responses.reduce((n, r) => n + r.sent, 0),
        1,
      );
      assert.match(inbox.get(first.email), /Your MediChronicle reminder/);
      assert.ok(!inbox.get(first.email).includes(payload.data.title));
      assert.equal((await job()).sent, 0);
      await sql.query(
        `UPDATE "Entry" SET status='sent 2001-01-01' WHERE id=$1`,
        [email.id],
      );
      assert.equal((await job()).sent, 1);
      assert.equal((await job()).sent, 0);
      const after = await a("completeReminder", {
        profileId,
        id: email.id,
        version: email.version,
      });
      assert.ok(after.date.slice(0, 10) > day);
      await a("removeReminder", {
        profileId,
        id: after.id,
        version: after.version,
      });
      const result = await a("list", { profileId });
      assert.equal(result.reminders.length, 2);
      assert.ok(!JSON.stringify(result.records).includes(payload.data.title));
    },
  );
  await t.test(
    "clinical focus, evidence and separate handover consent",
    async () => {
      for (const scope of [
        ["Questions", "Summary"],
        ["Handover"],
        ["Handover", "Summary", "Questions"],
      ]) {
        const key = await share(scope);
        const { snapshot } = await guest("shared", key);
        const req = { ...key, snapshot };
        await guest("sharedPrint", req, scope.includes("Handover") ? 200 : 403);
        await guest("sharedPrint", { ...req, snapshot: "stale" }, 410);
        if (scope.length < 3) {
          await guest("sharedHandover", req, 403);
          continue;
        }
        const ask = {
          ...req,
          focus: "Lab trends",
          question: "phase4-question",
        };
        await guest("sharedAsk", { ...ask, focus: "unsupported" }, 400);
        for (const response of [
          await guest("sharedAsk", ask),
          await guest("sharedHandover", {
            ...req,
            question: "private-marker",
            history: [{ answer: "private-marker" }],
          }),
        ]) {
          assert.deepEqual(response.sources, [1]);
          assert.equal(
            response.answer,
            "Evidence [1] unknown [unverified citation]",
          );
        }
      }
    },
  );
  await t.test(
    "large sharing snapshots and multilingual urgent messages",
    async () => {
      const { rows } = await sql.query(
        `INSERT INTO "Entry" (id,version,"profileId",kind,date,data) SELECT 'big-'||i,'big-v-'||i,$1,'Visit',now(),'{}'::jsonb FROM generate_series(1,1001) i RETURNING id`,
        [family],
      );
      const token = (
        await a("share", {
          profileId: family,
          scope: [],
          ids: rows.map((r) => r.id),
        })
      ).url.split("#")[1];
      const start = performance.now();
      const simultaneous = await Promise.all(
        Array.from({ length: 4 }, async () => {
          const result = await guest("shared", { token });
          assert.equal(result.records.length, 1001);
          return result.snapshot;
        }),
      );
      assert.equal(new Set(simultaneous).size, 1);
      const elapsed = Math.round(performance.now() - start);
      t.diagnostic(
        "Four concurrent authorized 1,001-record reads finished in " +
          elapsed +
          " ms",
      );
      assert.ok(
        elapsed < 15000,
        "Large history exceeded 15-second local regression budget",
      );
      await a("revokeAll", { profileId: family });
      await guest("shared", { token }, 410);
      const patient = session();
      await register(patient, user());
      const pid = (await patient("home")).profiles[0].id;
      for (const question of [
        "I am gasping for air",
        "saans nhi aa rhi",
        "سانس نہیں آ رہی",
      ]) {
        const { data } = await patient("ask", { profileId: pid, question });
        assert.match(data.answer, /emergency services|ایمرجنسی/);
      }
    },
  );
  await t.test(
    "focused retrieval, rolling context, lab review and summary invalidation",
    async () => {
      const patient = session();
      await register(patient, user());
      const profileId = (await patient("home")).profiles[0].id;
      const ask = async (question, opts = {}) =>
        (await patient("ask", { profileId, question, ...opts })).data;
      for (const value of ["14", "15"])
        await patient("create", {
          profileId,
          kind: "Lab",
          data: {},
          date: "2026-01-" + value,
          items: [
            {
              name: "Hb",
              value,
              unit: "g/dL",
              specimen: "Blood",
              collected: "2026-01-01",
            },
          ],
        });
      const latest = await ask("Show my latest lab report", {
        earlier: ["private-marker"],
      });
      assert.equal(latest.contextInfo.sent, 1);
      assert.equal(latest.contextInfo.total, 2);
      assert.equal(latest.contextInfo.flags.length, 0);
      const thread = latest.thread;
      for (let i = 0; i < 8; i++) await ask("hello", { thread });
      const trend = await ask("phase-seven trend", { thread });
      assert.equal(trend.contextInfo.earlier, 1);
      assert.equal(trend.contextInfo.sent, 2);
      assert.equal(trend.contextInfo.flags.length, 1);
      assert.deepEqual(trend.sources, [1, 2]);
      assert.match(trend.answer, /unverified citation/);
      const summary = () => ask("", { summary: true });
      const original = await summary();
      assert.equal(original.recordCount, 2);
      const before = (await admin("overview")).usage.length;
      assert.equal((await summary()).contextInfo.cached, true);
      assert.equal((await admin("overview")).usage.length, before);
      await patient("create", {
        profileId,
        kind: "Visit",
        date: new Date(),
        data: { Reason: "review" },
      });
      const updated = await summary();
      assert.equal(updated.recordCount, 3);
      assert.ok(!updated.contextInfo.cached);
    },
  );
  await t.test(
    "invalid key is disabled and session suspension is enforced",
    async () => {
      await guest("sharedAsk", { ...link, question: "bad key" }, 503);
      assert.ok(
        (await admin("overview")).keys.some(
          (k) => !k.enabled && k.error === "invalid",
        ),
      );
      await a("logout");
      await a("home", {}, 401);
      await a("login", first);
      const id = (await admin("overview")).accounts.find(
        (a) => a.email === first.email,
      ).id;
      await admin("suspend", { id, suspended: true });
      await a("home", {}, 401);
      await a("login", first, 403);
      await guest("shared", link, 410);
    },
  );
});
