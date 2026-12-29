"use client";

import React from "react";
import { inputClass } from "@/components/admin/primitives";
import { SERVICES, type Allowance } from "./shared";

interface Entry { kind: "NONE" | "AMOUNT" | "UNLIMITED"; amount: string; unit: string; after: string }
export type AllowanceForm = Record<Allowance["service"], Entry>;

const UNITS: Record<Allowance["service"], string[]> = { DATA: ["GB", "MB"], HOTSPOT: ["GB", "MB"], CALLS: ["MINUTES"], TEXTS: ["MESSAGES"] };
const services = Object.keys(SERVICES) as Allowance["service"][];

export function allowanceForm(list: Allowance[] = []): AllowanceForm {
  return Object.fromEntries(services.map((s) => {
    const a = list.find((x) => x.service === s);
    return [s, { kind: !a ? "NONE" : a.unlimited ? "UNLIMITED" : "AMOUNT", amount: a?.amount ? String(a.amount) : "", unit: a?.unit ?? UNITS[s][0], after: a?.after_limit ?? "" }];
  })) as AllowanceForm;
}

/** The list to send, or null while something is missing. */
export function allowanceList(form: AllowanceForm): Allowance[] | null {
  const out: Allowance[] = [];
  for (const s of services) {
    const e = form[s];
    if (e.kind === "NONE") continue;
    if (e.kind === "UNLIMITED") { out.push({ service: s, unlimited: true }); continue; }
    const data = UNITS[s].length > 1;
    if (!/^[1-9]\d{0,11}$/.test(e.amount.trim()) || (data && !e.after)) return null;
    out.push({ service: s, unlimited: false, amount: Number(e.amount), unit: e.unit, ...(data ? { after_limit: e.after } : {}) });
  }
  return out;
}

export function AllowanceFields({ value, onChange }: { value: AllowanceForm; onChange: (v: AllowanceForm) => void }) {
  return (
    <div className="flex flex-col gap-2.5">
      {services.map((s) => {
        const e = value[s];
        const name = SERVICES[s];
        const set = (patch: Partial<Entry>) => onChange({ ...value, [s]: { ...e, ...patch } });
        return (
          <div key={s} className="grid grid-cols-[110px_1fr] gap-2 items-center">
            <span className="font-semibold">{name}</span>
            <div className="flex flex-wrap gap-2">
              <select aria-label={name} value={e.kind} onChange={(x) => set({ kind: x.target.value as Entry["kind"] })} className={`${inputClass} !w-auto`}>
                <option value="NONE">Not included</option>
                <option value="AMOUNT">An amount</option>
                <option value="UNLIMITED">Unlimited</option>
              </select>
              {e.kind === "AMOUNT" && (
                <>
                  <input aria-label={`${name} amount`} inputMode="numeric" value={e.amount} onChange={(x) => set({ amount: x.target.value })} className={`${inputClass} !w-20`} />
                  {UNITS[s].length > 1 ? (
                    <>
                      <select aria-label={`${name} unit`} value={e.unit} onChange={(x) => set({ unit: x.target.value })} className={`${inputClass} !w-auto`}>
                        {UNITS[s].map((u) => <option key={u}>{u}</option>)}
                      </select>
                      <select aria-label={`${name} after the amount`} value={e.after} onChange={(x) => set({ after: x.target.value })} className={`${inputClass} !w-auto`}>
                        <option value="">Then...</option>
                        <option value="SLOWED">Then slowed</option>
                        <option value="STOPS">Then stops</option>
                      </select>
                    </>
                  ) : <span className="self-center">{UNITS[s][0].toLowerCase()}</span>}
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
