CREATE TABLE "PendingRegistration" (
  "email" TEXT PRIMARY KEY,
  "hash" TEXT NOT NULL UNIQUE,
  "expires" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "PendingRegistration_expires_idx" ON "PendingRegistration"("expires");
