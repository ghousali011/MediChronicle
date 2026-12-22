import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { db, check, settings } from "./db";
import {
  mkdir,
  readFile,
  writeFile,
  unlink,
  lstat,
  realpath,
} from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

type DocumentRef = { id: string; kind: string; mime: string | null };

function local() {
  const provider = process.env.STORAGE_PROVIDER || "r2";
  check(
    provider === "local" || provider === "r2",
    "Unknown storage provider",
    503,
  );
  check(
    provider !== "local" || !process.env.VERCEL,
    "Vercel requires R2 storage",
    503,
  );
  return provider === "local";
}

async function localPath({ id, kind, mime }: DocumentRef, create = false) {
  const root = path.resolve(process.env.LOCAL_UPLOAD_DIR || "uploads");
  const folder =
    kind === "Prescription"
      ? "prescriptions"
      : kind === "Lab"
        ? "lab-reports"
        : "documents";
  const dir = path.join(root, folder);
  const ext = new Map([
    ["application/pdf", "pdf"],
    ["image/jpeg", "jpg"],
    ["image/png", "png"],
    ["image/webp", "webp"],
  ]).get(mime ?? "");
  check(
    z.uuid().safeParse(id).success && ext,
    "Invalid stored file reference",
    500,
  );
  // Only the ignored uploads directory is safe inside the checkout.
  function privateRoot(value: string) {
    const relative = path.relative(process.cwd(), value);
    check(
      relative === "uploads" ||
        relative.startsWith(".." + path.sep) ||
        path.isAbsolute(relative),
      "Choose ./uploads or a private folder outside this project",
      503,
    );
  }
  privateRoot(root);
  if (create) await mkdir(root, { recursive: true, mode: 0o700 });
  privateRoot(await realpath(root));
  check(!(await lstat(root)).isSymbolicLink(), "Invalid upload directory", 503);
  if (create) await mkdir(dir, { recursive: true, mode: 0o700 });
  check(
    !(await lstat(dir)).isSymbolicLink(),
    "Invalid document directory",
    503,
  );
  return path.join(dir, id + "." + ext);
}

function client() {
  const {
    R2_ACCOUNT_ID: id,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
    R2_BUCKET,
  } = process.env;
  check(
    id && accessKeyId && secretAccessKey && R2_BUCKET,
    "Private R2 storage is not configured",
    503,
  );
  return new S3Client({
    region: "auto",
    endpoint: "https://" + id + ".r2.cloudflarestorage.com",
    credentials: { accessKeyId, secretAccessKey },
  });
}
const object = (id: string) => ({
  Bucket: process.env.R2_BUCKET,
  Key: "records/" + id,
});
export async function validateUpload(file: File) {
  const cfg = await settings();
  check(
    file.size > 0 && file.size <= cfg.limit * 1000000,
    "File exceeds limit or is empty",
    400,
  );
  const b = Buffer.from(await file.arrayBuffer());
  const mime =
    b.subarray(0, 3).toString("hex") === "ffd8ff"
      ? "image/jpeg"
      : b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        ? "image/png"
        : b.subarray(0, 5).toString() === "%PDF-"
          ? "application/pdf"
          : b.subarray(0, 4).toString() === "RIFF" &&
              b.subarray(8, 12).toString() === "WEBP"
            ? "image/webp"
            : "";
  check(
    mime && file.type === mime && cfg.formats.includes(mime),
    "Unsupported file or signature",
    400,
  );
  return { b, mime };
}
export async function upload(id: string, kind: string, file: File) {
  const { b, mime } = await validateUpload(file);
  if (local()) {
    await writeFile(await localPath({ id, kind, mime }, true), b, {
      flag: "wx",
      mode: 0o600,
    });
    return mime;
  }
  await client().send(
    new PutObjectCommand({ ...object(id), Body: b, ContentType: mime }),
  );
  return mime;
}
export async function read(doc: DocumentRef) {
  if (local()) {
    const file = await localPath(doc);
    check((await lstat(file)).isFile(), "Invalid stored file", 404);
    return readFile(file);
  }
  const { id } = doc;
  return (
    await client().send(new GetObjectCommand(object(id)))
  ).Body!.transformToByteArray();
}
export async function remove(doc: DocumentRef) {
  if (local()) {
    const file = await localPath(doc);
    return unlink(file).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== "ENOENT") throw err;
    });
  }
  const { id } = doc;
  await client().send(new DeleteObjectCommand(object(id)), {
    abortSignal: AbortSignal.timeout(5000),
  });
}

// Queue only storage identifiers in the same transaction as the record deletion.
export async function drainCleanup(ids?: string[]) {
  const jobs = await db.fileCleanup.findMany({
    where: { id: { in: ids } },
    orderBy: { queued: "asc" },
    take: ids ? 5 : 40,
  });
  const deadline = Date.now() + 10000;
  for (const job of jobs) {
    if (Date.now() >= deadline) break;
    try {
      await remove(job);
      await db.fileCleanup.deleteMany({ where: { id: job.id } });
    } catch {
      await db.fileCleanup.updateMany({
        where: { id: job.id },
        data: { queued: new Date() },
      });
      console.warn("Document cleanup pending");
    }
  }
}

// Exercise the same private storage path without reading a patient object.
export async function checkStorage() {
  const doc = {
    id: crypto.randomUUID(),
    kind: "Document",
    mime: "application/pdf",
  };
  const bytes = Buffer.from("%PDF-1.4\n% MediChronicle storage check\n%%EOF");
  if (local()) {
    const path = await localPath(doc, true);
    await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
    try {
      check(bytes.equals(await read(doc)));
    } finally {
      await remove(doc);
    }
    return;
  }
  const r2 = client();
  const ref = object(doc.id);
  const timeout = () => ({ abortSignal: AbortSignal.timeout(8000) });
  try {
    await r2.send(
      new PutObjectCommand({
        ...ref,
        Body: bytes,
        ContentType: doc.mime,
        IfNoneMatch: "*",
      }),
      timeout(),
    );
    try {
      const result = await r2.send(new GetObjectCommand(ref), timeout());
      check(bytes.equals(await result.Body!.transformToByteArray()));
    } finally {
      await r2.send(new DeleteObjectCommand(ref), timeout());
    }
  } finally {
    r2.destroy();
  }
}
