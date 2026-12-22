import "dotenv/config";
import { verifyMigrations } from "../lib/migrations.mjs";
try {
  const last = await verifyMigrations();
  console.log(
    "Verified migration ledger and application columns through " + last,
  );
} catch {
  console.error(
    "Migration verification failed. Check database connectivity, schema, migration status and checksums.",
  );
  process.exitCode = 1;
}
