import type { Data } from "./ui";
export function ContextInfo({ reply }: { reply: Data }) {
  const info = reply.contextInfo;
  if (!info) return null;
  return (
    <>
      <small>
        {info.scope} · {info.sent} of {info.total} records included
        {info.earlier > 0 && " · " + info.earlier + " older messages recalled"}
        {info.cached && " · Reused recent summary"}
        {!reply.sources?.length && " · No linked record citations"}
      </small>
      {info.flags.map((flag: string) => (
        <small key={flag}>Review possible discrepancy · {flag}</small>
      ))}
    </>
  );
}
