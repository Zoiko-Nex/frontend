"use client";

/**
 * Bill write-offs (founder pack item 60): find a bill, write off all or part of
 * what is owed, review, confirm with the authenticator app; and the history, with
 * approving, rejecting and undoing. Who may do it is the tenant's own choice.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listOf } from "@/lib/admin/envelope";
import { today } from "@/lib/admin/dates";
import { decimalText, formatMoney, minorUnitExponent, parseMoney } from "@/lib/admin/money";
import type { WriteOff, WriteOffSettings } from "@/lib/admin/revenue";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { report, usePeople, useRevenue } from "./context";
import { BillFinder, BillSummary, Cell, DataTable, Notice, PAGE, ReasonDialog, card, day, lightBtn, newKey, primaryBtn, useBalance, type Bill } from "./shared";
import { downloadCsv } from "@/lib/csv";

const REASONS = ["Bad debt", "Uncollectible", "Administrative correction", "Other"];

const outcome = (w: WriteOff) =>
  w.status === "PENDING" ? "Sent. Someone else must approve it before the bill changes." : "Done. The bill has been updated.";

export default function WriteOffs() {
  const { client, tenant, superAdmin } = useRevenue();
  const settings = useQuery({
    queryKey: ["revenue", tenant, "write-off-settings"],
    queryFn: () => client.get<WriteOffSettings>("billing", "/v1/write-off-settings"),
  });
  const s = settings.data;
  const expired = !!s?.super_admin_until && Date.parse(s.super_admin_until) <= settings.dataUpdatedAt;

  let closed = "";
  if (s && !s.approval_mode) {
    closed = superAdmin
      ? "This company has not chosen who may write off its bills, so nobody can yet. Its own admin chooses in Refund & Fee Policies."
      : "Nobody can write off a bill yet. An admin first chooses who may, in Refund & Fee Policies.";
  } else if (s && superAdmin && (!s.super_admin_allowed || expired)) {
    closed = "This company does not let ZoikoNex write off its bills. Its own admin can allow it in Refund & Fee Policies.";
  }

  return (
    <div className="self-stretch flex flex-col gap-5">
      {closed && <Notice>{closed}</Notice>}
      {s && !closed && <NewWriteOff mode={superAdmin ? "SUPER_ADMIN" : s.approval_mode} />}
      {settings.isError && <Notice>Who may write off a bill could not be read, so a new one cannot be started.</Notice>}
      <History canDecide={!closed} />
    </div>
  );
}

function NewWriteOff({ mode }: { mode: string }) {
  const { client, tenant, withStepUp } = useRevenue();
  const qc = useQueryClient();
  const [bill, setBill] = useState<Bill | null>(null);
  const balance = useBalance(bill);
  const [part, setPart] = useState(false);
  const [amountText, setAmountText] = useState("");
  const [why, setWhy] = useState(REASONS[0]);
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today());
  /** Set when the details are ready to review; the key belongs to exactly them. */
  const [reviewKey, setReviewKey] = useState("");
  const [result, setResult] = useState<WriteOff | null>(null);

  const owed = balance.data?.owed_minor_units ?? 0;
  const currency = bill?.currency_code ?? "";
  const typed = parseMoney(amountText, currency);
  const amount = part ? typed : owed;
  const problem =
    part && amountText && (typed === null || typed <= 0) ? "Type an amount such as 12.50."
    : part && typed !== null && typed > owed ? `Only ${formatMoney(owed, currency)} is still owed.`
    : "";
  const ready = !!balance.data && owed > 0 && !!amount && amount > 0 && amount <= owed && !!note.trim() && !!date && date <= today();

  const send = useMutation({
    mutationFn: () =>
      withStepUp((stepUpToken) =>
        client.post<WriteOff>(
          "billing",
          `/v1/invoices/${bill!.id}/write-offs`,
          // The reviewed amount is always sent, even for all of it: what is owed
          // may have changed since, and then this must fail, not follow.
          { amount_minor_units: amount, accounting_date: date, reason: `${why}: ${note.trim()}` },
          { idempotencyKey: reviewKey, stepUpToken },
        ),
      ),
    onSuccess: (w) => {
      setResult(w);
      setReviewKey("");
      setBill(null);
      setPart(false);
      setAmountText("");
      setNote("");
      void qc.invalidateQueries({ queryKey: ["revenue", tenant] });
    },
    onError: (e) => {
      report("The write-off could not be made.")(e);
      void qc.invalidateQueries({ queryKey: ["revenue", tenant, "balance"] });
    },
  });

  if (result) {
    return (
      <section className={card} aria-live="polite">
        <Notice tone="green">
          <b>{formatMoney(result.amount_minor_units, result.currency_code)} of bill {result.invoice_number}.</b> {outcome(result)}
          <br />Reference: <span className="font-mono break-all">{result.write_off_id}</span>
        </Notice>
        <button className={`${lightBtn} w-fit`} onClick={() => setResult(null)}>Write off another bill</button>
      </section>
    );
  }

  if (reviewKey && bill && balance.data && amount) {
    const rows: [string, string][] = [
      ["Bill", bill.invoice_number],
      ["Written off now", formatMoney(amount, currency)],
      ["Written off before", formatMoney(balance.data.written_off_minor_units, currency)],
      ["Still owed afterwards", formatMoney(owed - amount, currency)],
      ["Date in the books", day(date)],
      ["Reason", `${why}: ${note.trim()}`],
      ["Approval", mode === "DUAL_CONTROL" ? "Someone else must approve it" : "None needed: it counts at once"],
      ["Missed-payment reminders", owed === amount ? "Stop for this bill" : "Go on for the rest"],
      ["Ledger entry", "Not posted yet: Finance still has to name the accounts"],
    ];
    return (
      <section className={card}>
        <h3 className="text-slate-800 text-sm font-bold">Check before you {mode === "DUAL_CONTROL" ? "send" : "write off"}</h3>
        <dl className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-x-4 gap-y-2">
          {rows.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-slate-500">{k}</dt>
              <dd className="text-slate-800 font-semibold break-words">{v}</dd>
            </React.Fragment>
          ))}
        </dl>
        <Notice>A write-off is an entry in the books. It is not a refund, and it does not by itself release the customer from the debt. It cannot be edited, only undone with a new entry.</Notice>
        <div className="flex gap-2">
          <button className={lightBtn} disabled={send.isPending} onClick={() => setReviewKey("")}>Back</button>
          <button className={primaryBtn} disabled={send.isPending} onClick={() => send.mutate()}>
            {send.isPending ? "Working…" : mode === "DUAL_CONTROL" ? "Send for approval" : "Write off"}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className={card}>
      <h3 className="text-slate-800 text-sm font-bold">Write off a bill</h3>
      {!bill ? (
        <BillFinder onFound={setBill} />
      ) : (
        <>
          <BillSummary bill={bill} balance={balance} onClear={() => setBill(null)} />
          {balance.data && owed <= 0 && <Notice tone="slate">Nothing is owed on this bill, so there is nothing to write off.</Notice>}
          {owed > 0 && (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="font-semibold mb-1">How much</legend>
                <label className="flex items-center gap-2"><input type="radio" name="how-much" checked={!part} onChange={() => setPart(false)} /> All that is owed, {formatMoney(owed, currency)}</label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="how-much" checked={part} onChange={() => { setPart(true); setAmountText((t) => t || decimalText(owed, minorUnitExponent(currency))); }} /> Part of it
                </label>
                {part && (
                  <div className="flex items-center gap-2">
                    <input aria-label="Amount to write off" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} className={`${inputClass} max-w-[140px]`} />
                    <span>{currency}</span>
                  </div>
                )}
                {problem && <p role="alert" className="text-rose-600">{problem}</p>}
              </fieldset>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Reason">
                  <select aria-label="Reason" value={why} onChange={(e) => setWhy(e.target.value)} className={inputClass}>
                    {REASONS.map((r) => <option key={r}>{r}</option>)}
                  </select>
                </Field>
                <Field label="Date in the books" hint="Must be in a month that is not closed.">
                  <input aria-label="Date in the books" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
                </Field>
              </div>
              <Field label="What happened" hint="Say what was tried and where the proof is. It is kept for good.">
                <textarea aria-label="What happened" rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
              </Field>
              <button className={`${primaryBtn} w-fit`} disabled={!ready} onClick={() => setReviewKey(newKey())}>Review</button>
            </>
          )}
        </>
      )}
    </section>
  );
}

type Decision = { kind: "approve" | "reject" | "undo"; of: WriteOff; key: string };

function History({ canDecide }: { canDecide: boolean }) {
  const { client, tenant, userId, superAdmin, withStepUp } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const [filter, setFilter] = useState({ status: "", from: "", to: "" });
  const [page, setPage] = useState(0);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [date, setDate] = useState(today());

  const narrow = (f: Partial<typeof filter>) => { setFilter({ ...filter, ...f }); setPage(0); };
  const q = useQuery({
    queryKey: ["revenue", tenant, "write-offs", filter, page],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: String(PAGE), offset: String(page * PAGE) });
      Object.entries(filter).forEach(([k, v]) => v && params.set(k, v));
      return listOf<WriteOff>(await client.get("billing", `/v1/write-offs?${params}`), "data");
    },
  });
  const rows = q.data ?? [];
  const undone = new Set(rows.filter((w) => w.status !== "REJECTED").map((w) => w.corrects_write_off_id).filter(Boolean));

  const decide = useMutation({
    mutationFn: ({ d, text }: { d: Decision; text: string }) => {
      const path = `/v1/write-offs/${d.of.write_off_id}`;
      if (d.kind === "reject") return client.post<WriteOff>("billing", `${path}/reject`, { note: text }, { idempotencyKey: d.key });
      return withStepUp((stepUpToken) =>
        d.kind === "approve"
          ? client.post<WriteOff>("billing", `${path}/approve`, { note: text }, { idempotencyKey: d.key, stepUpToken })
          : client.post<WriteOff>("billing", `${path}/correct`, { reason: text, accounting_date: date }, { idempotencyKey: d.key, stepUpToken }),
      );
    },
    onSuccess: (w, { d }) => {
      toast.success(d.kind === "reject" ? "Rejected. The bill is unchanged." : outcome(w));
      setDecision(null);
      void qc.invalidateQueries({ queryKey: ["revenue", tenant] });
    },
    onError: report("That could not be saved."),
  });

  const open = (kind: Decision["kind"], of: WriteOff) => { setDate(today()); setDecision({ kind, of, key: newKey() }); };
  const exportRows = () =>
    downloadCsv(
      "write-offs.csv",
      ["Asked on", "Bill", "Amount", "Currency", "Date in the books", "Reason", "Status", "Asked by", "Decided by", "Reference", "Undoes"],
      rows.map((w) => [
        w.created_at, w.invoice_number, decimalText(w.amount_minor_units, minorUnitExponent(w.currency_code)), w.currency_code, w.accounting_date,
        w.reason, w.status, w.requested_by, w.decided_by ?? "", w.write_off_id, w.corrects_write_off_id ?? "",
      ]),
    );

  return (
    <section className="self-stretch flex flex-col gap-3 text-xs text-slate-700">
      <div className="flex flex-wrap items-end gap-3">
        <h3 className="text-slate-800 text-sm font-bold mr-auto">History</h3>
        <label className="flex flex-col gap-1">Status
          <select value={filter.status} onChange={(e) => narrow({ status: e.target.value })} className={inputClass}>
            <option value="">All</option>
            <option value="PENDING">Waiting</option>
            <option value="POSTED">Written off</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">From<input type="date" value={filter.from} onChange={(e) => narrow({ from: e.target.value })} className={inputClass} /></label>
        <label className="flex flex-col gap-1">To<input type="date" value={filter.to} onChange={(e) => narrow({ to: e.target.value })} className={inputClass} /></label>
        <button className={lightBtn} disabled={rows.length === 0} onClick={exportRows}>Download this page</button>
      </div>
      <DataTable
        heads={["Bill", "Amount", "Date in the books", "Reason", "Asked by", "Decided by", "Status", ""]}
        rows={rows}
        loading={q.isLoading}
        error={q.error}
        empty="No write-offs match."
        page={page}
        onPage={setPage}
        render={(w) => {
          const mine = w.requested_by === userId;
          const bySuper = w.approval_mode === "SUPER_ADMIN";
          return (
            <tr key={w.write_off_id}>
              <Cell className="font-bold text-slate-800 whitespace-nowrap">{w.invoice_number}{w.corrects_write_off_id && <div className="font-normal text-slate-500">Undoes an earlier one</div>}</Cell>
              <Cell className="whitespace-nowrap">{w.corrects_write_off_id ? "−" : ""}{formatMoney(w.amount_minor_units, w.currency_code)}</Cell>
              <Cell className="whitespace-nowrap">{day(w.accounting_date)}</Cell>
              <Cell className="min-w-[180px] max-w-[320px] break-words">{w.reason}{w.decision_note && <div className="text-slate-500">Decision: {w.decision_note}</div>}</Cell>
              <Cell>{who(w.requested_by, bySuper)}<div className="text-slate-500">{day(w.created_at)}</div></Cell>
              <Cell>{who(w.decided_by, bySuper)}{w.decided_at && <div className="text-slate-500">{day(w.decided_at)}</div>}</Cell>
              <Cell><StatusPill status={w.status} /></Cell>
              <Cell>
                <div className="flex flex-wrap gap-1.5 justify-end">
                  {canDecide && w.status === "PENDING" && (mine && !superAdmin
                    ? <span className="text-slate-500">Someone else must approve</span>
                    : <button className={lightBtn} onClick={() => open("approve", w)}>Approve</button>)}
                  {canDecide && w.status === "PENDING" && <button className={lightBtn} onClick={() => open("reject", w)}>Reject</button>}
                  {canDecide && w.status === "POSTED" && !w.corrects_write_off_id && (undone.has(w.write_off_id)
                    ? <span className="text-slate-500">Undone</span>
                    : <button className={lightBtn} onClick={() => open("undo", w)}>Undo</button>)}
                </div>
              </Cell>
            </tr>
          );
        }}
      />
      {decision && (
        <ReasonDialog
          title={{ approve: "Approve this write-off", reject: "Reject this write-off", undo: "Undo this write-off" }[decision.kind]}
          subtitle={`${formatMoney(decision.of.amount_minor_units, decision.of.currency_code)} of bill ${decision.of.invoice_number}`}
          label={decision.kind === "undo" ? "Why it was wrong" : "Note"}
          optional={decision.kind === "approve"}
          confirmLabel={{ approve: "Approve", reject: "Reject", undo: "Undo" }[decision.kind]}
          destructive={decision.kind !== "approve"}
          pending={decide.isPending}
          disabled={decision.kind === "undo" && (!date || date > today())}
          onClose={() => setDecision(null)}
          onConfirm={(text) => decide.mutate({ d: decision, text })}
        >
          {decision.kind === "undo" && (
            <>
              <p>A new entry puts back the whole amount and the customer owes it again. To change the amount, undo this one and write off the right amount.</p>
              <Field label="Date in the books"><input aria-label="Date in the books" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} /></Field>
            </>
          )}
        </ReasonDialog>
      )}
    </section>
  );
}
