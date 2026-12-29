"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { ENVELOPE, listOf, shortId } from "@/lib/admin/envelope";
import { today } from "@/lib/admin/dates";
import { Field } from "@/components/admin/primitives";
import { useRevenue } from "./context";

interface Plan { id: string; product_name: string; status?: string }

export function usePlans() {
  const { client, tenant } = useRevenue();
  return useQuery({
    queryKey: ["revenue", tenant, "plans"],
    queryFn: async () => listOf<Plan>(await client.get("catalogue", "/v1/products"), ENVELOPE.products),
    staleTime: 60_000,
  });
}

/** A plan's name, or a short id when the catalogue does not list it. */
export function usePlanName(): (id: string) => string {
  const q = usePlans();
  return (id) => q.data?.find((p) => p.id === id)?.product_name ?? shortId(id);
}

/** Chooses the plans a rule is for. None ticked means every plan. */
export function PlanPicker({ value, onChange, required = false }: { value: string[]; onChange: (ids: string[]) => void; required?: boolean }) {
  const q = usePlans();
  // A plan the rule already names stays visible even if the catalogue drops it.
  const missing = value.filter((id) => !q.data?.some((p) => p.id === id)).map((id) => ({ id, product_name: shortId(id) }));
  const plans = [...(q.data ?? []), ...missing];
  return (
    <Field label={required ? "Plans" : "Only for these plans"} hint={required ? "Choose at least one." : "Tick none for every plan."}>
      {q.isError && <p className="text-rose-600">The plans could not be read.</p>}
      {q.isSuccess && plans.length === 0 && <p className="text-slate-500">Your catalogue has no plans yet.</p>}
      <div className="flex flex-wrap gap-x-4 gap-y-2 max-h-40 overflow-y-auto">
        {plans.map((p) => (
          <label key={p.id} className="flex items-center gap-2">
            <input type="checkbox" checked={value.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))} />
            {p.product_name}
          </label>
        ))}
      </div>
    </Field>
  );
}

export function tomorrow(): string {
  return new Date(Date.parse(today()) + 86_400_000).toISOString().slice(0, 10);
}
