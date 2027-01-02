"use client";

// Lines that were live at the carrier before ZoikoNex (backend #193). The
// carrier's daily report is read, every line is checked at the carrier, staff
// say whose each one is, and all are recorded at once. Nothing is changed at
// the carrier, and nothing is charged until billing is started below.

import React, { useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiException } from "@/lib/admin/client";
import { ENVELOPE, errMessage, listOf } from "@/lib/admin/envelope";
import { CustomerSearch } from "./CustomerSearch";
import { priceText, usePrices, type Plan } from "./catalog/shared";
import InternalLines, { MarkInternal, firstBillDays, useInternalLines } from "./InternalLines";
import { Message, card, darkBtn, daysSince, field, lastFour, lightBtn, simType, useFileConnectors } from "./simShared";

interface Line {
  row_id: string;
  row_number: number;
  msisdn: string;
  iccid: string;
  state: string;
  customer_id?: string;
  account_id?: string;
  product_id?: string;
  product_choices: string[] | null;
  sim_type?: string;
  outcome: string;
  reason?: string;
  open: boolean;
  answer?: string;
  answered_by?: string;
  sim_id?: string;
}

interface Batch {
  batch_id: string;
  brand_id: string;
  report_date: string;
  total_lines: number;
  adopt_active: number;
  adopt_suspended: number;
  already_held: number;
  deactivated: number;
  exceptions: number;
  open_exceptions: number;
  not_on_report: number;
  lines_new: number | null;
  lines_gone: number | null;
  lines_changed: number | null;
  to_check: number;
  status: string;
  created_by: string;
  created_at: string;
  decided_by?: string;
  decided_at?: string;
  decision_note?: string;
  undone_by?: string;
  undo_note?: string;
  version: number;
}

type Detail = Batch & { lines: Line[] };

interface Account {
  id: string;
  account_number: string;
  status: string;
}

const STATUS: Record<string, string> = {
  STAGED: "Being checked",
  ADOPTED: "Recorded",
  REPLACED: "Replaced by a newer report",
  REJECTED: "Closed, nothing recorded",
  UNDONE: "Taken back out",
};

const REASON: Record<string, string> = {
  NO_OWNER: "Whose line is this?",
  SIM_TYPE_UNKNOWN: "Is it a physical SIM or an eSIM?",
  PLAN_NOT_CHOSEN: "Which of your plans is it on?",
  NOT_CHECKED: "Not checked at the carrier yet",
  PLAN_NOT_REGISTERED: "Its plan is not set up for this brand",
  CARRIER_RECORD_DIFFERS: "The report and the carrier's record do not agree",
  NOT_FOUND_AT_CARRIER: "The carrier has no record of this SIM",
  STATE_DIFFERS_FROM_OURS: "Its state here is not the carrier's",
  UNKNOWN_STATE: "The carrier gives a state we do not know",
  INVALID_SIM_NUMBER: "The SIM number is not valid",
  INVALID_PHONE_NUMBER: "The phone number is not valid",
  REPEATED_ON_REPORT: "The SIM or number is on the report twice",
  HELD_BY_ANOTHER_TENANT: "Held by another company",
  HELD_BY_ANOTHER_BRAND: "Held by another of your brands",
  SIM_IN_USE: "This SIM is already used here for something else",
  NUMBER_ON_ANOTHER_LINE: "The number is already on another line here",
};

const OUTCOME: Record<string, string> = {
  ADOPT_ACTIVE: "Ready, active",
  ADOPT_SUSPENDED: "Ready, suspended",
  ALREADY_HELD: "Already in ZoikoNex",
  DEACTIVATED: "Turned off at the carrier",
};

/** These are settled by giving the missing fact, or left out with an answer. */
const FIXABLE = ["NO_OWNER", "SIM_TYPE_UNKNOWN", "PLAN_NOT_CHOSEN"];

const LIST_KEY = ["line-adoptions"];
const detailKey = (id: string) => ["line-adoptions", id];
const path = (id: string) => `/v1/line-adoptions/${encodeURIComponent(id)}`;
const once = () => ({ idempotencyKey: api.uuid() });

export default function ExistingLines() {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const connectorsQ = useFileConnectors();
  const listQ = useQuery({ queryKey: LIST_KEY, queryFn: async () => listOf<Batch>(await api.get("order", "/v1/line-adoptions"), ENVELOPE.simBatches) });
  const read = useMutation({
    mutationFn: async (connectorId: string) =>
      api.post<Detail>("order", "/v1/line-adoptions", await api.get("integration", `/v1/connectors/${encodeURIComponent(connectorId)}/sftp/lines`), once()),
    onSuccess: (d) => {
      qc.setQueryData(detailKey(d.batch_id), d);
      qc.invalidateQueries({ queryKey: LIST_KEY, exact: true });
      setPicked(d.batch_id);
    },
    onError: (e) => toast.error(errMessage(e, "Could not read the carrier's report.")),
  });
  const connectors = connectorsQ.data ?? [];
  const batches = listQ.data ?? [];
  const selected = picked ?? batches[0]?.batch_id ?? null;

  return (
    <>
      <div className={card}>
        <span className="font-bold text-slate-800 text-sm">Lines that were live before ZoikoNex</span>
        <Message>
          Read the carrier&apos;s daily report, say whose each line is, then record them all at once. Nothing changes at the carrier, no customer
          is told, and nothing is charged.
        </Message>
        {connectorsQ.isLoading ? (
          <Message>Loading...</Message>
        ) : connectorsQ.isError ? (
          <Message error>{errMessage(connectorsQ.error, "Could not read the connections.")}</Message>
        ) : connectors.length === 0 ? (
          <Message>No carrier file server is connected. Set it up in Integrations first.</Message>
        ) : (
          connectors.map((c) => (
            <button key={c.connector_id} className={`${darkBtn} self-start`} disabled={read.isPending} onClick={() => read.mutate(c.connector_id)}>
              {read.isPending && read.variables === c.connector_id ? "Reading..." : "Read the latest report"}
              {connectors.length > 1 ? ` (${c.connector_name})` : ""}
            </button>
          ))
        )}
        {listQ.isError && <Message error>{errMessage(listQ.error, "Could not read the earlier reports.")}</Message>}
        {batches.length > 0 && (
          <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
            Report shown
            <select className={field} value={selected ?? ""} onChange={(e) => setPicked(e.target.value)}>
              {batches.map((b) => (
                <option key={b.batch_id} value={b.batch_id}>
                  {b.report_date}, {b.total_lines.toLocaleString()} lines: {STATUS[b.status] ?? b.status}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {selected && <ReportDetail key={selected} id={selected} />}
      <InternalLines />
    </>
  );
}

function ReportDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const [chosen, setChosen] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const q = useQuery({ queryKey: detailKey(id), queryFn: () => api.get<Detail>("order", path(id)) });
  const keep = (d: Detail) => {
    qc.setQueryData(detailKey(id), d);
    qc.invalidateQueries({ queryKey: LIST_KEY, exact: true });
  };

  const check = useMutation({
    // A few lines are read at a time; stop when a round settles nothing.
    mutationFn: async () => {
      for (let left = Infinity; ; ) {
        const d = await api.post<Detail>("order", `${path(id)}/check`, {});
        keep(d);
        if (d.to_check === 0 || d.to_check >= left) return d;
        left = d.to_check;
      }
    },
    onSuccess: (d) => {
      if (d.to_check > 0) toast.error(`${d.to_check} lines could not be read at the carrier. Try again.`);
    },
    onError: (e) => toast.error(errMessage(e, "Could not read the lines at the carrier.")),
  });
  const set = useMutation({
    mutationFn: (what: { account_id?: string; product_id?: string; sim_type?: string; answer?: string }) =>
      api.post<Detail>("order", `${path(id)}/lines`, { row_ids: chosen, ...what }, once()),
    onSuccess: (d) => {
      keep(d);
      // Lines that still need something stay chosen.
      setChosen((c) => d.lines.filter((l) => l.open && c.includes(l.row_id)).map((l) => l.row_id));
    },
    onError: (e) => toast.error(errMessage(e, "Could not save.")),
  });
  const decide = useMutation({
    mutationFn: ({ what, version }: { what: "adopt" | "reject" | "undo"; version: number }) =>
      api.post<Detail>("order", `${path(id)}/${what}`, { version, note: note.trim() }, once()),
    onSuccess: (d) => {
      keep(d);
      setNote("");
      toast.success(d.status === "ADOPTED" ? `${d.adopt_active + d.adopt_suspended} lines recorded.` : (STATUS[d.status] ?? d.status));
    },
    onError: (e) => {
      toast.error(errMessage(e, "Could not save the decision."));
      qc.invalidateQueries({ queryKey: detailKey(id) });
    },
  });

  if (q.isLoading) return <Message>Loading the report...</Message>;
  if (q.isError || !q.data) return <Message error>{errMessage(q.error, "Could not read the report.")}</Message>;
  const d = q.data;
  const reviewing = d.status === "STAGED";
  const ready = d.adopt_active + d.adopt_suspended;
  const old = daysSince(d.report_date) > 2;
  const busy = check.isPending || set.isPending || decide.isPending;
  const act = (what: "adopt" | "reject" | "undo", label: string, style: string, blocked = false) => (
    <button className={style} disabled={blocked || busy || !note.trim()} onClick={() => decide.mutate({ what, version: d.version })}>
      {label}
    </button>
  );

  return (
    <>
      <div className={card}>
        <div className="flex justify-between gap-2">
          <span className="font-bold text-slate-800 text-sm">Report of {d.report_date}</span>
          <span className="font-bold text-slate-600 text-[11px] shrink-0">{STATUS[d.status] ?? d.status}</span>
        </div>
        <ul className="text-[11px] text-slate-700 flex flex-col gap-0.5">
          <li><b>{d.total_lines}</b> lines on the report</li>
          <li><b>{ready}</b> {d.status === "ADOPTED" ? "recorded" : "ready"} ({d.adopt_active} active, {d.adopt_suspended} suspended)</li>
          <li><b>{d.already_held}</b> already in ZoikoNex, <b>{d.deactivated}</b> turned off at the carrier</li>
          <li><b>{d.exceptions}</b> left to settle or left out, <b>{d.open_exceptions}</b> still open</li>
          {d.not_on_report > 0 && <li className="text-amber-800"><b>{d.not_on_report}</b> live lines in ZoikoNex are not on this report</li>}
          {d.lines_new !== null && (
            <li>Since the report before: {d.lines_new} new, {d.lines_gone} gone, {d.lines_changed} changed</li>
          )}
        </ul>
        {reviewing && old && <Message error>This report is too old to record from. Read the latest one above; what you filled in is kept.</Message>}
        {reviewing && d.to_check > 0 && (
          <button className={`${darkBtn} self-start`} disabled={busy} onClick={() => check.mutate()}>
            {check.isPending ? `Checking, ${d.to_check} left...` : `Check ${d.to_check} lines at the carrier`}
          </button>
        )}
        {(reviewing || d.status === "ADOPTED") && (
          <div className="flex flex-col gap-1.5 border-t border-slate-100 pt-2">
            <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
              {reviewing ? "Why you record or close this report" : "Why you take these lines back out"}
              <input className={field} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-1.5">
              {reviewing && act("adopt", `Record ${ready} lines`, darkBtn, ready === 0 || d.open_exceptions > 0 || d.to_check > 0 || old)}
              {reviewing && act("reject", "Close without recording", lightBtn)}
              {!reviewing && act("undo", "Take these lines back out", lightBtn)}
            </div>
            {!reviewing && <Message>Possible until a line is changed or its billing is started. Service is not affected.</Message>}
          </div>
        )}
        {d.decided_by && <Message>Decided by {d.decided_by}: {d.decision_note}</Message>}
        {d.undone_by && <Message>Taken back out by {d.undone_by}: {d.undo_note}</Message>}
      </div>
      {d.status === "ADOPTED" && <MarkInternal simIds={d.lines.flatMap((l) => l.sim_id ?? [])} />}
      {d.status === "ADOPTED" && <StartBilling batch={d} />}
      <div className={card}>
        <span className="font-bold text-slate-800 text-sm">Lines</span>
        {reviewing && chosen.length > 0 && (
          <Settle key={chosen.join()} lines={d.lines.filter((l) => chosen.includes(l.row_id))} busy={busy} onSet={(w) => set.mutate(w)} />
        )}
        <LineList lines={d.lines} recorded={d.status === "ADOPTED"} chosen={reviewing ? chosen : null} onChoose={setChosen} busy={busy} />
      </div>
    </>
  );
}

function LineList({ lines, recorded, chosen, onChoose, busy }: { lines: Line[]; recorded: boolean; chosen: string[] | null; onChoose: (ids: string[]) => void; busy: boolean }) {
  const canChoose = (l: Line) => l.outcome !== "DEACTIVATED" && l.outcome !== "ALREADY_HELD" && l.reason !== "NOT_CHECKED";
  const groups = new Map<string, Line[]>();
  // What needs a person comes first.
  for (const l of [...lines].sort((a, b) => Number(b.open) - Number(a.open))) {
    const name = l.reason ? `${REASON[l.reason] ?? l.reason}${l.open ? "" : " (answered, left out)"}` : (OUTCOME[l.outcome] ?? l.outcome).replace("Ready", recorded ? "Recorded" : "Ready");
    groups.set(name, [...(groups.get(name) ?? []), l]);
  }
  return (
    <>
      {[...groups].map(([name, group]) => {
        const ids = group.filter(canChoose).map((l) => l.row_id);
        const all = !!chosen && ids.length > 0 && ids.every((i) => chosen.includes(i));
        return (
          <div key={name} className="border border-slate-200 rounded-lg p-2 flex flex-col gap-1 text-[11px] text-slate-700">
            <div className="flex justify-between gap-2">
              <span className={`font-bold ${group[0].open ? "text-amber-800" : ""}`}>{name} ({group.length})</span>
              {chosen && ids.length > 1 && (
                <button className={lightBtn} disabled={busy} onClick={() => onChoose(all ? chosen.filter((i) => !ids.includes(i)) : [...new Set([...chosen, ...ids])])}>
                  {all ? "Choose none" : "Choose all"}
                </button>
              )}
            </div>
            {group.map((l) => (
              <label key={l.row_id} className="flex items-center gap-2">
                {chosen && canChoose(l) && (
                  <input type="checkbox" disabled={busy} checked={chosen.includes(l.row_id)}
                    onChange={(e) => onChoose(e.target.checked ? [...chosen, l.row_id] : chosen.filter((i) => i !== l.row_id))} />
                )}
                <span className="break-all">
                  {l.msisdn || "No number"}, SIM {lastFour(l.iccid)}, {l.state.toLowerCase()}
                  {l.sim_type ? `, ${simType(l.sim_type)}` : ""}
                  {l.account_id ? ", owner set" : ""}
                  {l.answer ? `: ${l.answer} (${l.answered_by})` : ""}
                </span>
              </label>
            ))}
          </div>
        );
      })}
    </>
  );
}

/** What the chosen lines need, one question at a time. */
function Settle({ lines, busy, onSet }: { lines: Line[]; busy: boolean; onSet: (what: { account_id?: string; product_id?: string; sim_type?: string; answer?: string }) => void }) {
  const [customer, setCustomer] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const accountsQ = useQuery({
    queryKey: ["accounts", "by-customer", customer],
    queryFn: async () => listOf<Account>(await api.get("customer", `/v1/customers/${customer}/accounts`), ENVELOPE.accounts),
    enabled: !!customer,
  });
  const choices = lines[0].product_choices ?? [];
  const samePlans = choices.length > 1 && lines.every((l) => (l.product_choices ?? []).join() === choices.join());
  const settled = lines.every((l) => !l.reason || FIXABLE.includes(l.reason));
  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col gap-3 text-[11px] text-slate-700">
      <span className="font-bold">{lines.length} {lines.length === 1 ? "line" : "lines"} chosen</span>
      {settled && (
        <>
          <div className="flex items-center gap-1.5">
            They are
            <button className={lightBtn} disabled={busy} onClick={() => onSet({ sim_type: "PHYSICAL" })}>Physical SIMs</button>
            <button className={lightBtn} disabled={busy} onClick={() => onSet({ sim_type: "ESIM" })}>eSIMs</button>
          </div>
          {samePlans && <PlanChoice ids={choices} busy={busy} onPick={(product_id) => onSet({ product_id })} />}
          <div className="flex flex-col gap-1.5">
            Whose are they? The customer must be in ZoikoNex first.
            <CustomerSearch confirm onOpen={setCustomer} />
            {accountsQ.isFetching && <Message>Loading the accounts...</Message>}
            {accountsQ.isError && <Message error>{errMessage(accountsQ.error, "Could not read the accounts.")}</Message>}
            {accountsQ.data?.length === 0 && <Message>This customer has no billing account yet. Add one on the customer page.</Message>}
            {accountsQ.data?.map((a) => (
              <button key={a.id} className={`${darkBtn} self-start`} disabled={busy} onClick={() => onSet({ account_id: a.id })}>
                Give to account {a.account_number}
              </button>
            ))}
          </div>
        </>
      )}
      {lines.every((l) => l.reason) && (
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-0.5">
            Or leave them out, and say why
            <input className={field} value={answer} maxLength={1000} onChange={(e) => setAnswer(e.target.value)} />
          </label>
          <button className={`${lightBtn} self-start`} disabled={busy || !answer.trim()} onClick={() => onSet({ answer: answer.trim() })}>Leave out</button>
        </div>
      )}
    </div>
  );
}

const usePlans = () =>
  useQuery({ queryKey: ["catalog", "products-for-lines"], queryFn: async () => listOf<Plan>(await api.get("catalogue", "/v1/products"), ENVELOPE.products) });

function PlanChoice({ ids, busy, onPick }: { ids: string[]; busy: boolean; onPick: (id: string) => void }) {
  const plansQ = usePlans();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      On the plan
      {plansQ.isError && <Message error>{errMessage(plansQ.error, "Could not read the plans.")}</Message>}
      {(plansQ.data ?? []).filter((p) => ids.includes(p.id)).map((p) => (
        <button key={p.id} className={lightBtn} disabled={busy} onClick={() => onPick(p.id)}>{p.product_name}</button>
      ))}
    </div>
  );
}

function StartBilling({ batch }: { batch: Detail }) {
  const plansQ = usePlans();
  const internal = new Set((useInternalLines().data ?? []).map((l) => l.sim_id));
  const [on, setOn] = useState(firstBillDays()[0]);
  const lines = batch.lines.filter((l) => l.sim_id && l.account_id);
  const accounts = [...new Set(lines.map((l) => l.account_id!))];
  const running = useQueries({
    queries: accounts.map((a) => ({
      queryKey: ["subscriptions", a],
      queryFn: async () => {
        const out: { line_reference: string; billing_hold?: boolean }[] = [];
        for (let offset = 0; ; offset += 100) {
          const got = listOf<{ line_reference: string; billing_hold?: boolean }>(
            await api.get("billing", `/v1/subscriptions?account_id=${a}&limit=100&offset=${offset}`), ENVELOPE.simBatches);
          out.push(...got);
          if (got.length < 100) return out;
        }
      },
    })),
  });
  const failed = running.find((r) => r.isError);
  if (failed) return <div className={card}><Message error>{errMessage(failed.error, "Could not read which lines are billed.")}</Message></div>;
  if (running.some((r) => r.isLoading)) return <Message>Loading billing...</Message>;
  const plans = running.flatMap((r) => r.data ?? []);
  const billed = new Set(plans.map((s) => s.line_reference));
  const held = new Set(plans.filter((s) => s.billing_hold).map((s) => s.line_reference));
  const onHold = lines.filter((l) => held.has(l.sim_id!)).length;
  const left = lines.filter((l) => !billed.has(l.sim_id!));
  const products = [...new Set(left.map((l) => l.product_id!))];
  return (
    <div className={card}>
      <span className="font-bold text-slate-800 text-sm">Monthly billing</span>
      <Message>{lines.length - left.length - onHold} of {lines.length} lines are billed by ZoikoNex{onHold > 0 ? `, and ${onHold} are on hold` : ""}. Start it only at the price and date that were agreed.</Message>
      {left.some((l) => internal.has(l.sim_id!)) && <Message>Internal lines stay on hold: for them this only prepares trial bills.</Message>}
      {left.length > 0 && (
        <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
          First bill, for that month. Nothing before it is charged.
          <select className={field} value={on} onChange={(e) => setOn(e.target.value)}>
            {firstBillDays().map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
      )}
      {products.map((p) => (
        <PlanBilling key={p} brandId={batch.brand_id} productId={p} on={on} lines={left.filter((l) => l.product_id === p)}
          name={plansQ.data?.find((x) => x.id === p)?.product_name ?? "Plan"} />
      ))}
    </div>
  );
}

function PlanBilling({ brandId, productId, name, on, lines }: { brandId: string; productId: string; name: string; on: string; lines: Line[] }) {
  const qc = useQueryClient();
  const pricesQ = usePrices(productId);
  const [price, setPrice] = useState("");
  const monthly = (pricesQ.data ?? []).filter((p) => p.charge_structure === "RECURRING" && p.billing_period === "MONTHLY");
  const start = useMutation({
    mutationFn: async () => {
      for (const l of lines) {
        try {
          await api.post("billing", "/v1/subscriptions", { brand_id: brandId, account_id: l.account_id, customer_id: l.customer_id, line_reference: l.sim_id,
            product_id: productId, price_rule_id: price, first_bill_on: on }, once());
        } catch (e) {
          // Someone else may have started this line meanwhile.
          if (!(e instanceof ApiException && e.status === 409)) throw e;
        }
      }
    },
    onSuccess: () => toast.success("Saved. Lines on hold get no bill."),
    onError: (e) => toast.error(errMessage(e, "Billing was not started for every line.")),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["subscriptions"] });
      qc.invalidateQueries({ queryKey: ["trial-bills"] });
    },
  });
  return (
    <div className="border border-slate-200 rounded-lg p-2 flex flex-col gap-1.5 text-[11px] text-slate-700">
      <span className="font-bold">{name}: {lines.length} {lines.length === 1 ? "line" : "lines"}</span>
      {pricesQ.isError && <Message error>{errMessage(pricesQ.error, "Could not read the prices.")}</Message>}
      {pricesQ.data && monthly.length === 0 && <Message>This plan has no monthly price. Add it in the catalogue first.</Message>}
      {monthly.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <select aria-label={`Price for ${name}`} className={`${field} max-w-56`} value={price} onChange={(e) => setPrice(e.target.value)}>
            <option value="">Choose the agreed price</option>
            {monthly.map((p) => <option key={p.id} value={p.id}>{priceText(p)}</option>)}
          </select>
          <button className={darkBtn} disabled={!price || start.isPending} onClick={() => start.mutate()}>
            {start.isPending ? "Starting..." : "Start billing"}
          </button>
        </div>
      )}
    </div>
  );
}
