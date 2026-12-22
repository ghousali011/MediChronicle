CREATE TABLE "PrescriptionItem" (
 "entryId" TEXT NOT NULL REFERENCES "Entry"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "position" INTEGER NOT NULL,
 "name" TEXT NOT NULL,
 "generic" TEXT NOT NULL,
 "strength" TEXT NOT NULL,
 "dose" TEXT NOT NULL,
 "frequency" TEXT NOT NULL,
 "duration" TEXT NOT NULL,
 "route" TEXT NOT NULL,
 "instructions" TEXT NOT NULL,
 "use" TEXT NOT NULL,
 "started" TEXT NOT NULL,
 "stopped" TEXT NOT NULL,
 "effect" TEXT NOT NULL,
 "reaction" TEXT NOT NULL,
 PRIMARY KEY ("entryId", "position")
);
CREATE INDEX "PrescriptionItem_name_idx" ON "PrescriptionItem"(name);
CREATE TABLE "LabObservation" (
 "entryId" TEXT NOT NULL REFERENCES "Entry"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "position" INTEGER NOT NULL,
 "name" TEXT NOT NULL,
 "value" TEXT NOT NULL,
 "unit" TEXT NOT NULL,
 "range" TEXT NOT NULL,
 "flag" TEXT NOT NULL,
 "specimen" TEXT NOT NULL,
 "collected" TEXT NOT NULL,
 PRIMARY KEY ("entryId", "position")
);
CREATE INDEX "LabObservation_name_idx" ON "LabObservation"(name);

CREATE TABLE "EncounterLink" (
 "entryId" TEXT PRIMARY KEY REFERENCES "Entry"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "visitId" TEXT NOT NULL REFERENCES "Entry"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 CHECK ("entryId" <> "visitId")
);
CREATE INDEX "EncounterLink_visitId_idx" ON "EncounterLink"("visitId");
CREATE TABLE "RecordRevision" (
 "entryId" TEXT NOT NULL REFERENCES "Entry"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 version TEXT NOT NULL,
 saved TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 actor TEXT NOT NULL,
 snapshot JSONB NOT NULL,
 PRIMARY KEY ("entryId",version)
);
