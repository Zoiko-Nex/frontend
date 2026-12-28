"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getSession } from "@/lib/admin/session";
import { listOf } from "@/lib/admin/envelope";
import { inputClass } from "@/components/admin/primitives";
import { RevenueProvider, useRevenue } from "./context";
import { Notice, Tabs } from "./shared";
import WriteOffs from "./WriteOffs";
import Refunds from "./Refunds";
import Reversals from "./Reversals";
import RefundPolicies from "./RefundPolicies";
import Fees from "./Fees";
import { ClosedMonths, WriteOffRule } from "./Controls";

type MoneyTab = "write-offs" | "refunds" | "reversals";

/** Write-offs, refunds and bank reversals, for the tenant or, with asTenant, for a super admin acting for one. */
export function RefundsAndWriteOffs({ asTenant }: { asTenant?: string }) {
  const [tab, setTab] = useState<MoneyTab>("refunds");
  return (
    // The key clears the chosen bill when the tenant changes.
    <RevenueProvider key={asTenant ?? "own"} asTenant={asTenant}>
      <div className="self-stretch flex flex-col gap-5 w-full font-sans">
        <Tabs<MoneyTab> value={tab} onChange={setTab} tabs={[["refunds", "Refunds"], ["write-offs", "Write-offs"], ["reversals", "Taken back by a bank"]]} />
        {tab === "refunds" && <Refunds />}
        {tab === "write-offs" && <WriteOffs />}
        {tab === "reversals" && <Reversals />}
      </div>
    </RevenueProvider>
  );
}

type PolicyTab = "refunds" | "fees" | "write-offs" | "months";

/** The tenant's own rules. Only in the tenant's console: ZoikoNex does not set them. */
export function MoneyPolicies() {
  return (
    <RevenueProvider>
      <Policies />
    </RevenueProvider>
  );
}

function Policies() {
  const { client, tenant } = useRevenue();
  const [tab, setTab] = useState<PolicyTab>("refunds");
  const [chosen, setChosen] = useState(getSession()?.brandId ?? "");
  const q = useQuery({
    queryKey: ["revenue", tenant, "brands"],
    queryFn: async () => listOf<{ id: string; name: string }>(await client.get("identity", "/v1/brands"), "brands"),
  });
  const brands = q.data ?? [];
  const brand = brands.some((b) => b.id === chosen) ? chosen : (brands[0]?.id ?? "");
  const perBrand = tab === "refunds" || tab === "fees";

  return (
    <div className="self-stretch flex flex-col gap-5 w-full font-sans">
      <div className="flex flex-wrap items-center gap-3">
        <Tabs<PolicyTab> value={tab} onChange={setTab} tabs={[["refunds", "Refund terms"], ["fees", "Fees"], ["write-offs", "Who may write off"], ["months", "Closed months"]]} />
        {perBrand && brands.length > 0 && (
          <label className="flex items-center gap-2 text-xs text-slate-700">Brand
            <select value={brand} onChange={(e) => setChosen(e.target.value)} className={inputClass}>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {perBrand && q.isError && <Notice>Your brands could not be read.</Notice>}
      {perBrand && q.isSuccess && !brand && <Notice>You have no brand yet. Add one in Admin Settings first.</Notice>}
      {tab === "refunds" && brand && <RefundPolicies key={brand} brand={brand} />}
      {tab === "fees" && brand && <Fees key={brand} brand={brand} />}
      {tab === "write-offs" && <WriteOffRule />}
      {tab === "months" && <ClosedMonths />}
    </div>
  );
}
