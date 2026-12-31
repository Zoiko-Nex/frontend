"use client";

/**
 * A phone customer's email, numbers and addresses, on the customer's record.
 * The details are in the personal data vault: this screen sends one once and
 * only ever reads back a masked hint.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { Field, Modal, ModalActions, inputClass, inputMonoClass } from "@/components/admin/primitives";
import { CountrySelect } from "./CodeFields";

interface Kept {
  status: "ACTIVE" | "REPLACED" | "ERASED";
  ended_at?: string;
  version: number;
}

interface Method extends Kept {
  contact_method_id: string;
  contact_type: string;
  masked_value: string;
  is_verified: boolean;
}

interface Address extends Kept {
  address_id: string;
  address_type: string;
  country_code: string;
  state?: string;
  postal_code?: string;
}

type Open =
  | { form: "method"; type: string; old?: Method }
  | { form: "address"; type: string; old?: Address }
  | { form: "code"; method: Method; sent: boolean };

const PHONES: Record<string, string> = { MOBILE: "Mobile", PHONE: "Landline", WHATSAPP: "WhatsApp" };
const METHODS: Record<string, string> = { EMAIL: "Email", ...PHONES };
const ADDRESSES: Record<string, string> = { BILLING: "Billing", RESIDENTIAL: "Home", SHIPPING: "Delivery", BUSINESS: "Business" };

export const cleanNumber = (typed: string) => typed.replace(/[\s().-]/g, "");

export const NUMBER_HINT = "Start with + and the country code, such as +1 for the US.";

const button = "px-2 py-1 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-slate-700 rounded font-bold text-[10px] cursor-pointer";

const fail = (fallback: string) => (e: unknown) => toast.error(errMessage(e, fallback));

const place = (a: Address) => [a.state, a.postal_code, a.country_code].filter(Boolean).join(", ");

export function ContactDetails({ customerId, lifecycleStatus }: { customerId: string; lifecycleStatus: string | undefined }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<Open | null>(null);
  const base = `/v1/customers/${customerId}`;
  const key = ["customers", "contact-details", customerId];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<{ contact_methods: Method[] | null; addresses: Address[] | null }>("customer", `${base}/contact-details`),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: key });

  const all = { methods: q.data?.contact_methods ?? [], addresses: q.data?.addresses ?? [] };
  const methods = all.methods.filter((m) => m.status === "ACTIVE");
  const addresses = all.addresses.filter((a) => a.status === "ACTIVE");
  const earlier = [
    ...all.methods.filter((m) => m.status !== "ACTIVE").map((m) => ({ id: m.contact_method_id, label: METHODS[m.contact_type], text: m.masked_value, kept: m as Kept })),
    ...all.addresses.filter((a) => a.status !== "ACTIVE").map((a) => ({ id: a.address_id, label: ADDRESSES[a.address_type], text: place(a), kept: a as Kept })),
  ];
  const email = methods.find((m) => m.contact_type === "EMAIL");
  // The backend refuses these changes too (NOTICE_REQUIRED).
  const hasService = lifecycleStatus === "ACTIVE" || lifecycleStatus === "SUSPENDED";
  const free = (kinds: Record<string, string>, used: string[]) => Object.keys(kinds).filter((k) => !used.includes(k));
  const freePhone = free(PHONES, methods.map((m) => m.contact_type))[0];
  const freeAddress = free(ADDRESSES, addresses.map((a) => a.address_type))[0];

  return (
    <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 flex flex-col gap-2.5">
      <span className="font-bold text-slate-700 text-xs">Contact details</span>
      {q.isLoading ? (
        <p className="text-[10px] text-slate-400">Loading…</p>
      ) : q.error ? (
        <div className="flex flex-col gap-1.5 items-start">
          <p role="alert" className="text-[10px] text-rose-700">{errMessage(q.error, "The contact details could not be loaded.")}</p>
          <button className={button} onClick={() => void q.refetch()}>Try again</button>
        </div>
      ) : (
        <>
          {!email?.is_verified && (
            <p className="text-[10px] text-amber-800 leading-relaxed">
              {email ? "The email is not confirmed yet." : "There is no email yet."} Bills and other emails are not sent until one is confirmed.
            </p>
          )}
          {methods.map((m) => (
            <Row key={m.contact_method_id} label={METHODS[m.contact_type] ?? m.contact_type} text={m.masked_value}
              tag={m.contact_type === "EMAIL" ? (m.is_verified ? "Confirmed" : "Not confirmed") : undefined} good={m.is_verified}>
              {m.contact_type === "EMAIL" && !m.is_verified && (
                <button className={button} onClick={() => setOpen({ form: "code", method: m, sent: false })}>Confirm</button>
              )}
              {!hasService && <button className={button} aria-label={`Change ${METHODS[m.contact_type]}`} onClick={() => setOpen({ form: "method", type: m.contact_type, old: m })}>Change</button>}
            </Row>
          ))}
          {addresses.map((a) => (
            <Row key={a.address_id} label={`${ADDRESSES[a.address_type] ?? a.address_type} address`} text={place(a)}>
              {!hasService && <button className={button} aria-label={`Change ${ADDRESSES[a.address_type]} address`} onClick={() => setOpen({ form: "address", type: a.address_type, old: a })}>Change</button>}
            </Row>
          ))}
          {hasService ? (
            <p className="text-[10px] text-slate-500 leading-relaxed">
              This customer has service, so details cannot be added or changed here yet. US rules require telling the customer at once, and that notice is not available yet.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {!email && <button className={button} onClick={() => setOpen({ form: "method", type: "EMAIL" })}>Add email</button>}
              {freePhone && <button className={button} onClick={() => setOpen({ form: "method", type: freePhone })}>Add number</button>}
              {freeAddress && <button className={button} onClick={() => setOpen({ form: "address", type: freeAddress })}>Add address</button>}
            </div>
          )}
          {earlier.length > 0 && (
            <details className="text-[10px] text-slate-500">
              <summary className="cursor-pointer font-semibold">Earlier details ({earlier.length})</summary>
              <ul className="mt-1.5 flex flex-col gap-1">
                {earlier.map((x) => (
                  <li key={x.id}>
                    {x.kept.status === "ERASED" ? `${x.label}: erased` : `${x.label}: ${x.text}, replaced`}
                    {x.kept.ended_at ? ` ${new Date(x.kept.ended_at).toLocaleDateString()}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {open?.form === "method" && (
        <MethodForm base={base} type={open.type} old={open.old} types={free(PHONES, methods.map((m) => m.contact_type))} refresh={refresh}
          onClose={() => setOpen(null)} onCode={(method, sent) => setOpen({ form: "code", method, sent })} />
      )}
      {open?.form === "address" && (
        <AddressForm base={base} type={open.type} old={open.old} types={free(ADDRESSES, addresses.map((a) => a.address_type))}
          country={open.old?.country_code ?? addresses[0]?.country_code ?? ""} refresh={refresh} onClose={() => setOpen(null)} />
      )}
      {open?.form === "code" && <CodeForm base={base} method={open.method} alreadySent={open.sent} refresh={refresh} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Row({ label, text, tag, good, children }: { label: string; text: string; tag?: string; good?: boolean; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-lg border border-slate-200 p-2.5 flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="text-[10px] text-slate-500">
          {label}
          {tag && <span className={`ml-1.5 font-bold ${good ? "text-emerald-700" : "text-amber-700"}`}>{tag}</span>}
        </div>
        <div className="text-slate-800 font-semibold text-[11px] break-all">{text}</div>
      </div>
      <div className="flex gap-1.5">{children}</div>
    </div>
  );
}

export const sendCode = (base: string, id: string) => api.post("customer", `${base}/contact-methods/${id}/send-code`, {});

function MethodForm({ base, type: first, types, old, refresh, onClose, onCode }: {
  base: string;
  type: string;
  types: string[];
  old?: Method;
  refresh: () => void;
  onClose: () => void;
  onCode: (m: Method, sent: boolean) => void;
}) {
  const [type, setType] = useState(first);
  const [value, setValue] = useState("");
  const isEmail = type === "EMAIL";
  const save = useMutation({
    mutationFn: async () => {
      const m = await api.post<Method>("customer", old ? `${base}/contact-methods/${old.contact_method_id}/replace` : `${base}/contact-methods`, {
        contact_type: type,
        value: isEmail ? value.trim() : cleanNumber(value),
        ...(old ? { version: old.version } : {}),
      });
      if (!isEmail) return { m, sent: false };
      // The address is saved even when its code cannot be sent: say so and let them send again.
      const sent = await sendCode(base, m.contact_method_id).then(() => true, (e) => { fail("The code could not be emailed.")(e); return false; });
      return { m, sent };
    },
    onSuccess: ({ m, sent }) => {
      toast.success("Saved");
      if (isEmail) onCode(m, sent);
      else onClose();
    },
    onError: fail("The detail could not be saved."),
    onSettled: refresh,
  });
  const what = isEmail ? "email" : "number";
  return (
    <Modal title={old ? `Change the ${what}` : `Add ${isEmail ? "an email" : "a number"}`} subtitle={old && `Replaces ${old.masked_value}`} onClose={onClose}
      footer={<ModalActions onCancel={onClose} onConfirm={() => save.mutate()} confirmLabel={isEmail ? "Save and email a code" : "Save"} pending={save.isPending} disabled={!value.trim()} />}>
      {!isEmail && !old && (
        <Field label="Kind">
          <select aria-label="Kind" value={type} onChange={(e) => setType(e.target.value)} className={inputClass}>
            {types.map((t) => <option key={t} value={t}>{PHONES[t]}</option>)}
          </select>
        </Field>
      )}
      <Field label={METHODS[type]} hint={isEmail ? "The customer gets a code there. Ask them for it to confirm the address." : NUMBER_HINT}>
        <input aria-label={METHODS[type]} type={isEmail ? "email" : "tel"} autoComplete="off" maxLength={254} value={value} onChange={(e) => setValue(e.target.value)} className={inputClass} />
      </Field>
      <p className="text-slate-500">Check it with the customer before you save. Afterwards only part of it is shown.</p>
    </Modal>
  );
}

function CodeForm({ base, method, alreadySent, refresh, onClose }: { base: string; method: Method; alreadySent: boolean; refresh: () => void; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(alreadySent);
  const send = useMutation({
    mutationFn: () => sendCode(base, method.contact_method_id),
    onSuccess: () => { setSent(true); setCode(""); toast.success("Code sent"); },
    onError: fail("The code could not be emailed."),
  });
  const confirm = useMutation({
    mutationFn: () => api.post("customer", `${base}/contact-methods/${method.contact_method_id}/verify`, { code: code.trim() }),
    onSuccess: () => { toast.success("Email confirmed"); refresh(); onClose(); },
    onError: (e) => { setCode(""); fail("The code could not be checked.")(e); },
  });
  return (
    <Modal title="Confirm the email" subtitle={method.masked_value} onClose={onClose}
      footer={<ModalActions onCancel={onClose} onConfirm={() => confirm.mutate()} confirmLabel="Confirm" pending={confirm.isPending} disabled={!code.trim()} />}>
      <p>{sent ? "A code was emailed to the customer. Ask them to read it to you. It works for 15 minutes." : "Email the customer a code, then ask them to read it to you. If they already have one from the last 15 minutes, type it below."}</p>
      <button className={`${button} w-fit`} disabled={send.isPending} onClick={() => send.mutate()}>{send.isPending ? "Sending…" : sent ? "Send a new code" : "Email a code"}</button>
      <Field label="Code from the customer">
        <input aria-label="Code from the customer" inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} className={`${inputMonoClass} max-w-[160px]`} />
      </Field>
    </Modal>
  );
}

export interface Postal {
  address_line_1: string;
  address_line_2: string;
  city: string;
  state: string;
  postal_code: string;
  country_code: string;
}

export const noAddress: Postal = { address_line_1: "", address_line_2: "", city: "", state: "", postal_code: "", country_code: "" };

/** What the backend asks for: a US address needs its state and ZIP code. */
export const addressReady = (a: Postal) =>
  !!(a.address_line_1.trim() && a.city.trim() && a.country_code) &&
  (a.country_code !== "US" || (/^[a-z]{2}$/i.test(a.state.trim()) && /^\d{5}(-\d{4})?$/.test(a.postal_code.trim())));

export function AddressFields({ value: a, onChange }: { value: Postal; onChange: (a: Postal) => void }) {
  const us = a.country_code === "US";
  const text = (key: keyof Postal, label: string, maxLength: number) => (
    <Field label={label}>
      <input aria-label={label} autoComplete="off" maxLength={maxLength} value={a[key]} onChange={(e) => onChange({ ...a, [key]: e.target.value })} className={inputClass} />
    </Field>
  );
  return (
    <>
      <Field label="Country"><CountrySelect value={a.country_code} onChange={(country_code) => onChange({ ...a, country_code })} placeholder="Choose" className={inputClass} /></Field>
      {text("address_line_1", "Street and number", 200)}
      {text("address_line_2", "Apartment or unit (optional)", 200)}
      {text("city", "City", 100)}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {text("state", us ? "State (two letters)" : "State or region (optional)", us ? 2 : 100)}
        {text("postal_code", us ? "ZIP code" : "Postal code (optional)", 20)}
      </div>
    </>
  );
}

function AddressForm({ base, type: first, types, old, country, refresh, onClose }: {
  base: string;
  type: string;
  types: string[];
  old?: Address;
  country: string;
  refresh: () => void;
  onClose: () => void;
}) {
  const [type, setType] = useState(first);
  const [a, setA] = useState<Postal>({ ...noAddress, country_code: country });
  const save = useMutation({
    mutationFn: () => api.post("customer", old ? `${base}/addresses/${old.address_id}/replace` : `${base}/addresses`, { address_type: type, ...a, ...(old ? { version: old.version } : {}) }),
    onSuccess: () => { toast.success("Saved"); onClose(); },
    onError: fail("The address could not be saved."),
    onSettled: refresh,
  });
  return (
    <Modal title={old ? `Change the ${ADDRESSES[old.address_type].toLowerCase()} address` : "Add an address"} subtitle={old && `Replaces the one in ${place(old)}. Write the whole new address.`} onClose={onClose}
      footer={<ModalActions onCancel={onClose} onConfirm={() => save.mutate()} confirmLabel="Save" pending={save.isPending} disabled={!addressReady(a)} />}>
      {!old && (
        <Field label="Kind">
          <select aria-label="Kind" value={type} onChange={(e) => setType(e.target.value)} className={inputClass}>
            {types.map((t) => <option key={t} value={t}>{ADDRESSES[t]}</option>)}
          </select>
        </Field>
      )}
      <AddressFields value={a} onChange={setA} />
    </Modal>
  );
}
