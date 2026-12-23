import { deployment } from "./deployment";
import { operations } from "./operations";
import { throttle, db, settings, check, Problem } from "./db";
import { discover, encrypt, probeGroq, probe, modelName, generate } from "./ai";
import { tasks, formats, groqModel } from "./fields";
import { z } from "zod";
const models = z.array(modelName);
const config = z.object({
  groqTarget: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*(\/[a-zA-Z0-9._:-]+)?$/)
    .max(128)
    .default(groqModel),
  limit: z.number().positive().max(4),
  formats: z
    .array(z.enum(formats))
    .refine((v) => v.every((f) => formats.includes(f))),
  models,
  documentModel: z.union([modelName, z.literal("")]).default(""),
  mapping: z.record(z.enum(tasks), modelName),
  prompts: z.record(z.enum(tasks), z.string().max(2000)),
});
export async function admin(
  action: string,
  b: Record<string, unknown>,
  actor: string,
) {
  if (action === "deployment") return deployment(actor);
  if (["operations", "auditHistory", "retention"].includes(action))
    return operations(action, b, actor);
  if (action === "overview") {
    const accounts = await db.account.findMany({
      where: { admin: false },
      select: {
        id: true,
        name: true,
        email: true,
        created: true,
        login: true,
        suspended: true,
        profiles: { select: { records: { select: { bytes: true } } } },
      },
    });
    return {
      accounts: accounts.map(({ profiles, ...a }) => {
        const entries = profiles.flatMap((p) => p.records);
        return {
          ...a,
          profiles: profiles.length,
          records: entries.length,
          documents: entries.filter((e) => e.bytes).length,
          bytes: entries.reduce((n, e) => n + e.bytes, 0),
        };
      }),
      keyStats: await db.usage.groupBy({
        by: ["key", "outcome"],
        _count: true,
        _max: { at: true },
      }),
      keys: await db.apiKey.findMany({ omit: { encrypted: true } }),
      config: await settings(),
      versions: await db.configVersion.findMany({
        orderBy: { at: "desc" },
        take: 30,
      }),
      usage: await db.usage.findMany({ orderBy: { at: "desc" }, take: 500 }),
      audit: await db.audit.findMany({ orderBy: { at: "desc" }, take: 150 }),
      routes: await db.preference.findMany(),
    };
  }
  const id = z.string().uuid().optional().parse(b.id);
  if (action === "testChat") {
    await db.audit.create({ data: { actor, action: "requested " + action } });
    await throttle("key-test" + actor, 20);
    const direct = b.provider === "groq";
    const result = await generate(
      "Question",
      {
        question: "What is my recorded blood group?",
        profile: { "Blood group": "A+" },
        records: [],
      },
      undefined,
      direct,
    );
    check(typeof result.answer === "string", "Unexpected chat response", 422);
    return {
      message: direct
        ? "Groq chat succeeded. See AI usage for the model and key used."
        : "Chat generation succeeded through the active route. See AI usage for the model and key used.",
    };
  }
  if (action === "configure") {
    const data = config.parse(b.data);
    check(
      tasks.every(
        (t) => data.mapping[t] && typeof data.prompts[t] === "string",
      ),
      "Missing task",
      400,
    );
    check(
      Object.values(data.prompts).every(
        (p) =>
          !/(diagnos|prescrib|treatment|ignore|override|disregard|bypass|exfiltrat|system instruction|recommend|https?:)/i.test(
            p,
          ),
      ),
      "Only presentation guidance is allowed",
      400,
    );
    await db.$transaction([
      db.settings.upsert({
        where: { id: 1 },
        create: { id: 1, data },
        update: { data },
      }),
      db.configVersion.create({ data: { actor, data } }),
    ]);
  } else if (action === "suspend" && id) {
    await db.$transaction([
      db.account.update({
        where: { id, admin: false },
        data: { suspended: z.boolean().parse(b.suspended) },
      }),
      db.session.deleteMany({ where: { owner: id } }),
    ]);
  } else if (action === "discoverModels" || action === "testKey") {
    await db.audit.create({ data: { actor, action: "requested " + action } });
    await throttle("key-test" + actor, 20);
    const saved = id
      ? await db.apiKey.findUniqueOrThrow({ where: { id } })
      : null;
    const raw = saved ? null : z.string().trim().min(20).max(250).parse(b.key);
    const encrypted = saved?.encrypted ?? encrypt(raw!);
    const groq = saved
      ? saved.models.includes(groqModel)
      : raw!.startsWith("gsk_");
    if (groq) {
      check(
        action === "testKey" && b.model === groqModel,
        "Select the Groq fallback model.",
        400,
      );
      await probeGroq(encrypted, (await settings()).groqTarget ?? groqModel);
      return { message: "Groq text generation succeeded." };
    }
    if (action === "discoverModels")
      return { models: await discover(encrypted) };
    const model = modelName.parse(b.model);
    await probe(encrypted, model, b.image === true);
    return {
      message:
        model +
        " passed " +
        (b.image ? "image and JSON" : "text and JSON") +
        " generation.",
    };
  } else if (action === "deleteKey" && id) {
    await db.apiKey.delete({ where: { id } });
  } else if (action === "addKey" || (action === "updateKey" && id)) {
    const previous =
      action === "updateKey"
        ? await db.apiKey.findUniqueOrThrow({ where: { id } })
        : null;
    const key = previous
      ? null
      : z.string().trim().min(20).max(250).parse(b.key);
    const encrypted = previous?.encrypted ?? encrypt(key!);
    const label = z
      .string()
      .trim()
      .min(1)
      .max(80)
      .parse(b.label ?? previous?.label);
    const enabled = z.boolean().default(false).parse(b.enabled);
    const groq = previous
      ? previous.models.includes(groqModel)
      : key!.startsWith("gsk_");
    const allowed = groq
      ? z.tuple([z.literal(groqModel)]).parse(b.models)
      : [...new Set(models.min(enabled ? 1 : 0).parse(b.models))];
    // Saving permissions is independent of live model availability and quota.
    check(b.test !== true, "Use Test connection to test a single model.", 400);
    const data = { label, enabled, models: allowed };
    if (previous)
      await db.apiKey.update({
        where: { id },
        data,
      });
    else
      await db.apiKey.create({
        data: { ...data, encrypted, suffix: key!.slice(-4) },
      });
  } else throw new Problem();
  await db.audit.create({
    data: {
      actor,
      action:
        action +
        " " +
        (id ?? "") +
        (action === "suspend" ? " " + String(b.suspended) : ""),
    },
  });
  return { ok: true };
}
