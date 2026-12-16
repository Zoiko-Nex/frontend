"use client";

import type { InvokeResult } from "@/lib/admin/integration";
import { Disclosure } from "../console";

/** How a provider action ended, as the operator should read it. */
export type ResultTone = "done" | "waiting" | "failed";

export function toneOf(r: InvokeResult): ResultTone {
  if (r.outcome === "SUCCESS") return "done";
  if (r.outcome === "PENDING" || r.outcome === "OUTCOME_UNKNOWN") return "waiting";
  return "failed";
}

const BORDER: Record<ResultTone, string> = {
  done: "var(--ok, #16a34a)",
  waiting: "var(--warning, #b45309)",
  failed: "var(--danger, #dc2626)",
};
const PREFIX: Record<ResultTone, string> = { done: "Done: ", waiting: "", failed: "Not done: " };

/**
 * The answer to one provider action: a plain headline, the facts worth reading,
 * and the provider's code and reference folded away for support. Shared by every
 * provider's action panel so results read the same everywhere.
 */
export function ActionResult({ tone, headline, lines, result }: {
  tone: ResultTone;
  headline: string;
  lines: [string, string][];
  result: InvokeResult;
}) {
  return (
    <div role="status" style={{ marginTop: 12, padding: 12, borderRadius: 8, border: `1px solid ${BORDER[tone]}` }}>
      <div className="strong" style={{ marginBottom: lines.length ? 8 : 0 }}>{PREFIX[tone]}{headline}</div>
      {lines.map(([k, v]) => (
        <div key={k} style={{ display: "flex", gap: 8, fontSize: 13 }}><span style={{ minWidth: 140, opacity: 0.7 }}>{k}</span><span>{v}</span></div>
      ))}
      <Disclosure label="Details for support">
        <div style={{ fontSize: 12 }} className="mono">
          {result.provider_code && <div>Carrier code: {result.provider_code} {result.provider_message}</div>}
          <div>Reference: {result.provider_transaction_id ?? "none"}</div>
        </div>
      </Disclosure>
    </div>
  );
}
