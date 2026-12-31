"use client";

/**
 * Adds a customer with everything needed before service starts. The name and
 * contact details go to the personal data vault and are not shown again in full.
 */

import React, { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { consentBody, nothingSaid, proofMissing, type ConsentTerms } from "@/lib/admin/consent";
import { Notice } from "@/components/admin/revenue/shared";
import { Field, Modal, ModalActions, inputClass } from "@/components/admin/primitives";
import { JurisdictionSelect } from "./CodeFields";
import { AddressFields, NUMBER_HINT, addressReady, cleanNumber, noAddress, sendCode, type Postal } from "./ContactDetails";
import { ConsentFields } from "./Consent";
import { FoundList, findCustomers, type Found } from "./CustomerSearch";
import { NameFields, nameFor, nameReady, noName } from "./CustomerName";

const SERVICES: Record<string, string> = { POSTPAID_MOBILE: "Mobile, billed monthly", PREPAID_MOBILE: "Mobile, prepaid", IOT_CONNECTIVITY: "Devices (IoT)" };

/** Tax follows the address: the state in the US, the country elsewhere. */
const taxPlace = (a: Postal) => (a.country_code === "US" ? (/^[a-z]{2}$/i.test(a.state.trim()) ? `US-${a.state.trim().toUpperCase()}` : "") : a.country_code);

export function NewCustomer({ onClose, onAdded }: { onClose: () => void; onAdded: (id: string) => void }) {
  const [person, setPerson] = useState(true);
  const [name, setName] = useState(noName);
  const [email, setEmail] = useState("");
  const [number, setNumber] = useState("");
  const [address, setAddress] = useState(noAddress);
  const [segment, setSegment] = useState("");
  const [tax, setTax] = useState("");
  const [said, setSaid] = useState(nothingSaid);
  // Read once per form: what is recorded is the version that was on the screen.
  const terms = useQuery({ queryKey: ["customers", "consent-terms"], queryFn: () => api.get<ConsentTerms>("customer", "/v1/consent-terms"), staleTime: Infinity, gcTime: 0 });
  const documents = Object.keys(terms.data?.documents ?? {});
  // The party saved by a try whose second step failed, so another try does not
  // store the same person twice. Any change to it makes a new one.
  const saved = useRef<{ from: string; id: string } | null>(null);

  const jurisdiction = tax || taxPlace(address);
  const mobile = cleanNumber(number);
  const badEmail = !!email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const badNumber = !!mobile && !/^\+[1-9]\d{7,14}$/.test(mobile);
  const ready = nameReady(person, name) && addressReady(address) && !!segment && !!jurisdiction && !badEmail && !badNumber
    && !terms.isLoading && documents.every((d) => said.said[d]) && !proofMissing(said);

  const add = useMutation({
    mutationFn: async () => {
      const party = { party_type: person ? "INDIVIDUAL" : "BUSINESS", ...nameFor(person, name), jurisdiction_code: jurisdiction };
      const from = JSON.stringify(party);
      if (saved.current?.from !== from) {
        saved.current = { from, id: (await api.post<{ party_id: string }>("customer", "/v1/parties", party)).party_id };
      }
      const { id } = await api.post<{ id: string }>("customer", "/v1/customers", {
        party_id: saved.current.id, customer_type: person ? "RETAIL" : "ENTERPRISE", segment,
      });

      // The customer exists from here on: what fails now is named, not undone.
      const base = `/v1/customers/${id}`;
      const missing: string[] = [];
      const attempt = async (what: string, run: () => Promise<unknown>) => {
        try { await run(); } catch (e) { missing.push(`${what}: ${errMessage(e, "it could not be saved")}`); }
      };
      await attempt("Address not saved", () => api.post("customer", `${base}/addresses`, { address_type: "BILLING", ...address }));
      if (mobile) await attempt("Mobile not saved", () => api.post("customer", `${base}/contact-methods`, { contact_type: "MOBILE", value: mobile }));
      if (email.trim()) {
        let method = "";
        await attempt("Email not saved", async () => {
          method = (await api.post<{ contact_method_id: string }>("customer", `${base}/contact-methods`, { contact_type: "EMAIL", value: email.trim() })).contact_method_id;
        });
        if (method) await attempt("Code not emailed", () => sendCode(base, method));
      }
      const consent = consentBody(said, terms.data);
      if (consent) await attempt("Consent not recorded", () => api.post("customer", `${base}/consents`, consent));
      return { id, missing };
    },
    onSuccess: ({ id, missing }) => {
      if (missing.length) toast.warning(`Customer added, but finish it on the customer's record. ${missing.join(". ")}`, { duration: 20000 });
      else toast.success(email.trim() ? "Customer added. A code was emailed: confirm it under Contact details." : "Customer added");
      onAdded(id);
    },
    onError: (e) => toast.error(errMessage(e, "The customer could not be added.")),
  });

  // Is this customer already here? Asked again when what identifies them changes.
  const who = JSON.stringify([email.trim(), mobile, email.trim() || mobile ? "" : nameFor(person, name)]);
  const [checked, setChecked] = useState<{ who: string; found: Found[]; failed: boolean } | null>(null);
  const known = checked?.who === who ? checked : null;
  const check = useMutation({
    mutationFn: async () => {
      const by: [string, string][] = [];
      if (email.trim()) by.push(["EMAIL", email.trim()]);
      if (mobile) by.push(["PHONE", mobile]);
      if (!by.length) by.push(["NAME", person ? `${name.first_name.trim()} ${name.last_name.trim()}` : name.legal_name.trim()]);
      const all = (await Promise.all(by.map(([kind, value]) => findCustomers(kind, value)))).flatMap((r) => r.customers);
      return all.filter((c, i) => all.findIndex((x) => x.id === c.id) === i);
    },
    onSuccess: (found) => { setChecked({ who, found, failed: false }); if (!found.length) add.mutate(); },
    onError: () => setChecked({ who, found: [], failed: true }),
  });

  return (
    <Modal title="New customer" subtitle="Only part of these details is shown after you save." onClose={onClose}
      footer={<ModalActions onCancel={onClose} onConfirm={() => (known ? add.mutate() : check.mutate())} confirmLabel={known && (known.failed || known.found.length > 0) ? "Add anyway" : "Add customer"} pending={check.isPending || add.isPending} disabled={!ready} />}>
      <div role="radiogroup" aria-label="Kind of customer" className="flex gap-5">
        {([[true, "Person"], [false, "Company"]] as const).map(([v, label]) => (
          <label key={label} className="flex items-center gap-2 font-semibold cursor-pointer">
            <input type="radio" name="kind" checked={person === v} onChange={() => setPerson(v)} />{label}
          </label>
        ))}
      </div>
      <NameFields person={person} value={name} onChange={setName} />
      <Field label="Email (optional)" hint={badEmail ? <span className="text-rose-700">This is not a full email address.</span> : "Bills go here once the customer confirms it. Add it now: it cannot be added after the customer is activated."}>
        <input aria-label="Email" type="email" autoComplete="off" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
      </Field>
      <Field label="Contact number (optional)" hint={badNumber ? <span className="text-rose-700">{NUMBER_HINT}</span> : NUMBER_HINT}>
        <input aria-label="Contact number" type="tel" autoComplete="off" maxLength={30} value={number} onChange={(e) => setNumber(e.target.value)} className={inputClass} />
      </Field>
      <h3 className="text-slate-800 font-bold text-sm border-t border-slate-100 pt-4">Billing address</h3>
      <AddressFields value={address} onChange={setAddress} />
      <h3 className="text-slate-800 font-bold text-sm border-t border-slate-100 pt-4">Service</h3>
      <Field label="Kind of service">
        <select aria-label="Kind of service" value={segment} onChange={(e) => setSegment(e.target.value)} className={inputClass}>
          <option value="">Choose</option>
          {Object.entries(SERVICES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      <Field label="Tax location" hint="Filled in from the address. Change it only if tax is due somewhere else.">
        <JurisdictionSelect value={jurisdiction} onChange={setTax} placeholder="From the address" className={inputClass} />
      </Field>
      <h3 className="text-slate-800 font-bold text-sm border-t border-slate-100 pt-4">What the customer agreed to</h3>
      {terms.isLoading && <p className="text-slate-500">Loading the terms…</p>}
      {terms.isError && <Notice>The brand&apos;s terms could not be read. You can add the customer now and record the agreement later, under Consent on their record.</Notice>}
      {terms.data && !documents.length && <Notice>This brand has no approved terms in use, so no agreement can be recorded. Add them under Brand Setup, then record it under Consent on the customer&apos;s record.</Notice>}
      <ConsentFields terms={terms.data} documents={documents} value={said} onChange={setSaid} />
      {known?.failed && <Notice>It could not be checked whether this customer is already here. Search for them first, or add them anyway.</Notice>}
      {!!known?.found.length && (
        <>
          <Notice>{known.found.length === 1 ? "A customer with these details is" : "Customers with these details are"} already here. Open the right one, or add a new one anyway.</Notice>
          <FoundList customers={known.found} onOpen={onAdded} />
        </>
      )}
    </Modal>
  );
}
