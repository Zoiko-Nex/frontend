"use client";

// SIM cards to send to customers (backend closure item 27). They are asked for
// on the customer page; here they are packed and followed. The address is shown
// only while a parcel waits to be packed, and each showing is recorded.

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/admin/client";
import { errMessage, listOf } from "@/lib/admin/envelope";
import { Message, card, darkBtn, field, lastFour, lightBtn } from "./simShared";

interface Shipment {
  shipment_id: string;
  customer_id: string;
  area: string;
  reason: string;
  iccid?: string;
  courier?: string;
  tracking_number?: string;
  note?: string;
  status: keyof typeof SHIPMENT_STATUS;
  version: number;
  requested_at: string;
  sent_at?: string;
}

interface Label { name: string; address_line_1: string; address_line_2?: string; city: string; state?: string; postal_code?: string; country_code: string }

export const SHIPMENT_STATUS = {
  TO_PACK: "To pack", SENT: "On the way", DELIVERED: "Arrived", RETURNED: "Came back", LOST: "Lost", CANCELLED: "Cancelled",
} as const;
type Status = keyof typeof SHIPMENT_STATUS;

/** What staff can say next, and whether they must say what happened. */
const NEXT: Partial<Record<Status, [Status, string][]>> = {
  TO_PACK: [["CANCELLED", "Do not send"]],
  SENT: [["DELIVERED", "It arrived"], ["RETURNED", "It came back"], ["LOST", "It is lost"]],
  DELIVERED: [["RETURNED", "It came back"]],
};

const KEY = ["sim-shipments"];
const day = (at: string) => new Date(at).toLocaleDateString();

export default function SimShipments() {
  const [status, setStatus] = useState<Status>("TO_PACK");
  const q = useQuery({ queryKey: [...KEY, status], queryFn: async () => listOf<Shipment>(await api.get("order", `/v1/sim-shipments?status=${status}`), "shipments") });
  return (
    <div className={card}>
      <span className="font-bold text-slate-800 text-sm">SIM cards to send</span>
      <Message>Ask for one on the customer&apos;s page, with &quot;Send a SIM card&quot;. Nothing is charged for it.</Message>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(SHIPMENT_STATUS) as Status[]).map((s) => (
          <button key={s} aria-pressed={status === s} className={status === s ? darkBtn : lightBtn} onClick={() => setStatus(s)}>{SHIPMENT_STATUS[s]}</button>
        ))}
      </div>
      {q.isLoading && <Message>Loading...</Message>}
      {q.isError && <Message error>{errMessage(q.error, "The list could not be read.")}</Message>}
      {q.data?.length === 0 && <Message>None.</Message>}
      <ul className="flex flex-col gap-2">{q.data?.map((s) => <Parcel key={s.shipment_id} s={s} />)}</ul>
    </div>
  );
}

function Parcel({ s }: { s: Shipment }) {
  const [form, setForm] = useState<Status | "">("");
  return (
    <li className="border border-slate-200 rounded-lg p-3 flex flex-col gap-2 text-[11px] text-slate-700">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold">{s.area || "No area"}</span>
        <span>asked for on {day(s.requested_at)}: {s.reason}</span>
      </div>
      {s.iccid && <span>SIM {lastFour(s.iccid)}, {s.courier}{s.tracking_number && ` ${s.tracking_number}`}{s.sent_at && `, sent on ${day(s.sent_at)}`}</span>}
      {s.note && <span>{s.note}</span>}
      {s.status === "TO_PACK" && <Address s={s} />}
      {!form && (
        <div className="flex flex-wrap gap-1.5">
          {s.status === "TO_PACK" && <button className={darkBtn} onClick={() => setForm("SENT")}>Pack and send</button>}
          {NEXT[s.status]?.map(([to, label]) => <button key={to} className={lightBtn} onClick={() => setForm(to)}>{label}</button>)}
        </div>
      )}
      {form && <MoveForm s={s} to={form} onClose={() => setForm("")} />}
    </li>
  );
}

function Address({ s }: { s: Shipment }) {
  const show = useMutation({ gcTime: 0, mutationFn: () => api.post<Label>("customer", `/v1/customers/${s.customer_id}/shipping-label`, { shipment_id: s.shipment_id }) });
  const a = show.data;
  return (
    <>
      {a ? (
        <address className="not-italic bg-slate-50 rounded p-2 whitespace-pre-line text-xs text-slate-800 select-all">
          {[a.name, a.address_line_1, a.address_line_2, [a.city, a.state, a.postal_code].filter(Boolean).join(" "), a.country_code].filter(Boolean).join("\n")}
        </address>
      ) : (
        <button className={`${lightBtn} self-start`} disabled={show.isPending} onClick={() => show.mutate()}>{show.isPending ? "Reading..." : "Show the address"}</button>
      )}
      {show.isError && <Message error>{errMessage(show.error, "The address could not be read.")}</Message>}
    </>
  );
}

function MoveForm({ s, to, onClose }: { s: Shipment; to: Status; onClose: () => void }) {
  const [iccid, setIccid] = useState("");
  const [courier, setCourier] = useState("");
  const [tracking, setTracking] = useState("");
  const [note, setNote] = useState("");
  const qc = useQueryClient();
  const sends = to === "SENT";
  const save = useMutation({
    mutationFn: () => api.post("order", `/v1/sim-shipments/${s.shipment_id}/move`, {
      status: to, version: s.version, note: note.trim(), ...(sends && { iccid: iccid.trim(), courier: courier.trim(), tracking_number: tracking.trim() }),
    }, { idempotencyKey: api.uuid() }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: ["sim-inventory"] });
      onClose();
    },
  });
  const input = (label: string, value: string, set: (v: string) => void, max: number) => (
    <label className="flex flex-col gap-1 font-semibold text-slate-600">{label}<input maxLength={max} value={value} onChange={(e) => set(e.target.value)} className={field} /></label>
  );
  const ready = sends ? iccid.trim() && courier.trim() : to === "DELIVERED" || note.trim();
  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate(); }}>
      {sends ? (
        <div className="grid sm:grid-cols-3 gap-2">
          {input("SIM number on the card", iccid, setIccid, 30)}
          {input("Courier", courier, setCourier, 60)}
          {input("Tracking number (if any)", tracking, setTracking, 100)}
        </div>
      ) : input(to === "DELIVERED" ? "Note (optional)" : "What happened", note, setNote, 500)}
      {save.isError && <Message error>{errMessage(save.error, "It could not be saved.")}</Message>}
      <div className="flex gap-1.5">
        <button className={darkBtn} disabled={save.isPending || !ready}>{save.isPending ? "Saving..." : sends ? "It is sent" : "Save"}</button>
        <button type="button" className={lightBtn} onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
