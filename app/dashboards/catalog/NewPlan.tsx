"use client";

import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { parseMoney } from "@/lib/admin/money";
import { Field, Modal, ModalActions, inputClass } from "@/components/admin/primitives";
import { CountrySelect, CurrencySelect } from "../CodeFields";
import { AllowanceFields, allowanceForm, allowanceList } from "./AllowanceFields";
import { TYPES, currencyOf, homeOf, priceBody } from "./shared";

/** Real-time for prepaid, on the monthly bill for the rest. */
const charging = (type: string) => (type === "PREPAID" ? "ONLINE" : "OFFLINE");

export function NewPlan({ currency, onDone, onClose }: { currency: string; onDone: (id: string) => void; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: "", type: "PREPAID", currency, country: homeOf(currency), price: "", monthly: true, version: "" });
  const [allow, setAllow] = useState(allowanceForm());
  const amount = parseMoney(f.price, f.currency || "USD");
  const list = allowanceList(allow);
  const problem = !f.name.trim() ? "Give it a name." : !f.country || !f.currency ? "Choose the country and currency."
    : !amount ? "Write the price, for example 20.00." : !f.version.trim() ? "Say which price list it comes from."
    : list === null ? "Finish what the plan includes." : "";

  const save = useMutation({
    mutationFn: async () => {
      const made = await api.post<{ id: string }>("catalogue", "/v1/products", {
        product_name: f.name.trim(), product_type: f.type, charging_model: charging(f.type), charge_structure: f.monthly ? "RECURRING" : "ONE_TIME",
        currency_code: f.currency, tax_category: "STANDARD", country_code: f.country, jurisdiction_code: f.country, catalog_version_id: f.version.trim(),
      });
      // The plan exists from here on: a later failure must not make it twice.
      const failed: string[] = [];
      await api.post("catalogue", "/v1/price-rules", priceBody(made.id, amount!, f.currency, f.country, f.monthly)).catch((e) => failed.push(`the price (${errMessage(e, "not saved")})`));
      if (list!.length) await api.put("catalogue", `/v1/products/${made.id}/allowances`, { allowances: list }).catch((e) => failed.push(`what it includes (${errMessage(e, "not saved")})`));
      return { id: made.id, failed };
    },
    onSuccess: ({ id, failed }) => {
      if (failed.length) toast.error(`The plan is saved, but not ${failed.join(" and ")}. Add it on the plan's page.`);
      else toast.success("Plan saved as a draft");
      qc.invalidateQueries({ queryKey: ["catalog"] });
      onDone(id);
    },
    onError: (e) => toast.error(errMessage(e, "The plan could not be saved")),
  });

  return (
    <Modal title="New plan or add-on" subtitle="It is saved as a draft. Nobody can buy it until every step on its page is done." onClose={onClose} width="w-[560px]"
      footer={<ModalActions onCancel={onClose} onConfirm={() => save.mutate()} confirmLabel="Save draft" pendingLabel="Saving..." pending={save.isPending} disabled={!!problem} />}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Name customers see">
          <input aria-label="Name" value={f.name} maxLength={200} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Type">
          <select aria-label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className={inputClass}>
            {["PREPAID", "POSTPAID", "ADDON"].map((t) => <option key={t} value={t}>{TYPES[t]}</option>)}
          </select>
        </Field>
        <Field label="Country">
          <CountrySelect value={f.country} onChange={(v) => setF({ ...f, country: v, currency: currencyOf(v) || f.currency })} className={inputClass} />
        </Field>
        <Field label="Currency">
          <CurrencySelect value={f.currency} onChange={(v) => setF({ ...f, currency: v })} className={inputClass} />
        </Field>
        <Field label="Price before tax">
          <input aria-label="Price" inputMode="decimal" placeholder="20.00" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Charged">
          <select aria-label="Charged" value={f.monthly ? "M" : "O"} onChange={(e) => setF({ ...f, monthly: e.target.value === "M" })} className={inputClass}>
            <option value="M">Every month</option>
            <option value="O">Once</option>
          </select>
        </Field>
      </div>
      <Field label="Price list" hint="The approved price list this plan comes from, for example its date. Every order keeps it as proof of the price.">
        <input aria-label="Price list" value={f.version} maxLength={100} onChange={(e) => setF({ ...f, version: e.target.value })} className={inputClass} />
      </Field>
      <div className="flex flex-col gap-2">
        <span className="font-semibold">What it includes</span>
        <AllowanceFields value={allow} onChange={setAllow} />
      </div>
      {problem && <p className="text-slate-500">{problem}</p>}
    </Modal>
  );
}
