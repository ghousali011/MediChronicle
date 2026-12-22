import { spawn } from "node:child_process";
import { setTimeout as pause } from "node:timers/promises";
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3169"],
  { stdio: "inherit" },
);
try {
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw Error("Test server stopped");
    if (await fetch("http://127.0.0.1:3169").catch(() => false)) break;
    await pause(200);
  }
  for (const suite of ["admin", "records", "camera", "queue", "doctor"])
    await import("./" + suite + ".mjs");
} catch (error) {
  if (process.env.GITHUB_ACTIONS)
    console.error(
      "::error::" +
        String(error.stack)
          .replaceAll("%", "%25")
          .replaceAll("\n", "%0A")
          .replaceAll("\r", "%0D"),
    );
  throw error;
} finally {
  server.kill();
}
