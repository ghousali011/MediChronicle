CREATE TABLE "FileCleanup" (
  "id" TEXT PRIMARY KEY,
  "kind" TEXT NOT NULL,
  "mime" TEXT NOT NULL,
  "queued" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "FileCleanup_queued_idx" ON "FileCleanup"("queued");
