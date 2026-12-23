import { processDocument } from "./process-document";
import { generationBudget } from "./ai-time";
import {
  lines,
  revision,
  withItems,
  structure,
  replacements,
  readEntries,
} from "./structure";
import { clinicalModes, handoverPrompt } from "./clinical";
import { emailReady, reminderAction } from "./reminders";
import { proposal, suggestion } from "./memory";
import { intent, labDifferences } from "./intelligence";
import { relevantMessages, earlierQuestions } from "./companion";
import { localResponse, terms } from "./companion";
import { appOrigin } from "./origin";
import { verify } from "@node-rs/argon2";
import { z } from "zod";
import { randomUUID, createHash } from "node:crypto";
import { db, settings, check, digest, token, Problem, throttle } from "./db";
import { fieldLimit, fields, kinds, scopes } from "./fields";
import { generate } from "./ai";
import { drainCleanup, read, remove, upload, validateUpload } from "./storage";
import type { Entry, Profile } from "@prisma/client";
type Body = Record<string, unknown>;
const uuid = z.string().uuid();
const strings = z.array(z.string().max(80)).max(1000);
function validate(kind: string, data: unknown) {
  const obj = z.record(z.string(), z.string()).parse(data);
  for (const field of fields[kind])
    check(
      (obj[field]?.length ?? 0) <= fieldLimit(kind),
      field + " exceeds " + fieldLimit(kind) + " characters.",
      400,
    );
  const clean = Object.fromEntries(
    fields[kind].map((k) => [k, obj[k]?.trim() ?? ""]),
  );
  check(
    Object.values(clean).some(Boolean) && (kind !== "Profile" || clean.Name),
    "Enter record details",
    400,
  );
  if (kind === "Prescription" && clean.Medicines)
    clean["Medicine use"] = z
      .enum([
        "Assumed taken (unconfirmed)",
        "Confirmed taken",
        "Partly taken",
        "Not taken",
        "Unknown",
      ])
      .default("Assumed taken (unconfirmed)")
      .parse(obj["Medicine use"] || undefined);
  if (
    ["Prescription", "Visit"].includes(kind) &&
    clean["Follow-up"] &&
    obj["Follow-up status"] === "Completed"
  )
    clean["Follow-up status"] = "Completed";
  if (kind === "Symptom") {
    check(clean.Symptom, "Enter the symptom", 400);
    check(
      !clean.Severity || /^(?:10|[0-9])$/.test(clean.Severity),
      "Enter a severity from 0 to 10",
      400,
    );
    check(
      !clean.Onset ||
        !clean["Resolved on"] ||
        clean.Onset <= clean["Resolved on"],
      "Resolution cannot precede onset",
      400,
    );
  }
  if (kind === "Allergy") check(clean.Allergen, "Enter the allergen", 400);
  for (const key of ["Collection date", "Report date", "Onset", "Resolved on"])
    if (clean[key])
      check(
        z.iso.date().safeParse(clean[key]).success,
        "Check " + key + " (YYYY-MM-DD)",
        400,
      );
  if (kind === "Lab" && clean["Collection date"] && clean["Report date"])
    check(
      clean["Collection date"] <= clean["Report date"],
      "Report date cannot precede collection",
      400,
    );
  if (kind === "Memory") {
    check(clean.Notes, "Enter a memory", 400);
    check(
      !clean.Severity || /^(10|[0-9])$/.test(clean.Severity),
      "Severity must be from 0 to 10",
      400,
    );
    if (clean["Follow-up"]) z.iso.date().parse(clean["Follow-up"]);
  }
  return clean;
}
function fileResponse(e: Entry, bytes: Uint8Array) {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": e.mime!,
      "Content-Disposition":
        'attachment; filename="document.' + e.mime!.split("/")[1] + '"',
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox; default-src 'none'",
    },
  });
}
// The database timestamp remains the instant. Preserve the calendar time
// entered on the device for records viewed from another timezone.
function eventData(kind: string, input: unknown, b: Body) {
  const data = validate(kind, input);
  if (b.localTime) {
    const local = z.iso
      .datetime({ local: true, precision: -1 })
      .parse(b.localTime);
    check(
      local.length === 16 &&
        Math.abs(
          Date.parse(local + "Z") - z.coerce.date().parse(b.date).getTime(),
        ) <=
          14 * 3600000,
      "Check the event time and timezone",
      400,
    );
    data._localTime = local;
  }
  if (kind === "Prescription" && Array.isArray(b.items) && b.items.length)
    data["Medicine use"] = "See individual medicines";
  return data;
}
function presentation(e: Entry) {
  const { _localTime, ...data } = e.data as Record<string, string>;
  return { ...e, date: _localTime || e.date.toISOString(), data };
}
function publicEntry(e: Entry, i: number) {
  const visible = presentation(e);
  return {
    source: i + 1,
    kind: e.kind,
    date: visible.date,
    data: visible.data,
    status:
      e.status === "verified"
        ? "Patient verified"
        : e.status === "manual"
          ? "Patient reported"
          : "Patient entered • extraction excluded",
  };
}
const replySchema = z.object({
  memory: proposal.optional(),
  answer: z.string(),
  sources: z.array(z.number()),
});

// Keep original source numbers through every reduction. Never silently drop older records.
async function answerHistory(
  task: string,
  question: string,
  profile: unknown,
  records: Entry[],
  history: unknown,
  doctor: boolean,
  recall: unknown,
  focus?: string,
  earlier: string[] = [],
) {
  const deadline = Date.now() + generationBudget;
  const plan =
    task === "Question"
      ? intent(question)
      : { intent: "summary", kind: undefined };
  const days = records.map((e) => presentation(e).date.slice(0, 10));
  const latest = plan.kind
    ? days
        .filter((_, i) => records[i].kind === plan.kind)
        .sort()
        .at(-1)
    : undefined;
  const selected = new Set(
    records.flatMap((e, i) =>
      !latest || (e.kind === plan.kind && days[i] === latest) ? [i + 1] : [],
    ),
  );
  const common = {
    intent: plan.intent,
    earlier: earlier.length ? earlier : undefined,
    scope: latest
      ? "Only latest " + plan.kind + " by record date"
      : "Full authorized history",
    today: new Date(),
    question,
    profile: Object.fromEntries(
      Object.entries(profile as Body).filter(
        ([key]) =>
          !["Name", "Phone", "Address", "Emergency contact"].includes(key),
      ),
    ),
    history,
    recall,
    focus,
  };
  type Item = ReturnType<typeof publicEntry> & {
    repeats?: { source: number; date: string }[];
  };
  const sourceNumbers = new Map(records.map((e, i) => [e.id, i + 1]));
  const context: Item[] = [];
  const unique = new Map<string, Item>();
  for (const [index, record] of records.entries()) {
    if (!selected.has(index + 1)) continue;
    const entry = publicEntry(record, index);
    entry.data = Object.fromEntries(
      Object.entries(entry.data as Record<string, string>).filter(
        ([key, value]) => key !== "Patient" && value,
      ),
    );
    const linked = (
      record as Entry & { encounter?: { visitId: string } | null }
    ).encounter;
    if (linked && selected.has(sourceNumbers.get(linked.visitId) ?? 0))
      entry.data["Linked visit source"] = String(
        sourceNumbers.get(linked.visitId),
      );
    if (task === "Question") {
      // Keep every occurrence but transmit identical clinical text only once.
      const key = JSON.stringify([entry.kind, entry.status, entry.data]);
      const previous = unique.get(key);
      if (previous) {
        (previous.repeats ??= []).push({
          source: entry.source,
          date: entry.date,
        });
        continue;
      }
      unique.set(key, entry);
    }
    context.push(entry);
  }
  // Prioritize matching evidence without losing records that use different terminology.
  if (task === "Question") {
    const keywords = terms(question);
    const scores = new Map(
      context.map((entry) => {
        const tokens = terms(JSON.stringify(entry));
        return [entry, [...keywords].filter((term) => tokens.has(term)).length];
      }),
    );
    context.sort((a, b) => scores.get(b)! - scores.get(a)!);
  }
  const batches: Item[][] = [[]];
  let size = 0;
  for (const entry of context) {
    const length = JSON.stringify(entry).length;
    if (size && size + length > 100000) {
      batches.push([]);
      size = 0;
    }
    batches[batches.length - 1].push(entry);
    size += length;
  }
  type Brief = z.infer<typeof replySchema>;
  async function reduce(input: unknown, allowed: number[]): Promise<Brief> {
    const result = replySchema.parse(
      await generate(task, input, undefined, false, doctor, deadline),
    );
    const ids = new Set(allowed);
    const sources = [...new Set(result.sources.filter((n) => ids.has(n)))];
    const answer = result.answer.replace(
      /\[(\d+(?:\s*,\s*\d+)*)\]/g,
      (_, raw: string) =>
        raw
          .split(",")
          .map(Number)
          .map((n) => {
            if (!ids.has(n)) return "[unverified citation]";
            if (!sources.includes(n)) sources.push(n);
            return "[" + n + "]";
          })
          .join(" "),
    );
    return { ...result, answer, sources };
  }
  let briefs: Brief[] = [];
  for (const batch of batches) {
    briefs.push(
      await reduce(
        { ...common, partial: batches.length > 1, records: batch },
        batch.flatMap((e) => [
          e.source,
          ...(e.repeats ?? []).map((r) => r.source),
        ]),
      ),
    );
  }
  while (briefs.length > 1) {
    const next: Brief[] = [];
    for (let i = 0; i < briefs.length; i += 12) {
      const group = briefs.slice(i, i + 12);
      next.push(
        await reduce(
          { ...common, partial: briefs.length > 12, briefs: group },
          group.flatMap((b) => b.sources),
        ),
      );
    }
    briefs = next;
  }
  return {
    contextInfo: {
      scope: common.scope,
      total: records.length,
      sent: selected.size,
      earlier: earlier.length,
      flags: labDifferences(records, selected),
    },
    answer: briefs[0].answer,
    sources: briefs[0].sources,
    ...(!doctor && task === "Question" && briefs[0].memory
      ? { memory: briefs[0].memory }
      : {}),
    question,
    ...(task === "Question" ? {} : { recordCount: records.length }),
  };
}
async function ask(
  b: Body,
  data: unknown,
  records: Entry[],
  doctor = false,
  recall?: unknown,
) {
  const question = z
    .string()
    .trim()
    .min(1)
    .max(1500)
    .parse(
      b.summary && !b.specialty ? "Summarize my medical history" : b.question,
    );
  const task = b.summary
    ? b.specialty && b.specialty !== "Full history"
      ? "Specialty"
      : "Summary"
    : "Question";
  const history =
    task === "Question"
      ? z
          .array(
            z.object({
              question: z.string().max(1500),
              answer: z.string().max(3000),
            }),
          )
          .max(8)
          .optional()
          .parse(b.history)
      : undefined;
  if (!doctor && task === "Question") {
    const answer = localResponse(question);
    if (answer) return { answer, question, sources: [] as number[] };
  }
  const result = await answerHistory(
    task,
    question,
    data,
    records,
    history,
    doctor,
    recall,
    doctor && task === "Question"
      ? z.enum(clinicalModes).optional().parse(b.focus)
      : undefined,
    task === "Question"
      ? z.array(z.string().max(1500)).max(5).optional().parse(b.earlier)
      : undefined,
  );
  if (/^(?:unavailable|not available|n\/a)[.! ]*$/i.test(result.answer))
    return {
      ...result,
      answer:
        "I couldn’t find a clear answer in the supplied history. Could you tell me which symptom, medicine or date you mean?",
      sources: [],
    };
  return result;
}
export async function shared(action: string, b: Body) {
  const hash = digest(z.string().length(43).parse(b.token));
  await throttle(hash, 100);
  const where = {
    hash,
    expires: { gt: new Date() },
    revoked: false,
    profile: { account: { suspended: false, admin: false } },
  };
  const s = await db.share.findFirst({ where, include: { profile: true } });
  check(s, "This share is unavailable or expired", 410);
  const allowAI =
    (await db.security.findUnique({ where: { owner: s.profile.owner } }))
      ?.sharedAI !== false;
  const has = (v: string) =>
    s.scope.includes(v) && (allowAI || !["Questions", "Summary"].includes(v));
  const data = Object.fromEntries(
    Object.entries(s.profile.data as Record<string, string>).filter(([k]) =>
      has(
        k === "Allergies"
          ? "Allergies"
          : fields.Profile.indexOf(k) < 8
            ? "Basic"
            : "Health",
      ),
    ),
  );
  const selection = {
    where: {
      profileId: s.profileId,
      version: { in: s.versions },
      kind: { in: kinds },
    },
    orderBy: [{ date: "desc" as const }, { id: "asc" as const }],
  };
  if (action === "heartbeat" || action === "sharedFile") {
    const versions = await db.entry.findMany({
      ...selection,
      select: { version: true },
    });
    const current = digest(
      JSON.stringify([hash, allowAI, data, versions.map((e) => e.version)]),
    );
    check(
      b.snapshot === undefined || b.snapshot === current,
      "Shared information changed. Reopen the link.",
      410,
    );
    if (action === "heartbeat") return { ok: true };
    check(has("Originals"));
    const version = versions.find(
      (v) => digest(hash + v.version) === b.ref,
    )?.version;
    check(version);
    const entry = await db.entry.findFirst({
      where: { ...selection.where, version },
    });
    check(entry?.mime);
    await db.access.create({ data: { shareId: s.id, action } });
    const bytes = await read(entry);
    let response: Response;
    if (b.thumbnail === true && entry.mime.startsWith("image/")) {
      const sharp = (await import("sharp")).default;
      const preview = await sharp(bytes, { limitInputPixels: 50000000 })
        .rotate()
        .resize(420, 420, { fit: "inside", withoutEnlargement: true })
        .webp()
        .toBuffer();
      response = fileResponse({ ...entry, mime: "image/webp" }, preview);
    } else response = fileResponse(entry, bytes);
    await verifyAccess(versions.length);
    return response;
  }
  const records = await readEntries(selection);
  const visits = new Map(records.map((e, i) => [e.id, i + 1]));
  const snapshot = digest(
    JSON.stringify([hash, allowAI, data, records.map((e) => e.version)]),
  );
  if (b.snapshot !== undefined)
    check(
      snapshot === b.snapshot,
      "Shared information changed. Reopen the link.",
      410,
    );
  if (action === "sharedHandover" || action === "sharedPrint") {
    check(has("Handover") && b.snapshot === snapshot);
    if (action === "sharedHandover") check(has("Summary"));
  }
  await db.access.create({ data: { shareId: s.id, action } });
  if (action === "sharedPrint") return { ok: true };
  if (action === "shared")
    return {
      data,
      snapshot,
      expires: s.expires,
      scope: s.scope.filter(has),
      records: records.map((e, i) => ({
        ...publicEntry(e, i),
        items: lines(e),
        visitSource: e.encounter ? visits.get(e.encounter.visitId) : undefined,
        mime: has("Originals") ? e.mime : null,
        ref: digest(hash + e.version),
      })),
    };
  let result;
  if (action === "sharedHandover") {
    await throttle("ai" + hash, 5);
    result = await answerHistory(
      "Summary",
      handoverPrompt,
      data,
      records,
      undefined,
      true,
      undefined,
      "Handover",
    );
  } else {
    check(b.summary ? has("Summary") : has("Questions"));
    await throttle("ai" + hash, 5);
    if (b.summary)
      b.question =
        "Summarize history for " +
        z
          .enum([
            "General physician",
            "Cardiology",
            "Dermatology",
            "Medication",
            "Laboratory",
            "Full history",
          ])
          .parse(b.specialty);
    result = await ask(b, data, records, true);
  }
  await verifyAccess(records.length);
  return result;
  async function verifyAccess(count: number) {
    check(
      await db.share.findFirst({
        where: { ...where, expires: { gt: new Date() } },
      }),
    );
    // An in-flight response must not resurrect an edited or withdrawn source.
    if (
      (await db.entry.count({
        where: {
          profileId: selection.where.profileId,
          version: selection.where.version,
          kind: { in: kinds },
        },
      })) !== count
    )
      throw new Problem("Shared information changed. Reopen the link.", 410);
  }
}
export async function patient(
  action: string,
  b: Body,
  owner: string,
  file?: File,
) {
  if (action === "home")
    return {
      profiles: await db.profile.findMany({
        where: { owner },
        orderBy: { id: "asc" },
      }),
    };
  if (action === "export")
    return {
      profiles: await db.profile.findMany({
        where: { owner },
        include: { records: { include: { ...withItems, revisions: true } } },
      }),
    };
  if (action === "profile" && !b.profileId)
    return db.profile.create({
      data: { owner, data: validate("Profile", b.data) },
    });
  const profileId = uuid.parse(b.profileId);
  const profile = await db.profile.findFirst({
    where: { id: profileId, owner },
  });
  check(profile);
  async function consent(scope: "document" | "chat") {
    check(
      b.aiConsent === scope + "-v1",
      "Confirm AI processing before continuing. Refresh if this page was already open.",
      403,
    );
    check(
      (await db.security.findUnique({ where: { owner } }))?.[scope] !== false,
      "AI processing is disabled in Settings",
    );
    await throttle("ai" + owner, 8);
    await db.audit.create({
      data: { actor: owner, action: "aiConsent " + scope + "-v1" },
    });
  }
  async function documentDraft(
    kind: string,
    source: string | { mimeType: string; data: string },
  ) {
    const groq = b.groqConsent === "document-text-v1";
    if (groq)
      await db.audit.create({
        data: { actor: owner, action: "aiConsent document-text-v1" },
      });
    return processDocument(
      kind,
      source,
      (profile!.data as Record<string, string>).Name || "",
      groq,
    );
  }
  // Drafts stay in the browser. Bind the untouched extraction to the source
  // bytes and profile so an edited form cannot change the AI provenance.
  if (action === "previewDocument" || action === "addDocument") {
    check(file, "Choose an image or PDF", 400);
    const kind = z.enum(["Prescription", "Lab"]).parse(b.kind);
    const { b: bytes, mime } = await validateUpload(file);
    const fingerprint = createHash("sha256").update(bytes).digest("hex");
    const seal = (extraction: unknown) =>
      digest(
        JSON.stringify(["document", profileId, kind, fingerprint, extraction]),
      );
    if (action === "previewDocument") {
      await consent("document");
      const extraction = await documentDraft(kind, {
        mimeType: mime,
        data: bytes.toString("base64"),
      });
      return { extraction, proof: seal(extraction) };
    }
    const manual = b.manual === true;
    const extraction = manual
      ? undefined
      : z.record(z.string(), z.string()).parse(b.extraction);
    check(
      manual
        ? b.proof === undefined && b.extraction === undefined
        : b.proof === seal(extraction),
      "This preview no longer matches the file. Please extract it again.",
      409,
    );
    const structured = await structure(kind, profileId, b);
    const data = eventData(kind, structured.data, b);
    const date = z.coerce.date().parse(b.date);
    const id = randomUUID();
    await upload(id, kind, file);
    try {
      return await db.entry.create({
        data: {
          id,
          profileId,
          kind,
          mime,
          ...structured.extra,
          bytes: file.size,
          date,
          data,
          extraction,
          status: manual ? "manual" : "verified",
          verifiedAt: manual ? undefined : new Date(),
          verifiedBy: manual ? undefined : owner,
        },
      });
    } catch (err) {
      await remove({ id, kind, mime });
      throw err;
    }
  }
  const where = { id: profileId, owner };
  if (action === "profile") {
    const data = validate("Profile", b.data);
    return db.$transaction(async (tx) => {
      await tx.share.updateMany({
        where: { profileId },
        data: { revoked: true },
      });
      return tx.profile.update({ where, data: { data } });
    });
  }
  if (action === "revisions") {
    const id = z.uuid().parse(b.id);
    check(
      await db.entry.findFirst({
        where: { id, profileId, kind: { in: kinds } },
        select: { id: true },
      }),
    );
    return db.recordRevision.findMany({
      where: { entryId: id },
      orderBy: { saved: "desc" },
    });
  }
  const records = await readEntries({
    where: { profileId },
    orderBy: [{ date: "desc" }, { id: "asc" }],
  });
  for (const record of records) {
    if (record.kind === "Prescription") {
      const data = record.data as Record<string, string>;
      if (data.Medicines && !data["Medicine use"])
        data["Medicine use"] = "Assumed taken (unconfirmed)";
    }
  }
  if (action === "list") {
    const { formats, limit } = await settings();
    return {
      upload: { formats, limit },
      records: records
        .filter((e) => e.kind !== "Reminder")
        .map((e) => {
          const { medicines, observations, encounter, ...entry } = e;
          return {
            ...presentation(entry),
            items: lines(e),
            visitId: encounter?.visitId,
          };
        }),
      reminders: records.filter((e) => e.kind === "Reminder"),
      emailReady: emailReady(),
      shares: await db.share.findMany({
        where: { profileId },
        omit: { hash: true },
        orderBy: { created: "desc" },
        include: { accesses: { orderBy: { at: "desc" } } },
      }),
    };
  }
  if (
    ["scheduleReminder", "completeReminder", "removeReminder"].includes(action)
  )
    return reminderAction(action, profileId, b, records);
  if (action === "checkIn") {
    const item = records.find((e) => e.id === b.id && e.kind === "Memory");
    check(
      item && item.version === b.version,
      "Note changed or unavailable",
      409,
    );
    const outcome = z
      .enum(["Recovered", "Improving", "Unchanged", "Worse"])
      .parse(b.outcome);
    const severity = z
      .string()
      .regex(/^(10|[0-9])?$/)
      .parse(b.severity ?? "");
    const next =
      outcome !== "Recovered" && b.next ? z.iso.date().parse(b.next) : "";
    check(
      !next || next >= new Date().toISOString().slice(0, 10),
      "Choose today or a future date",
      400,
    );
    const previous = item.data as Record<string, string>;
    const line =
      new Date().toISOString().slice(0, 10) +
      " · " +
      outcome +
      (severity ? " · " + severity + "/10" : "");
    const data = validate("Memory", {
      ...previous,
      Outcome: outcome,
      "Follow-up": next,
    });
    if (previous._localTime) data._localTime = previous._localTime;
    data["Check-ins"] = z
      .string()
      .max(12000)
      .parse([previous["Check-ins"], line].filter(Boolean).join("\n"));
    return db.entry.update({
      where: { id: item.id, profileId, version: item.version },
      data: { ...revision(item, owner), data, version: randomUUID() },
    });
  }
  if (action === "deleteProfile" || action === "deleteAccount") {
    const account = await db.account.findUniqueOrThrow({
      where: { id: owner },
    });
    check(
      await verify(account.password, z.string().max(128).parse(b.password)),
      "Incorrect password",
    );
    const all = action === "deleteAccount";
    check(
      all || (await db.profile.count({ where: { owner } })) > 1,
      "Keep one profile",
    );
    const filter = all ? { profile: { owner } } : { profileId };
    const ids = await db.$transaction(
      async (tx) => {
        const docs = await tx.entry.findMany({
          where: { ...filter, mime: { not: null } },
          select: { id: true, kind: true, mime: true },
        });
        if (docs.length)
          await tx.fileCleanup.createMany({
            data: docs.map((e) => ({ ...e, mime: e.mime! })),
          });
        if (all) await tx.account.delete({ where: { id: owner } });
        else await tx.profile.delete({ where });
        return docs.map((e) => e.id);
      },
      { isolationLevel: "Serializable" },
    );
    if (ids.length)
      await drainCleanup(ids).catch(() => console.warn("Cleanup deferred"));
    return { ok: true };
  }
  if (action === "logMedicines") {
    const date = z.coerce.date().parse(b.date);
    const items = z
      .array(z.record(z.string(), z.string()))
      .min(1)
      .max(50)
      .parse(b.items);
    return db.entry.createMany({
      data: items.map((item) => {
        const data = eventData("Taken", item, b);
        check(data.Medicine, "Enter each medicine name", 400);
        return { profileId, kind: "Taken", date, data };
      }),
    });
  }
  if (action === "reviewMemory") {
    const source = records.find((r) => r.kind === "Chat" && r.id === b.source);
    check(source);
    const { draft, memoryState, ...chat } = source.data as Record<
      string,
      string
    >;
    check(!memoryState, "Message already reviewed", 409);
    const dismiss = b.dismiss === true;
    const data = dismiss ? null : eventData("Memory", b.data, b);
    const target = b.id
      ? records.find((r) => r.id === b.id && r.kind === "Memory")
      : undefined;
    if (b.id)
      check(
        target && target.version === b.version,
        "Memory changed. Reopen it before updating.",
        409,
      );
    if (target && data)
      data["Check-ins"] =
        (target.data as Record<string, string>)["Check-ins"] || "";
    const date = dismiss ? null : z.coerce.date().parse(b.date);
    const origins = z
      .object({ messages: z.array(uuid) })
      .safeParse(target?.extraction);
    const extraction = {
      messages: [...(origins.success ? origins.data.messages : []), source.id],
    };
    return db.$transaction(async (tx) => {
      const updated = await tx.entry.updateMany({
        where: {
          profileId,
          id: source.id,
          version: source.version,
          kind: "Chat",
        },
        data: {
          version: randomUUID(),
          data: { ...chat, memoryState: dismiss ? "dismissed" : "saved" },
        },
      });
      check(updated.count === 1, "Message changed. Refresh and retry.", 409);
      if (!data || !date) return { ok: true };
      if (target)
        return tx.entry.update({
          where: { id: target.id, version: target.version, profileId },
          data: {
            ...revision(target, owner),
            data,
            extraction,
            date,
            version: randomUUID(),
          },
        });
      return tx.entry.create({
        data: { profileId, kind: "Memory", data, date, extraction },
      });
    });
  }
  const threadId = () => uuid.parse(b.thread);
  const thread = () => {
    const id = threadId();
    return records.filter(
      (r) => r.kind === "Chat" && ((r.data as Body).thread ?? r.id) === id,
    );
  };
  if (action === "deleteChat" || action === "renameChat") {
    const messages = thread();
    check(messages.length);
    if (action === "deleteChat")
      return db.entry.deleteMany({
        where: {
          profileId,
          kind: "Chat",
          id: { in: messages.map((m) => m.id) },
        },
      });
    const first = messages.at(-1)!;
    return db.entry.update({
      where: { id: first.id, profileId },
      data: {
        data: {
          ...(first.data as Record<string, string>),
          title: z.string().trim().min(1).max(100).parse(b.title),
        },
      },
    });
  }
  const clinical = records.filter((e) => kinds.includes(e.kind));
  if (action === "ask") {
    const {
      Name,
      Phone,
      Address,
      "Emergency contact": contact,
      ...health
    } = profile.data as Record<string, string>;
    const messages = b.thread ? thread() : [];
    if (b.thread) check(messages.length);
    const history = messages
      .slice(0, 8)
      .reverse()
      .map((m) => {
        const d = m.data as Record<string, string>;
        return { question: d.question, answer: d.answer.slice(0, 3000) };
      });
    // Retrieve only earlier patient messages, never prior assistant claims.
    const recall =
      b.recall === true && !b.summary
        ? relevantMessages(
            String(b.question),
            records
              .filter((r) => {
                const d = r.data as Body;
                return (
                  r.kind === "Chat" &&
                  (d.thread ?? r.id) !== b.thread &&
                  d.recordCount == null &&
                  !d.memoryState
                );
              })
              .map((r) => ({
                date: r.date,
                message: String((r.data as Body).question),
              })),
          )
        : undefined;
    if (
      b.summary ||
      typeof b.question !== "string" ||
      !localResponse(b.question.trim())
    )
      await consent("chat");
    else await throttle("localReply" + owner, 30);
    const earlier = !b.summary
      ? earlierQuestions(
          String(b.question),
          messages
            .slice(8)
            .reverse()
            .filter((m) => (m.data as Body).recordCount == null)
            .map((m) => String((m.data as Body).question)),
        )
      : [];
    // Only the original generation owns a cache key so hits cannot extend its lifetime.
    const summaryKey =
      b.summary === true && !b.specialty
        ? digest(
            JSON.stringify([
              "summary-v7",
              profileId,
              health,
              clinical.map((e) => [e.id, e.version]),
              await settings(),
              new Date().toISOString().slice(0, 10),
            ]),
          )
        : undefined;
    const cached =
      summaryKey && b.refresh !== true
        ? records.find(
            (r) =>
              r.kind === "Chat" &&
              +r.date > Date.now() - 900000 &&
              (r.data as Body).summaryKey === summaryKey,
          )
        : undefined;
    const hit = cached
      ? replySchema
          .extend({
            question: z.string(),
            recordCount: z.number(),
            contextInfo: z.record(z.string(), z.unknown()),
          })
          .parse(cached.data)
      : undefined;
    const result = hit
      ? { ...hit, contextInfo: { ...hit.contextInfo, cached: true } }
      : await ask({ ...b, history, earlier }, health, clinical, false, recall);
    const { memory, ...reply } = result as typeof result & { memory?: unknown };
    const draft = !b.summary ? suggestion(reply.question, memory) : undefined;
    return db.entry.create({
      data: {
        profileId,
        kind: "Chat",
        date: new Date(),
        data: {
          ...reply,
          ...(summaryKey &&
          !hit &&
          result.sources.length &&
          !result.answer.includes("[unverified citation]")
            ? { summaryKey }
            : {}),
          ...(draft ? { draft } : {}),
          thread: b.thread ? threadId() : randomUUID(),
          sourceVersions: result.sources.map((i) => clinical[i - 1].version),
          links: result.sources.map((i) => clinical[i - 1].id),
        },
      },
    });
  }
  if (action === "share") {
    const scope = strings.parse(b.scope),
      ids = z.array(z.string().max(80)).parse(b.ids),
      minutes = z.number().int().min(1).max(10080).default(60).parse(b.minutes);
    const selected = new Set(ids);
    check(
      b.includeMemories === true ||
        !clinical.some((e) => e.kind === "Memory" && selected.has(e.id)),
      "Choose memories explicitly",
      400,
    );
    const versions = clinical
      .filter((e) => selected.has(e.id))
      .map((e) => e.version);
    check(
      scope.every((v) => scopes.includes(v)) &&
        versions.length === ids.length &&
        (versions.length || scope.some((v) => scopes.slice(0, 3).includes(v))),
      "Choose information to share",
      400,
    );
    const raw = token(),
      expires = new Date(Date.now() + minutes * 60000);
    await db.share.create({
      data: { profileId, scope, versions, hash: digest(raw), expires },
    });
    return { url: appOrigin() + "/shared#" + raw, expires };
  }
  if (action === "revokeAll" || action === "shortenShare") {
    const minutes =
      action === "shortenShare"
        ? z.number().int().min(1).max(10080).parse(b.minutes)
        : 0;
    const expires = new Date(Date.now() + minutes * 60000);
    const result = await db.share.updateMany({
      where: {
        profileId,
        revoked: false,
        expires: { gt: expires },
        ...(minutes ? { id: uuid.parse(b.id) } : {}),
      },
      data: minutes ? { expires } : { revoked: true },
    });
    check(result.count, "No active link with a longer lifetime", 409);
    await db.audit.create({ data: { actor: owner, action } });
    return { ok: true };
  }
  if (action === "revoke") {
    await db.share.update({
      where: { id: uuid.parse(b.id), profileId },
      data: { revoked: true },
    });
    return { ok: true };
  }
  if (action === "create" || action === "saveOriginal") {
    const original = action === "saveOriginal";
    if (original) check(file, "Choose an image or PDF", 400);
    const kind = original
        ? z.enum(["Prescription", "Lab"]).parse(b.kind)
        : z.enum(kinds).parse(b.kind),
      date = original ? new Date() : z.coerce.date().parse(b.date),
      id = randomUUID();
    const structured = await structure(
      kind,
      profileId,
      original ? { data: {} } : b,
    );
    const data = original
      ? { Notes: "Original file only · Upload date shown" }
      : file &&
          !structured.data.Medicines &&
          !structured.data.Results &&
          Object.values(z.record(z.string(), z.string()).parse(b.data)).every(
            (v) => !v.trim(),
          )
        ? { Notes: "Uploaded " + kind }
        : eventData(kind, structured.data, b);
    const mime = file ? await upload(id, kind, file) : null;
    try {
      return await db.entry.create({
        data: {
          id,
          kind,
          profileId,
          date,
          data,
          mime,
          ...structured.extra,
          bytes: file?.size ?? 0,
          status: original
            ? "File only"
            : mime && ["Lab", "Prescription"].includes(kind)
              ? "pending"
              : "manual",
        },
      });
    } catch (err) {
      if (mime) await remove({ id, kind, mime });
      throw err;
    }
  }
  const e = records.find((r) => r.id === b.id);
  check(e);
  const target = { id: e.id, profileId, version: e.version };
  if (action === "finishFollowUp") {
    check(
      ["Visit", "Prescription"].includes(e.kind) && b.version === e.version,
      "Refresh your follow-ups and retry.",
      409,
    );
    const data = e.data as Record<string, string>;
    check(data["Follow-up"], "No follow-up recorded", 400);
    return db.entry.update({
      where: target,
      data: {
        version: randomUUID(),
        ...revision(e, owner),
        data: { ...data, "Follow-up status": "Completed" },
      },
    });
  }
  if (action === "delete") {
    if (b.version)
      check(
        b.version === e.version,
        "Record changed. Refresh before deleting.",
        409,
      );
    await db.$transaction(async (tx) => {
      await tx.entry.delete({ where: target });
      if (e.mime)
        await tx.fileCleanup.create({
          data: { id: e.id, kind: e.kind, mime: e.mime },
        });
    });
    if (e.mime)
      await drainCleanup([e.id]).catch(() => console.warn("Cleanup deferred"));
    return { ok: true };
  }
  check(kinds.includes(e.kind));
  if (action === "file" && e.mime) {
    check(!b.version || b.version === e.version, "File changed", 409);
    return fileResponse(e, await read(e));
  }
  const proofFor = (draft: Record<string, string>) =>
    digest(JSON.stringify(["reprocess", profileId, e.id, e.version, draft]));
  if (action === "reprocess") {
    check(
      ["Prescription", "Lab"].includes(e.kind) &&
        e.mime &&
        e.status !== "processing" &&
        b.version === e.version,
      "Refresh the document and try again",
      409,
    );
    const saved = (e.extraction as Record<string, string> | null)?.OCR;
    const reuse = b.reuse === true;
    check(
      !reuse || (typeof saved === "string" && saved.trim()),
      "No saved transcription",
      400,
    );
    await consent("document");
    const extraction = await documentDraft(
      e.kind,
      reuse
        ? saved!
        : {
            mimeType: e.mime,
            data: Buffer.from(await read(e)).toString("base64"),
          },
    );
    return { extraction, reviewProof: proofFor(extraction) };
  }
  if (
    action === "extract" &&
    e.mime &&
    ["Lab", "Prescription"].includes(e.kind)
  ) {
    await consent("document");
    const version = randomUUID();
    await db.entry.update({
      where: target,
      data: {
        version,
        ...revision(e, owner),
        status: "processing",
        verifiedAt: null,
        verifiedBy: null,
      },
    });
    try {
      const result = await documentDraft(e.kind, {
        mimeType: e.mime,
        data: Buffer.from(await read(e)).toString("base64"),
      });
      return await db.entry.update({
        where: { id: e.id, version },
        data: { extraction: result, status: "unverified" },
      });
    } catch (err) {
      await db.entry.updateMany({
        where: { id: e.id, version },
        data: { status: "failed" },
      });
      throw err;
    }
  }
  if (action === "edit") {
    if (b.version)
      check(
        b.version === e.version,
        "Record changed. Reopen it before editing.",
        409,
      );
    const revised =
      b.reviewProof === undefined
        ? undefined
        : z.record(z.string(), z.string()).parse(b.extraction);
    if (revised)
      check(
        b.confirm === true &&
          b.version === e.version &&
          proofFor(revised) === b.reviewProof,
        "Reopen the draft and review it again",
        409,
      );
    const confirm =
      b.confirm === true &&
      ["Prescription", "Lab"].includes(e.kind) &&
      (!!revised ||
        (!!e.extraction && ["unverified", "verified"].includes(e.status)));
    check(e.status !== "processing" && (!b.confirm || confirm));
    const structured = await structure(e.kind, profileId, b, e);
    return db.entry.update({
      where: target,
      data: {
        ...revision(e, owner),
        ...replacements(structured.extra, e, b),
        extraction: revised,
        data: {
          ...eventData(e.kind, structured.data, b),
          ...(e.kind === "Memory"
            ? {
                "Check-ins":
                  (e.data as Record<string, string>)["Check-ins"] || "",
              }
            : {}),
        },
        date: z.coerce.date().parse(b.date),
        version: randomUUID(),
        status: confirm ? "verified" : "manual",
        verifiedAt: confirm ? new Date() : null,
        verifiedBy: confirm ? owner : null,
      },
    });
  }
  throw new Problem();
}
