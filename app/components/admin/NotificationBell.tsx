"use client";

/** The bell of both consoles: what waits for the person signed in, and what of it they have seen. */

import { useEffect, useRef, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiException } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { when } from "@/lib/admin/tickets";
import { arrange, type Urgency, type WorkSource } from "@/lib/admin/work-items";

interface Client {
  get: <T>(service: string, path: string) => Promise<T>;
  post: <T>(service: string, path: string, body?: unknown) => Promise<T>;
}

const READS = "/v1/me/notification-reads";
const MAX_KEYS = 200; // what the server takes in one call
export const TONES: Record<Urgency, [label: string, style: string]> = {
  urgent: ["Urgent", "bg-rose-100 text-rose-700"],
  soon: ["Soon", "bg-amber-100 text-amber-800"],
  normal: ["To do", "bg-sky-100 text-sky-800"],
};
const refused = (e: unknown) => e instanceof ApiException && e.status === 403;

/** The open work of `person`, and the queues that could not be read. The bell and the approvals screen share what was read. */
export function useWork(person: string, sources: WorkSource[]) {
  const work = useQueries({
    queries: sources.map((s) => ({
      queryKey: ["notifications", person, s.id],
      queryFn: s.read,
      // Not this person's queue: do not keep asking.
      refetchInterval: (q: { state: { error: unknown } }) => (refused(q.state.error) ? false : s.everySeconds * 1000),
    })),
  });
  return {
    items: arrange(work.flatMap((q) => q.data ?? [])),
    loading: work.some((q) => q.isLoading),
    failed: sources.filter((_, n) => work[n]?.isError && !refused(work[n].error)).map((s) => s.label),
  };
}

/** `person` is part of every cache key, so nobody sees what was read for someone else. */
export function NotificationBell({ person, client, sources, onOpen, className }: {
  person: string;
  client: Client;
  sources: WorkSource[];
  onOpen: (tab: string) => void;
  className: string;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const { items, loading, failed } = useWork(person, sources);
  const readsKey = ["notifications", person, "reads"];
  const reads = useQuery({ queryKey: readsKey, enabled: !!person, queryFn: async () => (await client.get<{ keys: string[] }>("identity", READS)).keys });

  const seen = new Set(reads.data ?? []);
  // Until the marks are known, nothing is called new.
  const unread = reads.data ? items.filter((i) => !seen.has(i.key)) : [];

  const mark = useMutation({
    mutationFn: async (keys: string[]) => {
      for (let n = 0; n < keys.length; n += MAX_KEYS) await client.post("identity", READS, { keys: keys.slice(n, n + MAX_KEYS) });
    },
    onMutate: (keys) => { qc.setQueryData<string[]>(readsKey, (old) => [...(old ?? []), ...keys]); },
    onError: (e) => { toast.error(errMessage(e, "Could not mark this as read.")); void qc.invalidateQueries({ queryKey: readsKey }); },
  });

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  const toggle = () => {
    // Work finished since the last look must not still be listed.
    if (!open) void qc.refetchQueries({ queryKey: ["notifications", person], stale: true });
    setOpen(!open);
  };

  const count = unread.length ? `${unread.length} new` : "nothing new";
  return (
    <div className="relative" ref={box}>
      <button ref={button} type="button" aria-label={`Notifications, ${count}`} aria-expanded={open} title="Notifications" onClick={toggle} className={className}>
        <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>
        {unread.length > 0 && <span aria-hidden className="absolute -top-1 -right-1 min-w-4 h-4 px-1 bg-red-600 text-white text-[9px] font-bold rounded-full flex items-center justify-center">{unread.length > 99 ? "99+" : unread.length}</span>}
      </button>
      <span role="status" className="sr-only">{unread.length > 0 ? `${unread.length} new notifications` : ""}</span>

      {open && (
        <div role="region" aria-label="Notifications" className="fixed inset-x-4 top-16 sm:absolute sm:inset-x-auto sm:top-[calc(100%+8px)] sm:right-0 sm:w-96 bg-white text-slate-700 border border-slate-200 rounded-xl shadow-2xl overflow-hidden z-[100] text-xs">
          <div className="p-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
            <span className="text-sm font-bold text-slate-800">Waiting for you ({items.length})</span>
            {unread.length > 0 && (
              <button type="button" disabled={mark.isPending} onClick={() => mark.mutate(unread.map((i) => i.key))} className="font-semibold text-sky-700 hover:underline disabled:opacity-60 cursor-pointer">Mark all as read</button>
            )}
          </div>
          {failed.length > 0 && <p role="alert" className="px-3.5 py-2 bg-amber-50 text-amber-900 border-b border-amber-200">Could not be read, so something may be missing: {failed.join(", ")}.</p>}
          {reads.isError && <p role="alert" className="px-3.5 py-2 bg-amber-50 text-amber-900 border-b border-amber-200">Could not read what you have already seen.</p>}
          <ul className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {items.map((i) => {
              const isNew = !!reads.data && !seen.has(i.key);
              const [label, style] = TONES[i.urgency];
              return (
                <li key={i.key}>
                  <button
                    type="button"
                    onClick={() => { if (isNew) mark.mutate([i.key]); setOpen(false); onOpen(i.tab); }}
                    className={`w-full text-left px-3.5 py-3 flex items-start gap-2.5 hover:bg-slate-50 cursor-pointer ${isNew ? "bg-sky-50/60" : ""}`}
                  >
                    <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold ${style}`}>{label}</span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-slate-800 ${isNew ? "font-bold" : "font-medium"}`}>{i.title}{isNew && <span className="sr-only"> (new)</span>}</span>
                      {i.detail && <span className="block text-slate-500 mt-0.5">{i.detail}</span>}
                      {i.since && <span className="block text-slate-400 mt-0.5">Since {i.since.length > 10 ? when(i.since) : i.since}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {items.length === 0 && <p className="py-8 px-4 text-center text-slate-500">{loading ? "Loading…" : failed.length ? "Nothing found in the queues that could be read." : "Nothing needs your attention."}</p>}
        </div>
      )}
    </div>
  );
}
