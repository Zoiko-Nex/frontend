"use client";

/** A SIM card sent to the customer: asked for here, packed on the SIM screen. */

import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { ReasonDialog, day, lightBtn, newKey } from "@/components/admin/revenue/shared";
import type { Send } from "./LineChanges";
import { SHIPMENT_STATUS } from "./SimShipments";

export interface CustomerShipment {
  shipment_id: string;
  area: string;
  reason: string;
  masked_iccid: string;
  courier?: string;
  tracking_number?: string;
  note?: string;
  status: keyof typeof SHIPMENT_STATUS;
  requested_at: string;
}

export interface SavedAddress { address_id: string; address_type: string; area: string }

const PILL: Record<CustomerShipment["status"], string> = { TO_PACK: "IN_PROGRESS", SENT: "IN_PROGRESS", DELIVERED: "COMPLETED", RETURNED: "NEEDS_ATTENTION", LOST: "NEEDS_ATTENTION", CANCELLED: "CANCELLED" };
const TYPES: Record<string, string> = { SHIPPING: "Delivery", RESIDENTIAL: "Home", BILLING: "Billing", BUSINESS: "Business" };

export const shipmentStatus = (s: CustomerShipment) => PILL[s.status];

export function ShipmentRow({ s }: { s: CustomerShipment }) {
  return (
    <li className="py-2 flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-slate-800 break-words">{SHIPMENT_STATUS[s.status]}, {s.area}</div>
        <div className="text-slate-500 break-words">{[day(s.requested_at), s.masked_iccid && `SIM ${s.masked_iccid}`, s.courier, s.tracking_number, s.note].filter(Boolean).join(", ")}</div>
      </div>
      <StatusPill status={PILL[s.status]} size="xs" />
    </li>
  );
}

export function SendSim({ addresses, canChange, withCustomer, send }: { addresses: SavedAddress[]; canChange: boolean; withCustomer: boolean; send: Send }) {
  const [open, setOpen] = useState(false);
  if (!canChange) return null;
  return (
    <>
      <button type="button" className={`${lightBtn} self-start`} disabled={!withCustomer} title={withCustomer ? undefined : "Check the customer's identity first"} onClick={() => setOpen(true)}>Send a SIM card</button>
      {open && <SendDialog addresses={addresses} send={send} onClose={() => setOpen(false)} />}
    </>
  );
}

function SendDialog({ addresses, send, onClose }: { addresses: SavedAddress[]; send: Send; onClose: () => void }) {
  const [address, setAddress] = useState((addresses.find((a) => a.address_type === "SHIPPING") ?? addresses[0])?.address_id ?? "");
  // One request, however often it is pressed.
  const [key] = useState(newKey);
  const ask = useMutation({ mutationFn: (reason: string) => send("shipments", { request_key: key, address_id: address, reason }), onSuccess: onClose });
  return (
    <ReasonDialog title="Send a SIM card" subtitle="It is packed on the SIM screen. When it arrives, use New SIM on the line with the number on the card. Nothing is charged." confirmLabel="Ask for it"
      pending={ask.isPending} disabled={!address} onConfirm={(reason) => ask.mutate(reason)} onClose={onClose}>
      {addresses.length ? (
        <Field label="Send it to" hint="Only the area is shown. Ask the customer to say the address.">
          <select aria-label="Address" value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass}>
            {addresses.map((a) => <option key={a.address_id} value={a.address_id}>{TYPES[a.address_type] ?? a.address_type}: {a.area}</option>)}
          </select>
        </Field>
      ) : <p className="text-rose-600">No address is saved for this customer. Add one under Contact details first.</p>}
    </ReasonDialog>
  );
}
