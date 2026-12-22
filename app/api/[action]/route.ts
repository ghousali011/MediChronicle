import { security } from "../../../lib/security";
import { checkRequest } from "../../../lib/origin";
import { NextRequest } from "next/server";
import { auth, current } from "../../../lib/auth";
import { admin } from "../../../lib/admin";
import { patient, shared } from "../../../lib/history";
import { Problem, check, throttle } from "../../../lib/db";
import { z } from "zod";
export const maxDuration = 120;
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ action: string }> },
) {
  const json = (body: unknown, status = 200) =>
    Response.json(body, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  try {
    const { action } = await params;
    checkRequest(req.headers);
    await throttle(
      req.headers.get("x-vercel-forwarded-for") ?? "local",
      process.env.VERCEL ? 120 : 1000,
    );
    const form = req.headers.get("content-type")?.startsWith("multipart/")
      ? await req.formData()
      : null;
    const b = z
      .record(z.string(), z.unknown())
      .parse(form ? JSON.parse(String(form.get("body"))) : await req.json());
    if (
      [
        "adminCode",
        "register",
        "login",
        "logout",
        "reset",
        "verify",
        "forgot",
      ].includes(action)
    )
      return json(await auth(action, b));
    const user = await current();
    if (
      [
        "shared",
        "heartbeat",
        "sharedFile",
        "sharedAsk",
        "sharedHandover",
        "sharedPrint",
      ].includes(action)
    ) {
      check(!user?.admin);
      const r = await shared(action, b);
      return r instanceof Response ? r : json(r);
    }
    check(user, "Sign in to continue", 401);
    const { id, name, email, admin: isAdmin } = user;
    if (action === "me") return json({ name, email, admin: isAdmin });
    if (
      [
        "security",
        "endSession",
        "permissions",
        "beginFactor",
        "enableFactor",
        "disableFactor",
      ].includes(action)
    )
      return json(await security(action, b, user));
    if (isAdmin) return json(await admin(action, b, id));
    check(
      ![
        "overview",
        "operations",
        "deployment",
        "retention",
        "auditHistory",
        "configure",
        "suspend",
        "discoverModels",
        "testKey",
        "testChat",
        "addKey",
        "deleteKey",
        "updateKey",
      ].includes(action),
    );
    const file = form?.get("file");
    const result = await patient(
      action,
      b,
      id,
      file instanceof File ? file : undefined,
    );
    return result instanceof Response ? result : json(result);
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "P2021")
      return json(
        {
          error:
            "Database update pending. Ask the administrator to apply the latest migrations.",
        },
        503,
      );
    if (err instanceof Problem) return json({ error: err.message }, err.status);
    if (err instanceof z.ZodError) {
      const path = err.issues[0]?.path[0];
      const field =
        typeof path === "string" &&
        [
          "name",
          "email",
          "password",
          "question",
          "date",
          "until",
          "formats",
          "limit",
          "minutes",
          "code",
          "title",
          "localTime",
        ].includes(path)
          ? path
          : "";
      if (field)
        return json(
          { error: "Check the " + field + " field and try again." },
          400,
        );
    }
    if (err instanceof z.ZodError || err instanceof SyntaxError)
      return json({ error: "Check the supplied fields and try again." }, 400);
    return json(
      { error: "Operation failed. Check service configuration and retry." },
      500,
    );
  }
}
