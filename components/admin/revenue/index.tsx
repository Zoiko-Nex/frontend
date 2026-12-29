"use client";

import React, { useState } from "react";
import { useBrand } from "./brands";
import { RevenueProvider } from "./context";
import { Tabs } from "./shared";
import WriteOffs from "./WriteOffs";
import Refunds from "./Refunds";
import Reversals from "./Reversals";
import RefundPolicies from "./RefundPolicies";
import Fees from "./Fees";
import LinePlans from "./LinePlans";
import BillDetails from "./BillDetails";
import BillRuns from "./BillRuns";
import Offers from "./Offers";
import MissedPaymentList from "./MissedPayments";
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
  const [tab, setTab] = useState<PolicyTab>("refunds");
  const { brand, picker, notice } = useBrand();
  const perBrand = tab === "refunds" || tab === "fees";

  return (
    <div className="self-stretch flex flex-col gap-5 w-full font-sans">
      <div className="flex flex-wrap items-center gap-3">
        <Tabs<PolicyTab> value={tab} onChange={setTab} tabs={[["refunds", "Refund terms"], ["fees", "Fees"], ["write-offs", "Who may write off"], ["months", "Closed months"]]} />
        {perBrand && picker}
      </div>
      {perBrand && notice}
      {tab === "refunds" && brand && <RefundPolicies key={brand} brand={brand} />}
      {tab === "fees" && brand && <Fees key={brand} brand={brand} />}
      {tab === "write-offs" && <WriteOffRule />}
      {tab === "months" && <ClosedMonths />}
    </div>
  );
}

type BillingTab = "plans" | "runs" | "offers" | "details";

/** Monthly billing: each line's plan, the bills made on the 1st, and discount offers. */
export function MonthlyBilling() {
  return (
    <RevenueProvider>
      <Monthly />
    </RevenueProvider>
  );
}

function Monthly() {
  const { brand, name, picker, notice } = useBrand();
  const [tab, setTab] = useState<BillingTab>("plans");
  return (
    <div className="self-stretch flex flex-col gap-5 w-full font-sans">
      <div className="flex flex-wrap items-center gap-3">
        <Tabs<BillingTab> value={tab} onChange={setTab} tabs={[["plans", "Customer plans"], ["runs", "Monthly bills"], ["offers", "Discount offers"], ["details", "Bill details"]]} />
        {picker}
      </div>
      {notice}
      {brand && tab === "plans" && <LinePlans key={brand} brand={brand} />}
      {brand && tab === "runs" && <BillRuns key={brand} brand={brand} />}
      {brand && tab === "offers" && <Offers key={brand} brand={brand} />}
      {brand && tab === "details" && <BillDetails key={brand} brand={brand} brandName={name} />}
    </div>
  );
}

/** Unpaid bills on their schedule: warnings, and what a person does at the carrier. */
export function MissedPayments() {
  return (
    <RevenueProvider>
      <Missed />
    </RevenueProvider>
  );
}

function Missed() {
  const { brand, picker, notice } = useBrand();
  return (
    <div className="self-stretch flex flex-col gap-5 w-full font-sans">
      {picker}
      {notice}
      {brand && <MissedPaymentList key={brand} brand={brand} />}
    </div>
  );
}
