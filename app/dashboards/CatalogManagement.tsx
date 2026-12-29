"use client";

/** Plans and add-ons: what they cost, what they include, and whether they can be sold. */

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/admin/client";
import { StatusPill } from "@/components/admin/primitives";
import { RevenueProvider } from "@/components/admin/revenue/context";
import { Cell, DataTable, PAGE, Tabs, lightBtn, primaryBtn } from "@/components/admin/revenue/shared";
import { Bundles } from "./catalog/Bundles";
import { NewPlan } from "./catalog/NewPlan";
import { PlanPage } from "./catalog/PlanPage";
import { TYPES, priceText, usePrices, type Plan } from "./catalog/shared";

export default function CatalogManagement() {
  const [tab, setTab] = useState<"plans" | "offers">("plans");
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["catalog", "products", page],
    queryFn: async () => (await api.get<{ products?: Plan[] }>("catalogue", `/v1/products?limit=${PAGE}&offset=${page * PAGE}`)).products ?? [],
  });
  const plans = q.data ?? [];
  // Read on its own, so a plan just made opens before the list has it.
  const one = useQuery({ queryKey: ["catalog", "product", chosen], queryFn: () => api.get<Plan>("catalogue", `/v1/products/${chosen}`), enabled: !!chosen });

  return (
    <RevenueProvider>
      <div className="self-stretch flex flex-col items-start gap-5 w-full">
        <div className="self-stretch flex flex-wrap justify-between items-center gap-3">
          <div>
            <h2 className="text-slate-800 text-2xl font-extrabold font-['Plus_Jakarta_Sans']">Plans and add-ons</h2>
            <p className="text-slate-600 text-sm">What you sell, its price, and what is still missing before it can be sold.</p>
          </div>
          {tab === "plans" && !chosen && <button type="button" onClick={() => setAdding(true)} className={primaryBtn}>New plan</button>}
        </div>
        {!chosen && <Tabs tabs={[["plans", "Plans"], ["offers", "Offers"]]} value={tab} onChange={setTab} />}
        {chosen ? (
          one.data ? <PlanPage key={chosen} plan={one.data} onBack={() => setChosen(null)} />
            : <div className="flex items-center gap-3 text-xs text-slate-600"><button type="button" onClick={() => setChosen(null)} className={lightBtn}>All plans</button>{one.isError ? "The plan could not be read." : "Loading..."}</div>
        ) : tab === "offers" ? <Bundles plans={plans} /> : (
          <DataTable heads={["Plan", "Type", "Price", "Status", "Sale", ""]} rows={plans} loading={q.isLoading} error={q.error} empty="No plans yet. Make your first one with New plan." page={page} onPage={setPage}
            render={(p) => (
              <tr key={p.id} className="hover:bg-slate-50/40">
                <Cell><b className="text-slate-800">{p.product_name}</b></Cell>
                <Cell>{TYPES[p.product_type] ?? p.product_type}</Cell>
                <Cell><PriceCell id={p.id} /></Cell>
                <Cell><StatusPill status={p.status} /></Cell>
                <Cell>{p.status === "RETIRED" ? "Ended" : p.sellable && p.status === "ACTIVE" ? <span className="text-emerald-700 font-semibold">Can be sold</span> : <span className="text-amber-700 font-semibold">Not for sale yet</span>}</Cell>
                <Cell className="text-right"><button type="button" onClick={() => setChosen(p.id)} aria-label={`Open ${p.product_name}`} className={lightBtn}>Open</button></Cell>
              </tr>
            )} />
        )}
        {adding && <NewPlan currency={plans[0]?.currency_code ?? ""} onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); setChosen(id); }} />}
      </div>
    </RevenueProvider>
  );
}

function PriceCell({ id }: { id: string }) {
  const q = usePrices(id);
  if (q.isLoading) return <>...</>;
  if (q.isError) return <span className="text-rose-600">Could not be read</span>;
  return q.data?.length ? <>{q.data.map((p) => <div key={p.id}>{priceText(p)}</div>)}</> : <span className="text-amber-700 font-semibold">No price</span>;
}
