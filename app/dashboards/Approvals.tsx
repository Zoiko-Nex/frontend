"use client";

/**
 * Everything that waits for this person's yes or no, in one list. Each is
 * decided on its own screen, where its details and its checks are.
 */

import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { when } from "@/lib/admin/tickets";
import type { WorkSource } from "@/lib/admin/work-items";
import { Notice, day, lightBtn } from "@/components/admin/revenue/shared";
import { TONES, useWork } from "../components/admin/NotificationBell";

export default function Approvals({ person, sources, onOpen }: { person: string; sources: WorkSource[]; onOpen: (tab: string) => void }) {
  const qc = useQueryClient();
  const { items, loading, failed } = useWork(person, sources);
  const waiting = items.filter((i) => i.approval);
  return (
    <div className="self-stretch flex flex-col gap-4 w-full font-sans text-xs text-slate-700">
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto" role="status">{loading ? "Loading…" : waiting.length === 1 ? "1 decision waits for you." : `${waiting.length} decisions wait for you.`}</p>
        <button className={lightBtn} onClick={() => void qc.invalidateQueries({ queryKey: ["notifications", person] })}>Refresh</button>
      </div>
      {failed.length > 0 && <Notice>Could not be read, so something may be missing: {failed.join(", ")}.</Notice>}
      {waiting.length > 0 && (
        <ul className="bg-white rounded-2xl border border-slate-200 shadow-sm divide-y divide-slate-100">
          {waiting.map((i) => {
            const [label, style] = TONES[i.urgency];
            return (
              <li key={i.key} className="px-4 py-3 flex flex-wrap items-center gap-3">
                <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold ${style}`}>{label}</span>
                <span className="min-w-0 flex-1 basis-48">
                  <span className="block font-semibold text-slate-800 break-words">{i.title}</span>
                  {(i.detail || i.since) && <span className="block text-slate-500">{[i.detail, i.since && `Since ${i.since.length > 10 ? when(i.since) : day(i.since)}`].filter(Boolean).join(". ")}</span>}
                </span>
                <button className={lightBtn} aria-label={`Open: ${i.title}`} onClick={() => onOpen(i.tab)}>Open</button>
              </li>
            );
          })}
        </ul>
      )}
      {!loading && waiting.length === 0 && failed.length === 0 && <p className="text-slate-500">Nothing waits for your approval. What you wrote yourself is not listed when another person must approve it.</p>}
    </div>
  );
}
