"use client";

// Where the physical SIMs are (backend #192): who holds each one, and counts of
// a place compared with our records. A count changes nothing; staff correct a
// difference by recording where the SIM is.

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/admin/client";
import { errMessage, listOf } from "@/lib/admin/envelope";
import type { Me } from "@/lib/admin/permissions";
import { Message, card, darkBtn, field, lastFour, lightBtn } from "./simShared";

const PLACES: Record<string, string> = {
  UNRECORDED: "Not recorded yet", IN_STOCK: "In stock", DISPATCHED: "Sent", WITH_CUSTOMER: "With the customer",
  RETURNED: "Came back", LOST: "Lost", QUARANTINED: "Set aside to inspect", RETIRED: "Not usable any more",
};

const FINDINGS: Record<string, string> = {
  INVALID_ICCID: "Not a SIM number",
  DUPLICATE_IN_COUNT: "Counted more than once",
  COUNTED_NOT_REGISTERED: "Counted, but not in your records",
  COUNTED_CUSTODY_MISMATCH: "Counted, but your records have it somewhere else",
  REGISTERED_NOT_COUNTED: "Should be here, but was not counted",
  IN_STOCK_NOT_VERIFIED: "Here, but not checked with the carrier yet",
  LOST_OR_RETIRED_ASSIGNED: "Lost or not usable, but still on an order or a line",
};

interface Moved { applied: number; refused: number; results: { iccid: string; applied: boolean; refusal?: string }[] }
interface Move { from_state: string; to_state: string; location: string; reason: string; created_at: string; created_by: string }
interface Count {
  count_id: string; count_reference: string; location_code: string; counted_by: string; counted_at: string;
  totals: { line_count: number; distinct_iccids: number }; findings: Record<string, number> | null;
}
interface Finding { finding_id: string; category: string; iccid: string; line_numbers: number[] | null; observed?: { custody_state: string; custody_location: string } }

const MOVES_MAX = 5000;
const COUNT_MAX = 50_000;
const PAGE = 50;
const COUNTS = ["sim-inventory", "stock-counts"];

const when = (at: string) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
/** One SIM number a line; a scanner may also put commas between them. */
const numbers = (text: string) => text.split(/[\n,;]+/).map((l) => l.trim()).filter(Boolean);
const reference = (what: string) => `${what}-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "")}`;
const total = (c: Count) => Object.values(c.findings ?? {}).reduce((a, b) => a + b, 0);

function Label({ text, children }: { text: string; children: React.ReactNode }) {
  return <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">{text}{children}</label>;
}

export default function SimCustody({ me }: { me: Me | null | undefined }) {
  return (
    <>
      <RecordPlace />
      <FindSim />
      <NewCount countedBy={me?.email ?? ""} />
      <Counts />
    </>
  );
}

function RecordPlace() {
  const [list, setList] = useState("");
  const [to, setTo] = useState("IN_STOCK");
  const [location, setLocation] = useState("");
  const [reason, setReason] = useState("");
  // The same key and reference until the form changes, so a second press records nothing twice.
  const [ask, setAsk] = useState(() => ({ key: api.uuid(), reference: reference("MOVE") }));
  const qc = useQueryClient();
  const sims = numbers(list);
  const save = useMutation({
    mutationFn: () => api.post<Moved>("order", "/v1/sim-inventory/custody", {
      upload_reference: ask.reference,
      changes: sims.map((iccid) => ({ iccid, custody_state: to, location: location.trim(), reason: reason.trim() })),
    }, { idempotencyKey: ask.key }),
    onSuccess: () => {
      setList("");
      setAsk({ key: api.uuid(), reference: reference("MOVE") });
      void qc.invalidateQueries({ queryKey: ["sim-inventory"] });
    },
  });
  const change = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    setAsk({ key: api.uuid(), reference: reference("MOVE") });
    save.reset();
  };
  const refused = save.data?.results.filter((r) => !r.applied) ?? [];
  const needsPlace = to === "IN_STOCK";
  return (
    <div className={card}>
      <span className="font-bold text-slate-800 text-sm">Record where SIMs are</span>
      <Label text="SIM numbers, one on each line. A scanner can type them here.">
        <textarea rows={4} value={list} onChange={change(setList)} className={`${field} font-mono`} />
      </Label>
      <div className="grid sm:grid-cols-3 gap-2">
        <Label text="They are now">
          <select value={to} onChange={change(setTo)} className={field}>
            {Object.entries(PLACES).filter(([k]) => k !== "UNRECORDED").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Label>
        <Label text={needsPlace ? "Place" : "Place (if it matters)"}><input maxLength={100} value={location} onChange={change(setLocation)} className={field} /></Label>
        <Label text="Why"><input maxLength={500} value={reason} onChange={change(setReason)} className={field} /></Label>
      </div>
      {to === "RETIRED" && <Message error>This is final. These SIMs can never be sold or used again.</Message>}
      <button className={`${darkBtn} self-start`} disabled={save.isPending || !sims.length || sims.length > MOVES_MAX || !reason.trim() || (needsPlace && !location.trim())} onClick={() => save.mutate()}>
        {save.isPending ? "Saving..." : `Record ${sims.length.toLocaleString()} SIM${sims.length === 1 ? "" : "s"}`}
      </button>
      {sims.length > MOVES_MAX && <Message error>At most {MOVES_MAX.toLocaleString()} at a time.</Message>}
      {save.isError && <Message error>{errMessage(save.error, "Nothing could be recorded.")}</Message>}
      {save.data && <p role="status" className="text-[11px] text-slate-700">{save.data.applied.toLocaleString()} recorded{refused.length ? `, ${refused.length.toLocaleString()} not:` : "."}</p>}
      {refused.length > 0 && (
        <ul className="text-[11px] text-rose-600 flex flex-col gap-0.5 max-h-60 overflow-y-auto">
          {refused.map((r, n) => <li key={n}>SIM {lastFour(r.iccid)}: {r.refusal || "not recorded"}</li>)}
        </ul>
      )}
    </div>
  );
}

function FindSim() {
  const [typed, setTyped] = useState("");
  const [iccid, setIccid] = useState("");
  const q = useQuery({
    queryKey: ["sim-inventory", "custody", iccid],
    queryFn: async () => listOf<Move>(await api.get("order", `/v1/sim-inventory/custody/${encodeURIComponent(iccid)}`), "data"),
    enabled: !!iccid,
  });
  return (
    <div className={card}>
      <span className="font-bold text-slate-800 text-sm">Find one SIM</span>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setIccid(typed.trim()); }}>
        <input aria-label="SIM number" placeholder="SIM number" value={typed} onChange={(e) => setTyped(e.target.value)} className={`${field} max-w-xs`} />
        <button className={lightBtn} disabled={!typed.trim()}>Find</button>
      </form>
      {q.isLoading && <Message>Loading...</Message>}
      {q.isError && <Message error>{errMessage(q.error, "The SIM could not be read.")}</Message>}
      {q.data?.length === 0 && <Message>Nothing was recorded for this SIM in this brand.</Message>}
      <ul className="text-[11px] text-slate-700 flex flex-col gap-1">
        {q.data?.map((m, n) => (
          <li key={n}><span className="font-bold">{PLACES[m.to_state] ?? m.to_state}</span>{m.location && `, ${m.location}`}: {m.reason} <span className="text-slate-500">({when(m.created_at)})</span></li>
        ))}
      </ul>
    </div>
  );
}

function NewCount({ countedBy }: { countedBy: string }) {
  const [open, setOpen] = useState(false);
  return open ? <CountForm countedBy={countedBy} onClose={() => setOpen(false)} /> : <button className={`${darkBtn} self-start`} onClick={() => setOpen(true)}>Count a place</button>;
}

function CountForm({ countedBy, onClose }: { countedBy: string; onClose: () => void }) {
  const [place, setPlace] = useState("");
  const [by, setBy] = useState(countedBy);
  const [said, setSaid] = useState("");
  const [list, setList] = useState("");
  // One count, however often it is sent.
  const [ask] = useState(() => ({ reference: reference("COUNT"), at: new Date().toISOString() }));
  const qc = useQueryClient();
  const sims = numbers(list);
  const differs = said !== "" && Number(said) !== sims.length;
  const send = useMutation({
    mutationFn: () => api.post<Count>("order", "/v1/sim-inventory/stock-counts", {
      count_reference: ask.reference, location_code: place.trim(), counted_by: by.trim(), counted_at: ask.at, declared_total: Number(said), iccids: sims,
    }, { idempotencyKey: api.uuid() }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: COUNTS });
      onClose();
    },
  });
  return (
    <div className={card}>
      <span className="font-bold text-slate-800 text-sm">Count a place</span>
      <Message>Count every SIM in one place. This compares them with your records and changes nothing.</Message>
      <div className="grid sm:grid-cols-3 gap-2">
        <Label text="Place, as written when the SIMs were recorded"><input maxLength={100} value={place} onChange={(e) => setPlace(e.target.value)} className={field} /></Label>
        <Label text="Counted by"><input maxLength={100} value={by} onChange={(e) => setBy(e.target.value)} className={field} /></Label>
        <Label text="How many you counted by hand"><input inputMode="numeric" value={said} onChange={(e) => setSaid(e.target.value.replace(/\D/g, ""))} className={field} /></Label>
      </div>
      <Label text="Their SIM numbers, one on each line"><textarea rows={6} value={list} onChange={(e) => setList(e.target.value)} className={`${field} font-mono`} /></Label>
      {differs && <Message error>You counted {Number(said).toLocaleString()}, but the list has {sims.length.toLocaleString()}.</Message>}
      {sims.length > COUNT_MAX && <Message error>At most {COUNT_MAX.toLocaleString()} in one count.</Message>}
      {send.isError && <Message error>{errMessage(send.error, "The count could not be saved.")}</Message>}
      <div className="flex gap-1.5">
        <button className={darkBtn} disabled={send.isPending || !place.trim() || !by.trim() || !sims.length || said === "" || differs || sims.length > COUNT_MAX} onClick={() => send.mutate()}>{send.isPending ? "Comparing..." : "Save the count"}</button>
        <button className={lightBtn} onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

function Counts() {
  const [open, setOpen] = useState("");
  const q = useQuery({ queryKey: COUNTS, queryFn: async () => listOf<Count>(await api.get("order", `/v1/sim-inventory/stock-counts?page_size=${PAGE}`), "data") });
  return (
    <div className={card}>
      <span className="font-bold text-slate-800 text-sm">Counts</span>
      {q.isLoading && <Message>Loading...</Message>}
      {q.isError && <Message error>{errMessage(q.error, "The counts could not be read.")}</Message>}
      {q.data?.length === 0 && <Message>No place was counted yet.</Message>}
      <ul className="flex flex-col gap-2 text-[11px] text-slate-700">
        {q.data?.map((c) => (
          <li key={c.count_id} className="border border-slate-200 rounded-lg p-2 flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">{c.location_code}</span>
              <span>{when(c.counted_at)}, {c.counted_by}: {c.totals.line_count.toLocaleString()} counted</span>
              <span className={total(c) ? "text-amber-800 font-semibold" : "text-emerald-700 font-semibold"}>{total(c) ? `${total(c).toLocaleString()} to look at` : "All as recorded"}</span>
              {total(c) > 0 && <button aria-expanded={open === c.count_id} className={lightBtn} onClick={() => setOpen(open === c.count_id ? "" : c.count_id)}>{open === c.count_id ? "Hide" : "Show"}</button>}
            </div>
            {open === c.count_id && <Findings count={c} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Findings({ count }: { count: Count }) {
  const [offset, setOffset] = useState(0);
  const all = total(count);
  const q = useQuery({
    queryKey: [...COUNTS, count.count_id, offset],
    queryFn: async () => listOf<Finding>(await api.get("order", `/v1/sim-inventory/stock-counts/${count.count_id}/findings?page_size=${PAGE}&offset=${offset}`), "data"),
  });
  return (
    <>
      {q.isLoading && <Message>Loading...</Message>}
      {q.isError && <Message error>{errMessage(q.error, "The differences could not be read.")}</Message>}
      <ul className="flex flex-col gap-0.5">
        {q.data?.map((f) => (
          <li key={f.finding_id}>
            SIM {lastFour(f.iccid)}: {FINDINGS[f.category] ?? f.category}
            {f.category === "COUNTED_CUSTODY_MISMATCH" && f.observed && ` (${(PLACES[f.observed.custody_state] ?? f.observed.custody_state).toLowerCase()}${f.observed.custody_location ? `, ${f.observed.custody_location}` : ""})`}
            {!!f.line_numbers?.length && <span className="text-slate-500">, line {f.line_numbers.join(", ")}</span>}
          </li>
        ))}
      </ul>
      {all > PAGE && (
        <div className="flex items-center gap-1.5">
          <button className={lightBtn} disabled={offset === 0} onClick={() => setOffset(offset - PAGE)}>Previous</button>
          <button className={lightBtn} disabled={offset + PAGE >= all} onClick={() => setOffset(offset + PAGE)}>Next</button>
          <span className="text-slate-500">{offset + 1} to {Math.min(offset + PAGE, all)} of {all}</span>
        </div>
      )}
    </>
  );
}
