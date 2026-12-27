"use client";

// Account security for one billing account (D08): the SIM-change lock and the
// port-out lock of each line, the transfer PIN, and the requests held for the
// line. Both locks are free, separate and off until the customer asks for them;
// every change needs the customer's instruction written as the reason.

import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { ENVELOPE, errMessage, listOf } from "@/lib/admin/envelope";

const REQUEST_KINDS: Record<string, string> = {
  PORT_OUT: "Port-out",
  SIM_CHANGE: "SIM change",
  LINE_CANCELLATION: "Cancellation",
};

interface Lock {
  locked: boolean;
  changed_at: string | null;
  changed_by: string;
  reason: string;
}

interface Protection {
  protection_id: string;
  account_id: string;
  msisdn: string;
  pin_set: boolean;
  pin_set_at: string | null;
  port_out_lock: Lock;
  sim_change_lock: Lock;
  status: string;
  version: number;
}

interface HeldRequest {
  request_id: string;
  request_type: string;
  protection_id: string;
  msisdn: string;
  reason: string;
  created_at: string;
}

type LockKey = "sim_change_lock" | "port_out_lock";

const LOCKS: { key: LockKey; label: string; help: string }[] = [
  {
    key: "sim_change_lock",
    label: "SIM change lock",
    help: "While on, no SIM swap, eSIM replacement or device transfer can be made on this line.",
  },
  {
    key: "port_out_lock",
    label: "Port-out lock",
    help: "While on, another carrier's request to move this number away is refused.",
  },
];

const input =
  "w-full bg-white border border-slate-300 rounded px-2 py-1.5 outline-none focus:border-sky-500 text-[10px]";
const darkBtn =
  "px-2.5 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded font-bold text-[10px] cursor-pointer";
const lightBtn =
  "px-2 py-1 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-slate-700 rounded font-bold text-[10px] cursor-pointer";

function when(at: string | null): string {
  return at ? new Date(at).toLocaleString() : "";
}

function maskNumber(msisdn: string): string {
  return msisdn.length > 4 ? `***-***-${msisdn.slice(-4)}` : msisdn;
}

const HELD_KEY = ["protection-requests", "open"];

// Held requests are re-read every minute: a lawful port-out must not wait.
function useHeldRequests() {
  return useQuery({
    queryKey: HELD_KEY,
    queryFn: async () =>
      listOf<HeldRequest>(
        await api.get("customer", "/v1/protection-requests?review_status=OPEN&page_size=200"),
        ENVELOPE.lineProtection,
      ),
    refetchInterval: 60_000,
  });
}

function heldFor(createdAt: string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} days`;
}

/**
 * Every SIM change, port-out and cancellation request held for an agent in this tenant,
 * oldest first, so none waits unseen until someone opens that customer.
 */
export function HeldRequestsQueue({ onOpenCustomer }: { onOpenCustomer: (customerId: string) => void }) {
  const heldQ = useHeldRequests();
  const open = useMutation({
    mutationFn: async (protectionId: string) => {
      const line = await api.get<{ account_id: string }>("customer", `/v1/line-protections/${protectionId}`);
      const account = await api.get<{ customer_id: string }>("customer", `/v1/accounts/${line.account_id}`);
      return account.customer_id;
    },
    onSuccess: (customerId) => onOpenCustomer(customerId),
    onError: (e) => toast.error(errMessage(e, "Could not find the customer for this line.")),
  });

  if (heldQ.isLoading) return null;
  if (heldQ.isError) {
    return (
      <div className="self-stretch bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-700">
        Could not read the held requests: {errMessage(heldQ.error, "unknown error")}
      </div>
    );
  }
  const held = [...(heldQ.data ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (held.length === 0) return null;

  return (
    <div className="self-stretch bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col gap-2">
      <span className="font-bold text-amber-900 text-sm">
        {held.length} held {held.length === 1 ? "request is" : "requests are"} waiting for an agent
      </span>
      <p className="text-[10px] text-amber-800">
        Check each one with the customer. A lawful port-out must not be kept waiting.
      </p>
      {held.map((h) => (
        <HeldRow
          key={h.request_id}
          request={h}
          showNumber
          extra={
            h.protection_id ? (
              <button onClick={() => open.mutate(h.protection_id)} disabled={open.isPending} className={lightBtn}>
                Open customer
              </button>
            ) : null
          }
        />
      ))}
    </div>
  );
}

export function LineProtectionPanel({ accountId }: { accountId: string }) {
  const qc = useQueryClient();
  const linesKey = ["line-protections", accountId];

  const linesQ = useQuery({
    queryKey: linesKey,
    queryFn: async () =>
      listOf<Protection>(await api.get("customer", `/v1/accounts/${accountId}/line-protections`), ENVELOPE.lineProtection),
  });
  // The held queue is per tenant; each line shows its own entries.
  const heldQ = useHeldRequests();

  const [msisdn, setMsisdn] = useState("");
  const [pin, setPin] = useState("");
  const addLine = useMutation({
    mutationFn: () =>
      api.post("customer", `/v1/accounts/${accountId}/line-protections`, {
        msisdn: msisdn.trim(),
        ...(pin.trim() ? { pin: pin.trim() } : {}),
      }),
    onSuccess: () => {
      toast.success("Line added. Both locks are off until the customer asks for them.");
      setMsisdn("");
      setPin("");
      qc.invalidateQueries({ queryKey: linesKey });
    },
    onError: (e) => toast.error(errMessage(e, "Could not add the line.")),
  });

  const lines = linesQ.data ?? [];
  const held = heldQ.data ?? [];

  return (
    <div className="flex flex-col gap-2 border-t border-slate-100 pt-2">
      <span className="font-bold text-slate-700 text-[10px]">Account security</span>
      {linesQ.isLoading ? (
        <div className="text-slate-400 italic text-[10px]">Loading lines...</div>
      ) : linesQ.isError ? (
        <p className="text-[10px] text-rose-600">{errMessage(linesQ.error, "Could not read the lines.")}</p>
      ) : lines.length === 0 ? (
        <p className="text-[10px] text-slate-500">No line registered for SIM change and port-out protection.</p>
      ) : (
        lines.map((p) => (
          <LineCard
            key={p.protection_id}
            line={p}
            held={held.filter((h) => h.protection_id === p.protection_id || h.msisdn === p.msisdn)}
            onChanged={() => qc.invalidateQueries({ queryKey: linesKey })}
          />
        ))
      )}
      <div className="flex flex-col gap-1.5">
        <div className="flex gap-1.5">
          <input
            value={msisdn}
            onChange={(e) => setMsisdn(e.target.value)}
            placeholder="Line number (10 digits)"
            inputMode="numeric"
            className={`${input} font-mono`}
          />
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Transfer PIN (optional)"
            inputMode="numeric"
            type="password"
            autoComplete="new-password"
            className={`${input} font-mono`}
          />
        </div>
        <button
          onClick={() => addLine.mutate()}
          disabled={addLine.isPending || !msisdn.trim()}
          className={`${darkBtn} self-start`}
        >
          Add line
        </button>
        <p className="text-[9px] text-slate-400">
          A line with no transfer PIN has every port-out held for an agent until a PIN is set.
        </p>
      </div>
    </div>
  );
}

function LineCard({ line, held, onChanged }: { line: Protection; held: HeldRequest[]; onChanged: () => void }) {
  const [editing, setEditing] = useState<LockKey | "pin" | null>(null);
  const [reason, setReason] = useState("");
  const [newPin, setNewPin] = useState("");

  const close = () => {
    setEditing(null);
    setReason("");
    setNewPin("");
  };

  const change = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.patch("customer", `/v1/line-protections/${line.protection_id}`, { version: line.version, ...body }),
    onSuccess: () => {
      toast.success("Saved.");
      close();
      onChanged();
    },
    onError: (e) => {
      toast.error(errMessage(e, "Could not save the change."));
      onChanged();
    },
  });

  return (
    <div className="bg-slate-50 rounded border border-slate-200 p-2 flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-bold text-slate-800" title={line.msisdn}>
          {maskNumber(line.msisdn)}
        </span>
        <span className="text-[9px] text-slate-500">
          {line.pin_set ? `PIN set ${when(line.pin_set_at)}` : "No transfer PIN"}
        </span>
      </div>

      {LOCKS.map(({ key, label, help }) => {
        const lock = line[key];
        return (
          <div key={key} className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-700" title={help}>
                {label}:{" "}
                <span className={lock.locked ? "font-bold text-emerald-700" : "font-bold text-slate-500"}>
                  {lock.locked ? "On" : "Off"}
                </span>
              </span>
              {editing !== key && (
                <button onClick={() => { close(); setEditing(key); }} className={lightBtn}>
                  {lock.locked ? "Turn off" : "Turn on"}
                </button>
              )}
            </div>
            {lock.changed_at && (
              <span className="text-[9px] text-slate-400">
                {when(lock.changed_at)} by {lock.changed_by}: {lock.reason}
              </span>
            )}
            {editing === key && (
              <div className="flex flex-col gap-1">
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Customer's instruction and how you verified them"
                  className={input}
                />
                <div className="flex gap-1.5">
                  <button
                    onClick={() => change.mutate({ [key]: { locked: !lock.locked, reason: reason.trim() } })}
                    disabled={change.isPending || !reason.trim()}
                    className={darkBtn}
                  >
                    {lock.locked ? `Turn off ${label.toLowerCase()}` : `Turn on ${label.toLowerCase()}`}
                  </button>
                  <button onClick={close} className={lightBtn}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {editing === "pin" ? (
        <div className="flex gap-1.5">
          <input
            value={newPin}
            onChange={(e) => setNewPin(e.target.value)}
            placeholder="New transfer PIN (4 to 15 digits)"
            inputMode="numeric"
            type="password"
            autoComplete="new-password"
            className={`${input} font-mono`}
          />
          <button
            onClick={() => change.mutate({ pin: newPin.trim() })}
            disabled={change.isPending || !newPin.trim()}
            className={darkBtn}
          >
            Save
          </button>
          <button onClick={close} className={lightBtn}>
            Cancel
          </button>
        </div>
      ) : (
        <button onClick={() => { close(); setEditing("pin"); }} className={`${lightBtn} self-start`}>
          {line.pin_set ? "Change transfer PIN" : "Set transfer PIN"}
        </button>
      )}

      {held.map((h) => (
        <HeldRow key={h.request_id} request={h} />
      ))}
    </div>
  );
}

function HeldRow({
  request,
  showNumber = false,
  extra,
}: {
  request: HeldRequest;
  showNumber?: boolean;
  extra?: React.ReactNode;
}) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const resolve = useMutation({
    mutationFn: () => api.post("customer", `/v1/protection-requests/${request.request_id}/resolve`, { note: note.trim() }),
    onSuccess: () => {
      toast.success("Held request closed.");
      qc.invalidateQueries({ queryKey: HELD_KEY });
    },
    onError: (e) => toast.error(errMessage(e, "Could not close the held request.")),
  });
  const kind = REQUEST_KINDS[request.request_type] ?? request.request_type;

  return (
    <div className="bg-amber-50 border border-amber-200 rounded p-1.5 flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-amber-800 font-bold">
          {kind} request{showNumber ? ` for ${request.msisdn}` : ""}, waiting {heldFor(request.created_at)}
        </span>
        {extra}
      </div>
      <span className="text-[9px] text-amber-700">{request.reason}</span>
      <div className="flex gap-1.5">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What you checked and decided"
          className={input}
        />
        <button onClick={() => resolve.mutate()} disabled={resolve.isPending || !note.trim()} className={darkBtn}>
          Close
        </button>
      </div>
    </div>
  );
}
