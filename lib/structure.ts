import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db, check } from "./db";
import {
  usage,
  linkable,
  describe,
  supportsItems,
  medicineFields,
  labFields,
} from "./items";
export const withItems = {
  medicines: { orderBy: { position: "asc" } },
  observations: { orderBy: { position: "asc" } },
  encounter: { select: { visitId: true } },
} as const;
type ClinicalEntry = Prisma.EntryGetPayload<{ include: typeof withItems }>;
const text = z.string().trim().max(2000);
const date = z.union([z.literal(""), z.iso.date()]).default("");
function columns<K extends string>(keys: readonly K[]) {
  return Object.fromEntries(keys.map((k) => [k, text.default("")])) as Record<
    K,
    z.ZodDefault<typeof text>
  >;
}
const medicine = z
  .object({
    ...columns(medicineFields),
    name: text.min(1),
    use: z.enum(usage).default(usage[0]),
    started: date,
    stopped: date,
  })
  .refine(
    (r) => !r.stopped || !r.started || r.stopped >= r.started,
    "End date precedes start date",
  );
const lab = z.object({
  ...columns(labFields),
  name: text.min(1),
  collected: date,
});
export function lines(e: Partial<ClinicalEntry>) {
  return (e.medicines?.length ? e.medicines : e.observations || []).map(
    ({ entryId, position, ...row }) => row,
  );
}
export function revision(e: ClinicalEntry, actor: string) {
  const snapshot = {
    date: (e.data as Record<string, string>)._localTime || e.date.toISOString(),
    data: e.data,
    status: e.status,
    verifiedAt: e.verifiedAt?.toISOString() ?? null,
    items: lines(e),
    visitId: e.encounter?.visitId ?? null,
  };
  return { revisions: { create: { version: e.version, actor, snapshot } } };
}
export async function structure(
  kind: string,
  profileId: string,
  b: Record<string, unknown>,
  prior?: ClinicalEntry,
) {
  const extra: Pick<
    Prisma.EntryUncheckedCreateInput,
    "medicines" | "observations" | "encounter"
  > = {};
  const data = z.record(z.string(), z.string()).parse(b.data);
  if (prior && (prior.encounter || b.visitId))
    check(
      b.version === prior.version,
      "Reopen the record before changing its visit.",
      409,
    );
  if (prior && lines(prior).length)
    check(
      Array.isArray(b.items) && b.version === prior.version,
      "Reopen the latest record to edit individual items.",
      409,
    );
  if (b.items !== undefined) {
    check(supportsItems(kind), "This record cannot have result rows.", 400);
    const field = kind === "Lab" ? "Results" : "Medicines";
    const parsed =
      kind === "Lab"
        ? z.array(lab).safeParse(b.items)
        : z.array(medicine).safeParse(b.items);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      check(
        false,
        "Check row " +
          (Number(issue.path[0]) + 1) +
          " · " +
          String(issue.path[1] || "dates or values"),
        400,
      );
    }
    const rows = parsed.data;
    if (rows.length) {
      data[field] = rows.map((r) => describe(r, kind)).join("\n");
      if (kind === "Prescription") data["Medicine use"] = "Unknown";
    }
    if (kind === "Lab")
      extra.observations = {
        create: rows.map((r, position) => ({ ...lab.parse(r), position })),
      };
    else
      extra.medicines = {
        create: rows.map((r, position) => ({ ...medicine.parse(r), position })),
      };
  }
  if (b.visitId) {
    check(linkable(kind), "Choose a linkable record.", 400);
    const visitId = z.uuid().parse(b.visitId);
    check(
      await db.entry.findFirst({
        where: { id: visitId, profileId, kind: "Visit" },
        select: { id: true },
      }),
      "Choose a visit from this profile.",
      400,
    );
    extra.encounter = { create: { visitId } };
  }
  return { data, extra };
}
export function replacements(
  extra: Awaited<ReturnType<typeof structure>>["extra"],
  e: ClinicalEntry,
  b: Record<string, unknown>,
): Prisma.EntryUncheckedUpdateInput {
  return {
    ...(extra.medicines
      ? { medicines: { deleteMany: {}, ...extra.medicines } }
      : {}),
    ...(extra.observations
      ? { observations: { deleteMany: {}, ...extra.observations } }
      : {}),
    ...(b.visitId
      ? {
          encounter: {
            upsert: {
              create: { visitId: String(b.visitId) },
              update: { visitId: String(b.visitId) },
            },
          },
        }
      : b.visitId === "" && e.encounter
        ? { encounter: { delete: true } }
        : {}),
  };
}

// Allow existing records to remain readable during a rolling migration.
// Never retry a mutation without its structured data or audit snapshot.
export async function readEntries(
  selection: Pick<Prisma.EntryFindManyArgs, "where" | "orderBy">,
): Promise<ClinicalEntry[]> {
  try {
    return await db.entry.findMany({ ...selection, include: withItems });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "P2021"))
      throw error;
    const legacy = await db.entry.findMany(selection);
    return legacy.map((e) => ({
      ...e,
      medicines: [],
      observations: [],
      encounter: null,
    }));
  }
}
