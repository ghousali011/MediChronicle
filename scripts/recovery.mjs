// Run with writes paused and the destination offline. Never restore authentication sessions.
import "dotenv/config";
import { Client } from "pg";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import { readFile, writeFile, mkdir, realpath, lstat } from "node:fs/promises";
import { join, resolve, relative } from "node:path";
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { z } from "zod";

const env = process.env;
const tables = [
  "Account",
  "Security",
  "Profile",
  "Entry",
  "PrescriptionItem",
  "LabObservation",
  "EncounterLink",
  "RecordRevision",
  "Share",
  "Access",
  "ApiKey",
  "Settings",
  "ConfigVersion",
  "Preference",
  "Usage",
  "Audit",
  "Operations",
];
const mode = process.argv[2],
  directory = process.argv[3];
function requireSafe(ok, message) {
  if (!ok) throw new Error(message);
}
const db = new Client({ connectionString: env.DATABASE_URL });
async function main() {
  requireSafe(
    directory && ["backup", "verify", "restore"].includes(mode),
    "Use backup, verify or restore with a private directory",
  );
  requireSafe(
    /^[a-f0-9]{64}$/i.test(env.BACKUP_KEY || "") &&
      /^[a-f0-9]{64}$/i.test(env.KEY_SECRET || "") &&
      ![env.SESSION_SECRET, env.KEY_SECRET].some(
        (k) => k?.toLowerCase() === env.BACKUP_KEY.toLowerCase(),
      ),
    "Set an independent 32-byte hex BACKUP_KEY and the original KEY_SECRET",
  );
  const key = Buffer.from(env.BACKUP_KEY, "hex");
  const fingerprint = createHash("sha256")
    .update(Buffer.from(env.KEY_SECRET, "hex"))
    .digest("hex");
  const local = env.STORAGE_PROVIDER === "local";
  requireSafe(
    local || !env.STORAGE_PROVIDER || env.STORAGE_PROVIDER === "r2",
    "Unknown storage provider",
  );
  const s3 = local
    ? null
    : new S3Client({
        region: "auto",
        endpoint: "https://" + env.R2_ACCOUNT_ID + ".r2.cloudflarestorage.com",
        credentials: {
          accessKeyId: env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        },
      });
  let archive = "";
  async function seal(name, bytes) {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(archive + "/" + name));
    const encrypted = Buffer.concat([
      iv,
      cipher.update(bytes),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    await writeFile(join(directory, name), encrypted, {
      flag: "wx",
      mode: 0o600,
    });
  }
  async function open(name) {
    const b = await readFile(join(directory, name));
    const cipher = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
    cipher.setAAD(Buffer.from(archive + "/" + name));
    cipher.setAuthTag(b.subarray(-16));
    return Buffer.concat([cipher.update(b.subarray(12, -16)), cipher.final()]);
  }
  async function original(row, bytes) {
    const { id, kind, mime } = row;
    if (!local) {
      const ref = { Bucket: env.R2_BUCKET, Key: "records/" + id };
      if (bytes)
        return s3.send(
          new PutObjectCommand({
            ...ref,
            IfNoneMatch: "*",
            Body: bytes,
            ContentType: mime,
          }),
        );
      return Buffer.from(
        await (
          await s3.send(new GetObjectCommand(ref))
        ).Body.transformToByteArray(),
      );
    }
    const root = resolve(env.LOCAL_UPLOAD_DIR || "uploads");
    const folder = join(
      root,
      kind === "Prescription"
        ? "prescriptions"
        : kind === "Lab"
          ? "lab-reports"
          : "documents",
    );
    const ext = {
      "application/pdf": "pdf",
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    }[mime];
    requireSafe(ext, "Unknown file format");
    if (bytes) await mkdir(folder, { recursive: true, mode: 0o700 });
    const path = join(folder, id + "." + ext);
    requireSafe(
      (await realpath(folder)) === folder,
      "Storage must use real directories",
    );
    if (bytes) return writeFile(path, bytes, { flag: "wx", mode: 0o600 });
    requireSafe((await lstat(path)).isFile(), "Missing original");
    return readFile(path);
  }
  const saving = mode === "backup";
  if (saving) {
    requireSafe(
      relative(
        process.cwd(),
        await realpath(resolve(directory, "..")),
      ).startsWith(".."),
      "Use a private backup directory outside the checkout",
    );
    await mkdir(directory, { mode: 0o700 });
  } else {
    const meta = JSON.parse(await open("manifest"));
    requireSafe(
      meta.format === 1 && meta.fingerprint === fingerprint,
      "Incompatible archive or KEY_SECRET",
    );
    archive = meta.archive;
  }
  if (saving) archive = randomBytes(16).toString("hex");
  if (mode !== "verify") {
    requireSafe(env.DATABASE_URL, "DATABASE_URL required");
    await db.connect();
    await db.query(
      saving ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN",
    );
    const schema = env.DB_SCHEMA || "public";
    requireSafe(/^[A-Za-z_][A-Za-z0-9_]*$/.test(schema), "Invalid schema");
    await db.query('SET LOCAL search_path TO "' + schema + '"');
    if (!saving) {
      requireSafe(
        env.RESTORE_EMPTY === "yes",
        "Set RESTORE_EMPTY=yes only for an isolated empty destination",
      );
      for (const t of [
        ...tables,
        "Session",
        "PendingRegistration",
        "Limit",
        "FileCleanup",
      ]) {
        await db.query(
          'LOCK TABLE "' + t + '" IN ACCESS EXCLUSIVE MODE NOWAIT',
        );
        requireSafe(
          !(await db.query('SELECT 1 FROM "' + t + '" LIMIT 1')).rowCount,
          "Restore requires empty tables",
        );
      }
    }
  }
  let count = 0,
    files = 0;
  for (const t of tables) {
    const rows = saving
      ? (await db.query('SELECT * FROM "' + t + '"')).rows
      : JSON.parse(await open(t));
    count += rows.length;
    if (saving) await seal(t, JSON.stringify(rows));
    if (t === "Entry")
      for (const row of rows.filter((r) => r.mime)) {
        requireSafe(
          z.uuid().safeParse(row.id).success,
          "Invalid attachment identifier",
        );
        if (saving) await seal(row.id, await original(row));
        else {
          const bytes = await open(row.id);
          if (mode === "restore") await original(row, bytes);
        }
        files++;
      }
    if (mode === "restore" && rows.length) {
      if (t === "Share") for (const r of rows) r.revoked = true;
      if (t === "Operations") for (const r of rows) r.checked = null;
      await db.query(
        'INSERT INTO "' +
          t +
          '" SELECT * FROM json_populate_recordset(NULL::"' +
          t +
          '",$1::json)',
        [JSON.stringify(rows)],
      );
    }
  }
  if (mode !== "verify") await db.query("COMMIT");
  if (saving) {
    const archiveId = archive;
    archive = "";
    await seal(
      "manifest",
      JSON.stringify({
        archive: archiveId,
        format: 1,
        fingerprint,
        at: new Date(),
      }),
    );
  }
  console.log(mode + " complete · " + count + " rows · " + files + " files");
}
try {
  await main();
} catch (error) {
  console.error(
    "Recovery operation failed.",
    error.code ||
      (error.message.length < 100 && !error.message.includes("/")
        ? error.message
        : "Check configuration, archive integrity and destination."),
  );
  process.exitCode = 1;
} finally {
  await db.end().catch(() => {});
}
