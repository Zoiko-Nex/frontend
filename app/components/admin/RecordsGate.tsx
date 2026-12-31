"use client";

/**
 * Screens that list customers' bills, payments, orders or usage. Only staff who
 * work on them without the customer may open these; the services refuse everyone
 * else. Support staff check the customer's identity and use the customer page.
 */

import type { ReactNode } from "react";
import { mayDo, RECORD_WORK, type Me } from "@/lib/admin/permissions";

export function RecordsGate({ me, onCustomers, children }: { me: Me | null | undefined; onCustomers: () => void; children: ReactNode }) {
  if (!me || mayDo(me, RECORD_WORK)) return <>{children}</>;
  return (
    <div className="self-stretch w-full py-20 px-4 flex flex-col items-center gap-3 text-center bg-white rounded-2xl border border-slate-200">
      <h3 className="text-slate-800 text-sm font-bold">Check the customer&apos;s identity first</h3>
      <p className="text-slate-500 text-xs max-w-md">
        This screen shows the records of all customers. To help one customer, find them, check who you are speaking with, and use their page.
        If your work needs this screen without the customer, ask your administrator for the permission &quot;Work On Customer Records&quot;.
      </p>
      <button type="button" onClick={onCustomers} className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold cursor-pointer">Find a customer</button>
    </div>
  );
}
