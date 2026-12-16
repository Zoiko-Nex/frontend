"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/admin/client";

interface Step {
  title: string;
  hint: string;
  tabKey: string;
  /** Null while unknown: the step is left out rather than guessed. */
  done: boolean | null;
}

/**
 * First steps for a new tenant. Each step is ticked from the tenant's real
 * records, and the panel goes away once everything is done.
 */
export default function GettingStarted({
  canAccess,
  ready,
  userCount,
  onOpen,
}: {
  canAccess: (domain?: string) => boolean;
  ready: boolean;
  userCount: number | null;
  onOpen: (tabKey: string) => void;
}) {
  const connectorsQ = useQuery({
    queryKey: ["dash", "connection-mode"],
    enabled: ready && canAccess("integration"),
    retry: false,
    queryFn: () => api.get<{ connectors?: { status?: string }[] }>("integration", "/v1/connectors"),
  });
  const productsQ = useQuery({
    queryKey: ["dash", "first-steps", "products"],
    enabled: ready && canAccess("catalogue"),
    retry: false,
    queryFn: () => api.get<{ products?: unknown[] }>("catalogue", "/v1/products"),
  });
  const customersQ = useQuery({
    queryKey: ["dash", "first-steps", "customers"],
    enabled: ready && canAccess("customer"),
    retry: false,
    queryFn: () => api.get<{ customers?: unknown[] }>("customer", "/v1/customers"),
  });

  const steps: Step[] = [
    { title: "Connect your network provider", hint: "So SIMs can be activated.", tabKey: "Integration", done: connectorsQ.data ? (connectorsQ.data.connectors ?? []).length > 0 : null },
    { title: "Create your first product", hint: "The plan you want to sell.", tabKey: "CatalogManagement", done: productsQ.data ? (productsQ.data.products ?? []).length > 0 : null },
    { title: "Add your first customer", hint: "Orders and bills belong to a customer.", tabKey: "CustomerManagement", done: customersQ.data ? (customersQ.data.customers ?? []).length > 0 : null },
    { title: "Invite a teammate", hint: "Some actions need a second person to approve.", tabKey: "Settings", done: userCount === null || !canAccess("identity") ? null : userCount > 1 },
  ];
  const known = steps.filter((s) => s.done !== null);
  const doneCount = known.filter((s) => s.done).length;
  if (known.length === 0 || doneCount === known.length) return null;

  return (
    <section className="self-stretch bg-white rounded-2xl border border-slate-200 p-5">
      <div className="flex items-center justify-between gap-3 pb-3">
        <h2 className="text-base font-extrabold text-slate-900 font-['Plus_Jakarta_Sans']">First steps</h2>
        <span className="text-xs text-slate-500">{doneCount} of {known.length} done</span>
      </div>
      <ol className="divide-y divide-slate-100">
        {known.map((s) => (
          <li key={s.tabKey} className="py-2.5 flex items-center gap-3">
            <span
              aria-hidden
              className={`size-5 rounded-full border flex items-center justify-center shrink-0 ${s.done ? "bg-emerald-600 border-emerald-600 text-white" : "border-slate-300"}`}
            >
              {s.done && (
                <svg className="size-3" viewBox="0 0 10 10" fill="none"><path d="M2 5L4 7L8 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              )}
            </span>
            <span className="flex-1 min-w-0">
              <span className={`block text-sm font-semibold ${s.done ? "text-slate-400" : "text-slate-800"}`}>{s.title}</span>
              {!s.done && <span className="block text-xs text-slate-500">{s.hint}</span>}
            </span>
            {s.done ? (
              <span className="text-xs text-slate-400">Done</span>
            ) : (
              <button type="button" onClick={() => onOpen(s.tabKey)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer">
                Open
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
