import { clinicalModes, handoverPrompt } from "./clinical";
import { emailReady, reminderAction } from "./reminders";
import { proposal, suggestion } from "./memory";
import { relevantMessages } from "./companion";
import { localResponse, terms } from "./companion";
import { appOrigin } from "./origin";
import { verify } from "@node-rs/argon2";
import { z } from "zod";
import { randomUUID, createHash } from "node:crypto";
import { db, check, digest, token, Problem, throttle } from "./db";
import { fields, kinds, scopes } from "./fields";
import { generate } from "./ai";
import { read, remove, upload, validateUpload } from "./storage";
import type { Entry, Profile } from "@prisma/client";
type Body = Record<string, unknown>;
const uuid = z.string().uuid();
const strings = z.array(z.string().max(80)).max(1000);
function validate(kind: string, data: unknown) {
  const obj = z.record(z.string(), z.string().max(12000)).parse(data);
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
function publicEntry(e: Entry, i: number) {
  return {
    source: i + 1,
    kind: e.kind,
    date: e.date,
    data: e.data,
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
) {
  const common = {
    today: new Date(),
    question,
    profile,
    history,
    recall,
    focus,
  };
  type Item = ReturnType<typeof publicEntry> & {
    repeats?: { source: number; date: Date }[];
  };
  const context: Item[] = [];
  const unique = new Map<string, Item>();
  for (const [index, record] of records.entries()) {
    const entry = publicEntry(record, index);
    entry.data = Object.fromEntries(
      Object.entries(entry.data as Record<string, string>).filter(
        ([, value]) => value,
      ),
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
      await generate(task, input, undefined, false, doctor),
    );
    const ids = new Set(allowed);
    const sources = result.sources.filter((n) => ids.has(n));
    if (!doctor) return { ...result, sources };
    const answer = result.answer.replace(/\[(\d+)\]/g, (match, raw) => {
      const n = Number(raw);
      if (!ids.has(n)) return "[unverified citation]";
      if (!sources.includes(n)) sources.push(n);
      return match;
    });
    return { answer, sources };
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
  const has = (v: string) => s.scope.includes(v);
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
  const records = await db.entry.findMany({
    where: {
      profileId: s.profileId,
      version: { in: s.versions },
      kind: { in: kinds },
    },
    orderBy: [{ date: "desc" }, { id: "asc" }],
  });
  const snapshot = digest(
    JSON.stringify([hash, data, records.map((e) => e.version)]),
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
  if (action !== "heartbeat")
    await db.access.create({ data: { shareId: s.id, action } });
  if (action === "heartbeat" || action === "sharedPrint") return { ok: true };
  if (action === "shared")
    return {
      data,
      snapshot,
      expires: s.expires,
      scope: s.scope,
      records: records.map((e, i) => ({
        ...publicEntry(e, i),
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
  } else if (action === "sharedFile") {
    const e = records.find((r) => digest(hash + r.version) === b.ref);
    check(has("Originals") && e?.mime);
    result = fileResponse(e, await read(e));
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
  check(
    await db.share.findFirst({
      where: { ...where, expires: { gt: new Date() } },
    }),
  );
  // An in-flight response must not resurrect an edited or withdrawn source.
  if (
    (await db.entry.count({
      where: {
        profileId: s.profileId,
        version: { in: s.versions },
        kind: { in: kinds },
      },
    })) !== records.length
  )
    throw new Problem("Shared information changed. Reopen the link.", 410);
  return result;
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
        include: { records: true },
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
      await throttle("ai" + owner, 8);
      const extraction = await generate(
        kind,
        {},
        { mimeType: mime, data: bytes.toString("base64") },
      );
      return { extraction, proof: seal(extraction) };
    }
    const extraction = z.record(z.string(), z.string()).parse(b.extraction);
    check(
      b.proof === seal(extraction),
      "This preview no longer matches the file. Please extract it again.",
      409,
    );
    const data = validate(kind, b.data);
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
          bytes: file.size,
          date,
          data,
          extraction,
          status: "verified",
          verifiedAt: new Date(),
          verifiedBy: owner,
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
    await db.share.updateMany({
      where: { profileId },
      data: { revoked: true },
    });
    return db.profile.update({ where, data: { data } });
  }
  const records = await db.entry.findMany({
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
  if (action === "list")
    return {
      records: records.filter((e) => e.kind !== "Reminder"),
      reminders: records.filter((e) => e.kind === "Reminder"),
      emailReady: emailReady(),
      shares: await db.share.findMany({
        where: { profileId },
        omit: { hash: true },
        orderBy: { created: "desc" },
        include: { accesses: { orderBy: { at: "desc" } } },
      }),
    };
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
    data["Check-ins"] = z
      .string()
      .max(12000)
      .parse([previous["Check-ins"], line].filter(Boolean).join("\n"));
    return db.entry.update({
      where: { id: item.id, profileId, version: item.version },
      data: { data, version: randomUUID() },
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
    await db.share.updateMany({ where: filter, data: { revoked: true } });
    for (const e of await db.entry.findMany({
      where: { ...filter, mime: { not: null } },
    }))
      await remove(e);
    if (all) await db.account.delete({ where: { id: owner } });
    else await db.profile.delete({ where });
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
        const data = validate("Taken", item);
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
    const data = dismiss ? null : validate("Memory", b.data);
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
          data: { data, extraction, date, version: randomUUID() },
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
    await throttle("ai" + owner, 8);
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
    const result = await ask(
      { ...b, history },
      health,
      clinical,
      false,
      recall,
    );
    const { memory, ...reply } = result as typeof result & { memory?: unknown };
    const draft = !b.summary ? suggestion(reply.question, memory) : undefined;
    return db.entry.create({
      data: {
        profileId,
        kind: "Chat",
        date: new Date(),
        data: {
          ...reply,
          ...(draft ? { draft } : {}),
          thread: b.thread ? threadId() : randomUUID(),
          links: result.sources.map((i) => clinical[i - 1].id),
        },
      },
    });
  }
  if (action === "share") {
    const scope = strings.parse(b.scope),
      ids = strings.parse(b.ids),
      minutes = z.number().int().min(1).max(10080).default(60).parse(b.minutes);
    check(
      b.includeMemories === true ||
        !clinical.some((e) => e.kind === "Memory" && ids.includes(e.id)),
      "Choose memories explicitly",
      400,
    );
    const versions = clinical
      .filter((e) => ids.includes(e.id))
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
  if (action === "revoke") {
    await db.share.update({
      where: { id: uuid.parse(b.id), profileId },
      data: { revoked: true },
    });
    return { ok: true };
  }
  if (action === "create") {
    const kind = z.enum(kinds).parse(b.kind),
      date = z.coerce.date().parse(b.date),
      id = randomUUID();
    const data =
      file &&
      Object.values(z.record(z.string(), z.string()).parse(b.data)).every(
        (v) => !v.trim(),
      )
        ? { Notes: "Uploaded " + kind }
        : validate(kind, b.data);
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
          bytes: file?.size ?? 0,
          status:
            mime && ["Lab", "Prescription"].includes(kind)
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
  if (action === "delete") {
    if (e.mime) await remove(e);
    await db.entry.delete({ where: target });
    return { ok: true };
  }
  check(kinds.includes(e.kind));
  if (action === "file" && e.mime) return fileResponse(e, await read(e));
  if (
    action === "extract" &&
    e.mime &&
    ["Lab", "Prescription"].includes(e.kind)
  ) {
    await throttle("ai" + owner, 8);
    const version = randomUUID();
    await db.entry.update({
      where: target,
      data: {
        version,
        status: "processing",
        verifiedAt: null,
        verifiedBy: null,
      },
    });
    try {
      const result = await generate(
        e.kind,
        {},
        {
          mimeType: e.mime,
          data: Buffer.from(await read(e)).toString("base64"),
        },
      );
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
    const confirm =
      b.confirm === true &&
      ["Prescription", "Lab"].includes(e.kind) &&
      !!e.extraction &&
      ["unverified", "verified"].includes(e.status);
    check(e.status !== "processing" && (!b.confirm || confirm));
    return db.entry.update({
      where: target,
      data: {
        data: {
          ...validate(e.kind, b.data),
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
