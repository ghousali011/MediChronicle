import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { check, settings } from "./db";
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
export async function upload(id: string, file: File) {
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
  await client().send(
    new PutObjectCommand({ ...object(id), Body: b, ContentType: mime }),
  );
  return mime;
}
export async function read(id: string) {
  return (
    await client().send(new GetObjectCommand(object(id)))
  ).Body!.transformToByteArray();
}
export async function remove(id: string) {
  await client().send(new DeleteObjectCommand(object(id)));
}
