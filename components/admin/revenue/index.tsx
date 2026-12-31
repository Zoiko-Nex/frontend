"use client";

import React, { useState } from "react";
import { useBrand } from "./brands";
import { RevenueProvider } from "./context";
import { Notice, Tabs } from "./shared";
import WriteOffs from "./WriteOffs";
import Refunds from "./Refunds";
import Reversals from "./Reversals";
import RefundPolicies from "./RefundPolicies";
import Fees from "./Fees";
import LinePlans from "./LinePlans";
import BillDetails from "./BillDetails";
import BrandFigures from "./BrandFigures";
import BillRuns from "./BillRuns";
import Offers from "./Offers";
import MissedPaymentList from "./MissedPayments";
import Sender, { useSender } from "./MessageSender";
import Wording from "./MessageWording";
import SentMessages from "./SentMessages";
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
export function MonthlyBilling({ asTenant }: { asTenant?: string }) {
  return (
    <RevenueProvider key={asTenant ?? "own"} asTenant={asTenant}>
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

/** One brand in figures, with a file of each month. */
export function BrandOverview({ asTenant }: { asTenant?: string }) {
  return (
    <RevenueProvider key={asTenant ?? "own"} asTenant={asTenant}>
      <Overview />
    </RevenueProvider>
  );
}

function Overview() {
  const { brand, name, picker, notice } = useBrand();
  return (
    <div className="self-stretch flex flex-col gap-5 w-full font-sans">
      {picker}
      {notice}
      {brand && <BrandFigures key={brand} brand={brand} name={name} />}
    </div>
  );
}

type TenantTab = "money" | "bills" | "messages" | "figures";

/** What a super admin sees and does for one tenant. */
export function TenantBilling({ asTenant }: { asTenant: string }) {
  const [tab, setTab] = useState<TenantTab>("money");
  return (
    <div className="self-stretch flex flex-col gap-5 w-full font-sans">
      <Tabs<TenantTab> value={tab} onChange={setTab} tabs={[["money", "Refunds and write-offs"], ["bills", "Monthly billing"], ["messages", "Customer messages"], ["figures", "Figures"]]} />
      {tab === "money" && <RefundsAndWriteOffs asTenant={asTenant} />}
      {tab === "bills" && <MonthlyBilling asTenant={asTenant} />}
      {tab === "messages" && <CustomerMessages asTenant={asTenant} />}
      {tab === "figures" && <BrandOverview asTenant={asTenant} />}
    </div>
  );
}

type MessageTab = "sender" | "wording" | "sent";

/** Emails to customers: who they come from, what they say, and what was sent. */
export function CustomerMessages({ asTenant }: { asTenant?: string }) {
  return (
    <RevenueProvider key={asTenant ?? "own"} asTenant={asTenant}>
      <Messages />
    </RevenueProvider>
  );
}

function Messages() {
  const { brand, name, picker, notice } = useBrand();
  const [chosen, setTab] = useState<MessageTab | "">("");
  const sender = useSender(brand);
  // Setting up starts with the sender; after that the wording is what people come for.
  const tab = chosen || (sender.data?.verified_at ? "wording" : "sender");
  return (
    <div className="self-stretch flex flex-col gap-5 w-full font-sans text-xs text-slate-700">
      <div className="flex flex-wrap items-center gap-3">
        <Tabs<MessageTab> value={tab} onChange={setTab} tabs={[["sender", "Sender"], ["wording", "Wording"], ["sent", "Sent messages"]]} />
        {picker}
      </div>
      {notice}
      {sender.isLoading && <p className="text-slate-500">Loading…</p>}
      {sender.isError && <Notice>The sender of this brand could not be read.</Notice>}
      {sender.isSuccess && tab === "wording" && sender.data && !sender.data.verified_at && <Notice>No email is sent yet: confirm the address in Sender first.</Notice>}
      {sender.isSuccess && tab === "sender" && <Sender key={brand} brand={brand} brandName={name} saved={sender.data} />}
      {sender.isSuccess && tab === "wording" && <Wording key={brand} brand={brand} sender={sender.data} />}
      {brand && tab === "sent" && <SentMessages key={brand} brand={brand} />}
    </div>
  );
}
