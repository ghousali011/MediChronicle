import { db, settings, check, Problem } from "./db";
import { encrypt, probe, modelName } from "./ai";
import { tasks, formats } from "./fields";
import { z } from "zod";
const models = z.array(modelName).max(20);
const config = z.object({
  limit: z.number().positive().max(4),
  formats: z
    .array(z.enum(formats))
    .refine((v) => v.every((f) => formats.includes(f))),
  models,
  mapping: z.record(z.enum(tasks), modelName),
  prompts: z.record(z.enum(tasks), z.string().max(2000)),
});
export async function admin(
  action: string,
  b: Record<string, unknown>,
  actor: string,
) {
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
  } else if (action === "addKey") {
    const key = z.string().trim().min(20).max(250).parse(b.key);
    await db.apiKey.create({
      data: {
        label: z.string().trim().min(1).max(80).parse(b.label),
        encrypted: encrypt(key),
        suffix: key.slice(-4),
        models: models.parse(b.models),
        enabled: false,
      },
    });
  } else if (action === "deleteKey" && id)
    await db.apiKey.delete({ where: { id } });
  else if (action === "updateKey" && id) {
    const allowed = models.min(1).parse(b.models),
      enabled = z.boolean().parse(b.enabled);
    if (enabled || b.test) {
      const k = await db.apiKey.findUniqueOrThrow({ where: { id } });
      for (const m of allowed) await probe(k.encrypted, m);
    }
    if (!b.test)
      await db.apiKey.update({
        where: { id },
        data: { enabled, models: allowed },
      });
  } else throw new Problem();
  await db.audit.create({ data: { actor, action: action + " " + (id ?? "") } });
  return { ok: true };
}
