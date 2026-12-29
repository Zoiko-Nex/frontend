"use client";

/**
 * Unpaid bills on their schedule. The service warns the customer and says what
 * is due; a person suspends, restores or cancels the line at the carrier. Each
 * of those is started here first, so the bill and any dispute are checked again
 * right before the person acts, and finished with the carrier's reference.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listOf, shortId } from "@/lib/admin/envelope";
import { formatMoney, parseDecimal } from "@/lib/admin/money";
import type { MissedPayment, MissedPaymentSettings, MissedPaymentStep } from "@/lib/admin/revenue";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { useBillingSettings } from "./BillRuns";
import { nullIfMissing, report, usePeople, useRevenue, type RevenueClient } from "./context";
import { Notice, ReasonDialog, Tabs, TimeZoneField, card, day, lightBtn, newKey, primaryBtn } from "./shared";

const HOLDS: Record<string, string> = {
  DISPUTE: "The customer disputes this bill. Nothing is suspended or cancelled until that is settled.",
  UNDER_REVIEW: "The account is under review. Nothing is suspended or cancelled until that ends.",
  CHECK_FAILED: "Whether a dispute or review is open could not be checked. It is checked again when you start a step.",
};

/** Why the warning or a notice has not gone by email. Other reasons show as they are. */
const MAIL_REASONS: Record<string, string> = {
  NO_VERIFIED_EMAIL: "the customer has no confirmed email address",
  NO_APPROVED_WORDING: "the brand has no approved wording",
  SENDER_NOT_READY: "the brand's sender is not set up",
  MAIL_SERVER_NOT_SET: "no mail server is set up",
  MAIL_SERVER_UNREACHABLE: "the mail server did not answer",
  CONTACT_DETAILS_UNAVAILABLE: "the customer's contact details could not be read",
  CUSTOMER_ERASED: "the customer's details were erased",
  UNDER_REVIEW: "the account is under review",
};
const why = (reason: string | undefined) => (reason ? (MAIL_REASONS[reason] ?? reason.toLowerCase().replace(/_/g, " ")) : "no reason was given");

const NO_FEE: Record<string, string> = {
  OFF: "no late fee is switched on",
  PROMISED_FREE: "the customer was promised none",
  NO_LEGAL_REVIEW: "no legal review for the customer's state",
  LEGAL_REVIEW_EXPIRED: "the legal review for the customer's state has expired",
  PLANS_HAVE_DIFFERENT_RULES: "the plans on the bill have different rules",
  NOT_LATE_YET: "not late enough yet",
  NOTHING_TO_CHARGE: "nothing to charge",
};

const STEPS: Record<MissedPaymentStep["kind"], { name: string; act: string }> = {
  RETRY: { name: "Try the payment again", act: "" },
  SUSPEND: { name: "Suspend the line", act: "Suspend" },
  RESTORE: { name: "Restore the line", act: "Restore" },
  CANCEL: { name: "Cancel the line", act: "Cancel" },
};

/** Today where the brand is, YYYY-MM-DD: its schedule counts in that zone. */
const todayIn = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const plusDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);

const warnDue = (m: MissedPayment, now: string) =>
  !!now && m.status === "OPEN" && !m.paid_at && !m.warning.warned_on && now >= plusDays(m.day_zero, m.warn_day);

/** The email is still on its way: nobody needs to act yet. */
const onItsWay = (status: string) => ["", "QUEUED", "SENDING", "RETRY"].includes(status);

const openSteps = (m: MissedPayment) => m.steps.filter((s) => s.kind !== "RETRY" && (s.status === "TO_DO" || s.status === "STARTED"));

/** A check that failed may work now, and starting a step makes it again. */
const blocked = (m: MissedPayment, s: MissedPaymentStep) => s.kind !== "RESTORE" && !!m.hold && m.hold !== "CHECK_FAILED";

const needsSomeone = (m: MissedPayment, now: string) =>
  openSteps(m).some((s) => s.status === "STARTED" || !blocked(m, s)) || (warnDue(m, now) && !m.hold && !onItsWay(m.warning.status));

const PAGE_SIZE = 200;

/** Every bill of a status: a work list cut short would hide work. */
async function all(client: RevenueClient, brand: string, status: string): Promise<MissedPayment[]> {
  const out: MissedPayment[] = [];
  for (;;) {
    const page = listOf<MissedPayment>(await client.get("dunning", `/v1/missed-payments?brand_id=${brand}&status=${status}&limit=${PAGE_SIZE}&offset=${out.length}`), "missed_payments");
    out.push(...page);
    if (page.length < PAGE_SIZE) return out;
  }
}

type View = "todo" | "running" | "finished";

export default function MissedPaymentList({ brand }: { brand: string }) {
  const { client, tenant } = useRevenue();
  const [view, setView] = useState<View>("todo");
  const settings = useQuery({
    queryKey: ["revenue", tenant, "missed-settings", brand],
    queryFn: () => client.get<MissedPaymentSettings>("dunning", `/v1/missed-payment-settings?brand_id=${brand}`).catch(nullIfMissing),
  });
  const finished = view === "finished";
  const q = useQuery({
    queryKey: ["revenue", tenant, "missed", brand, finished],
    queryFn: async () => (await Promise.all((finished ? ["CLOSED", "CANCELLED"] : ["OPEN", "SUSPENDED"]).map((s) => all(client, brand, s)))).flat(),
  });
  // Empty while the schedule is off: then no warning is due.
  const now = settings.data?.enabled ? todayIn(settings.data.timezone) : "";
  const rows = q.data ?? [];
  const shown = finished
    ? [...rows].sort((a, b) => (b.closed_at ?? "").localeCompare(a.closed_at ?? ""))
    : [...rows].filter((m) => view === "running" || needsSomeone(m, now)).sort((a, b) => a.day_zero.localeCompare(b.day_zero));

  return (
    <div className="self-stretch flex flex-col gap-4 text-xs text-slate-700">
      {settings.isLoading && <p className="text-slate-500">Loading…</p>}
      {settings.isError && <Notice>The schedule of this brand could not be read.</Notice>}
      {settings.isSuccess && <ScheduleCard key={settings.dataUpdatedAt} brand={brand} saved={settings.data} />}
      <div className="flex flex-wrap items-center gap-2">
        <Tabs<View> value={view} onChange={setView} tabs={[["todo", "To do"], ["running", "All unpaid"], ["finished", "Finished"]]} />
        <button className={`${lightBtn} ml-auto`} onClick={() => void q.refetch()}>Refresh</button>
      </div>
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <Notice>The unpaid bills could not be read.</Notice>}
      {q.isSuccess && shown.length === 0 && (
        <p className="text-slate-500">{view === "todo" ? "Nothing needs you now." : finished ? "None yet." : "No unpaid bill is being followed."}</p>
      )}
      {shown.map((m) => <BillCard key={m.missed_payment_id} m={m} now={now} />)}
    </div>
  );
}

function BillCard({ m, now }: { m: MissedPayment; now: string }) {
  const { client, tenant } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const [reference, setReference] = useState("");
  const [dialog, setDialog] = useState<{ kind: "warn" | "release"; id: string; key: string } | null>(null);
  const again = () => void qc.invalidateQueries({ queryKey: ["revenue", tenant, "missed"] });

  const send = useMutation({
    mutationFn: (v: { path: string; body?: unknown; key: string; text: string }) => client.post("dunning", v.path, v.body ?? {}, { idempotencyKey: v.key }),
    onSuccess: (_, v) => { toast.success(v.text); setDialog(null); setReference(""); again(); },
    // A refusal often means the bill moved on: show how it stands now.
    onError: (e) => { report("It could not be recorded.")(e); again(); },
  });
  const step = (s: MissedPaymentStep, to: "start" | "finish", text: string, body?: unknown) =>
    send.mutate({ path: `/v1/missed-payment-steps/${s.step_id}/${to}`, body, key: newKey(), text });

  const money = (n: number) => formatMoney(n, m.currency_code);
  const running = (m.plans ?? []).filter((p) => p.status !== "CANCELLED");
  const lines = running.map((p) => p.line_reference).join(", ");
  const next = m.paid_at ? "" : m.suspend_on ? `May be suspended from ${day(m.suspend_on)}.` : m.cancel_on ? `May be cancelled from ${day(m.cancel_on)}.` : "";
  const due = warnDue(m, now);

  return (
    <article className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-slate-800 text-sm font-bold">{m.invoice_number}</h3>
        <StatusPill status={m.status} />
        <span className="ml-auto text-slate-900 font-bold">{m.paid_at ? "Nothing owed" : m.status === "CLOSED" ? "" : `${money(m.outstanding_minor_units)} owed`}</span>
      </div>
      <p className="leading-5">
        {(m.plans ?? []).map((p) => `${p.line_reference} (${p.plan_name})`).join(", ") || "No line on this bill"}. Account {shortId(m.account_id)}. Late since {day(m.day_zero)}.
        {m.suspended_on && ` Suspended on ${day(m.suspended_on)}.`} {next}
      </p>
      {m.hold && !m.closed_at && <Notice>{HOLDS[m.hold] ?? m.hold}</Notice>}
      <p className="leading-5">
        <b>Warning:</b>{" "}
        {m.warning.warned_on
          ? <>given on {day(m.warning.warned_on)}{m.warning.warned_by ? ` by ${who(m.warning.warned_by)}: ${m.warning.warned_how}` : " by email"}.</>
          : !due ? "none needed now." : onItsWay(m.warning.status) ? "the email is on its way." : `not sent, because ${why(m.warning.reason)}. The line cannot be suspended until the customer is warned.`}
        {(m.late_fee.fee_charge_id || m.late_fee.reason) && (
          <><br /><b>Late fee:</b> {m.late_fee.fee_charge_id ? `${money(m.late_fee.amount_minor_units ?? 0)}, on the next monthly bill.` : `none, ${NO_FEE[m.late_fee.reason!] ?? m.late_fee.reason}.`}</>
        )}
      </p>
      {due && !m.hold && !onItsWay(m.warning.status) && (
        <button className={`${lightBtn} w-fit`} onClick={() => setDialog({ kind: "warn", id: m.missed_payment_id, key: newKey() })}>I warned the customer another way</button>
      )}
      {openSteps(m).map((s) => (
        <div key={s.step_id} className="border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-slate-800">{STEPS[s.kind].name}</b>
            <span className="text-slate-500">due {day(s.due_on)}</span>
          </div>
          {s.note && <p className="text-slate-500">Last time: {s.note}</p>}
          {s.status === "TO_DO" ? (
            <>
              <p>Start here before you act at the carrier. The bill is checked again first.</p>
              <button className={`${primaryBtn} w-fit`} disabled={send.isPending || blocked(m, s)} onClick={() => step(s, "start", "Checked. You can act at the carrier now.")}>Start</button>
            </>
          ) : (
            <>
              <Notice tone="green">Checked by {who(s.started_by)}. {STEPS[s.kind].act} {lines || "the line"} at the carrier now, then type its reference here.</Notice>
              <Field label="Carrier's reference" hint="Its transaction or ticket number.">
                <input aria-label="Carrier's reference" value={reference} onChange={(e) => setReference(e.target.value)} className={`${inputClass} max-w-xs`} />
              </Field>
              <div className="flex gap-2">
                <button className={primaryBtn} disabled={!reference.trim() || send.isPending} onClick={() => step(s, "finish", "Recorded", { carrier_reference: reference.trim() })}>Done at the carrier</button>
                <button className={lightBtn} disabled={send.isPending} onClick={() => setDialog({ kind: "release", id: s.step_id, key: newKey() })}>It was not done</button>
              </div>
            </>
          )}
        </div>
      ))}
      <History steps={m.steps.filter((s) => !openSteps(m).includes(s))} />
      {dialog?.kind === "warn" && (
        <ReasonDialog title="The customer was warned" subtitle="Say how. The time until the line may be suspended counts from today." label="How" confirmLabel="Save" pending={send.isPending} onClose={() => setDialog(null)}
          onConfirm={(how) => send.mutate({ path: `/v1/missed-payments/${dialog.id}/warning`, body: { how }, key: dialog.key, text: "Recorded" })} />
      )}
      {dialog?.kind === "release" && (
        <ReasonDialog title="It was not done at the carrier" subtitle="Only if nothing changed at the carrier. The step goes back to the list." confirmLabel="Save" pending={send.isPending} onClose={() => setDialog(null)}
          onConfirm={(reason) => send.mutate({ path: `/v1/missed-payment-steps/${dialog.id}/release`, body: { reason }, key: dialog.key, text: "Back on the list" })} />
      )}
    </article>
  );
}

function History({ steps }: { steps: MissedPaymentStep[] }) {
  const who = usePeople();
  if (steps.length === 0) return null;
  const outcome = (s: MissedPaymentStep) => {
    if (s.status === "NOT_MADE") return "not tried: ZoikoNex cannot charge a card yet";
    if (s.status === "DROPPED") return `not needed${s.note ? `: ${s.note}` : ""}`;
    return `done on ${day(s.done_at)} by ${who(s.done_by)}, reference ${s.carrier_reference}`;
  };
  const told = (s: MissedPaymentStep) =>
    !s.notice ? "" : s.notice.status === "ACCEPTED" ? " Customer told by email." : onItsWay(s.notice.status) ? " Email to the customer is on its way." : ` Customer not told, because ${why(s.notice.reason)}.`;
  return (
    <details>
      <summary className="cursor-pointer text-slate-500">What has happened ({steps.length})</summary>
      <ul className="list-disc pl-5 leading-6 mt-1">
        {steps.map((s) => <li key={s.step_id}>{day(s.due_on)}: {STEPS[s.kind].name.toLowerCase()}, {outcome(s)}.{told(s)}</li>)}
      </ul>
    </details>
  );
}

function ScheduleCard({ brand, saved }: { brand: string; saved: MissedPaymentSettings | null }) {
  const { client, tenant } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const billing = useBillingSettings(brand);
  const [editing, setEditing] = useState(false);
  const [chosenZone, setZone] = useState(saved?.timezone ?? "");
  const [enabled, setEnabled] = useState(saved?.enabled ?? false);
  // The service's own default schedule.
  const [warn, setWarn] = useState(String(saved?.warn_day ?? 1));
  const [retry, setRetry] = useState((saved?.retry_days ?? [1, 3, 5]).join(", "));
  const [suspend, setSuspend] = useState(String(saved?.suspend_day ?? 7));
  const [cancel, setCancel] = useState(String(saved?.cancel_day ?? 30));
  const [saving, setSaving] = useState("");
  const zone = chosenZone || billing.data?.timezone || "";

  const retries = retry.split(",").map((d) => d.trim()).filter(Boolean).map((d) => parseDecimal(d, 0) ?? 0);
  const [w, s, c] = [warn, suspend, cancel].map((d) => parseDecimal(d, 0));
  const problem =
    w === null || s === null || c === null ? "Type whole numbers of days."
      : retries.some((d, i) => d <= (retries[i - 1] ?? 0)) ? "The payment days must be whole numbers in rising order, such as 1, 3, 5."
        : s <= (retries.at(-1) ?? 0) ? "The line can be suspended only after the last payment day."
          : w >= s ? "The warning must come before the suspension."
            : c <= s ? "The line can be cancelled only after it was suspended." : "";

  const save = useMutation({
    mutationFn: (reason: string) =>
      client.post("dunning", "/v1/missed-payment-settings", { brand_id: brand, timezone: zone, enabled, warn_day: w, retry_days: retries, suspend_day: s, cancel_day: c, reason }, { idempotencyKey: saving }),
    onSuccess: () => { toast.success("Saved"); setSaving(""); void qc.invalidateQueries({ queryKey: ["revenue", tenant, "missed-settings", brand] }); },
    onError: report("The schedule could not be saved."),
  });

  if (!editing) {
    return (
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-slate-800 text-sm font-bold">Schedule</h3>
          <StatusPill status={saved?.enabled ? "ACTIVE" : "OFF"} />
          <button className={`${lightBtn} ml-auto`} onClick={() => setEditing(true)}>{saved ? "Change" : "Set up"}</button>
        </div>
        {saved ? (
          <p className="leading-5">
            After a bill becomes late: warn on day {saved.warn_day}, {saved.retry_days.length > 0 && <>try the payment again on {saved.retry_days.length === 1 ? "day" : "days"} {saved.retry_days.join(", ")}, </>}suspend on day {saved.suspend_day}, cancel on day {saved.cancel_day} ({saved.timezone} time).
            <br /><span className="text-slate-500">Set by {who(saved.approved_by)}: {saved.reason}</span>
          </p>
        ) : <p>Not set up. Unpaid bills of this brand are not followed.</p>}
        {saved?.enabled && !saved.ready && <Notice>It is switched on, but this server is not set up to run it. Nothing is being followed until ZoikoNex support completes the setup.</Notice>}
      </section>
    );
  }
  const days = (label: string, value: string, set: (v: string) => void, hint?: string) => (
    <Field label={label} hint={hint}><input aria-label={label} value={value} onChange={(e) => set(e.target.value)} className={inputClass} /></Field>
  );
  return (
    <section className={card}>
      <h3 className="text-slate-800 text-sm font-bold">Schedule</h3>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Follow unpaid bills of this brand</label>
      <TimeZoneField value={zone} onChange={setZone} hint="Days are counted here." />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {days("Warn the customer on day", warn, setWarn, "No line is suspended before this warning.")}
        {days("Try the payment again on days", retry, setRetry, "Not tried until cards can be charged.")}
        {days("Suspend the line on day", suspend, setSuspend)}
        {days("Cancel the line on day", cancel, setCancel)}
      </div>
      <p className="text-slate-500">Day 0 is the day the bill became late. New days apply to bills missed from now on.</p>
      {problem && <p role="alert" className="text-rose-600">{problem}</p>}
      <div className="flex gap-2">
        <button className={primaryBtn} disabled={!!problem || !zone} onClick={() => setSaving(newKey())}>Save</button>
        <button className={lightBtn} onClick={() => setEditing(false)}>Cancel</button>
      </div>
      {saving && (
        <ReasonDialog title="Save the schedule" subtitle={enabled ? (saved?.enabled ? undefined : "Bills already unpaid count from today, so none is suspended at once.") : "No new warning, suspension or cancellation while it is off. A customer who pays is still restored."} confirmLabel="Save" pending={save.isPending} onClose={() => setSaving("")} onConfirm={(r) => save.mutate(r)} />
      )}
    </section>
  );
}
