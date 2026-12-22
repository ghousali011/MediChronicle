import "dotenv/config";
import { Client } from "pg";
import { Prisma } from "@prisma/client";
import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const schema = process.env.DB_SCHEMA || "public";
const db = new Client({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 8000,
  statement_timeout: 10000,
});
try {
  if (!process.env.DATABASE_URL || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema))
    throw Error("configuration");
  await db.connect();
  await db.query("BEGIN READ ONLY");
  const { rows } = await db.query(
    "SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=$1",
    [schema],
  );
  const present = new Set(rows.map((r) => r.table_name + "." + r.column_name));
  const missing = [];
  for (const model of Prisma.dmmf.datamodel.models)
    for (const f of model.fields) {
      const name = (model.dbName || model.name) + "." + (f.dbName || f.name);
      if (f.kind !== "object" && !present.has(name)) missing.push(name);
    }
  if (missing.length) {
    console.error("Missing columns", missing.join(", "));
    throw Error("schema");
  }
  const migrations = (await readdir("prisma/migrations"))
    .filter((n) => /^\d+_/.test(n))
    .sort();
  const ledger = (
    await db.query(
      'SELECT migration_name,checksum,finished_at FROM "' +
        schema +
        '"."_prisma_migrations" WHERE rolled_back_at IS NULL',
    )
  ).rows;
  if (ledger.length !== migrations.length) throw Error("ledger");
  for (const name of migrations) {
    const sql = await readFile(
      "prisma/migrations/" + name + "/migration.sql",
      "utf8",
    );
    const found = ledger.find(
      (m) => m.migration_name === name && m.finished_at,
    );
    if (
      !found ||
      ![sql, sql.replace(/\r\n/g, "\n"), sql.replace(/\r?\n/g, "\r\n")].some(
        (input) =>
          createHash("sha256").update(input).digest("hex") === found.checksum,
      )
    ) {
      console.error("Unverified migration", name);
      throw Error("checksum");
    }
  }
  await db.query("COMMIT");
  console.log(
    "Verified migration ledger and application columns through " +
      migrations.at(-1),
  );
} catch {
  console.error(
    "Migration verification failed. Check database connectivity, schema, migration status and checksums.",
  );
  process.exitCode = 1;
} finally {
  await db.end();
}
