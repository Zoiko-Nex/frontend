"use client";

import type { ServiceArea } from "./service-areas";

export type AreaHealth = "checking" | "up" | "down";

const HEALTH: Record<AreaHealth, { label: string; style: string }> = {
  checking: { label: "Checking", style: "bg-slate-50 text-slate-500 border-slate-200" },
  up: { label: "Running", style: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  down: { label: "Not responding", style: "bg-rose-50 text-rose-700 border-rose-200" },
};

/** One business area: its live status and a way into its screen. */
export default function ServiceCard({
  area,
  health,
  locked,
  onOpen,
}: {
  area: ServiceArea;
  health: AreaHealth;
  locked: boolean;
  onOpen: (tabKey: string) => void;
}) {
  const { tabKey } = area;
  const badge = tabKey === null ? { label: "Not available yet", style: "bg-slate-50 text-slate-500 border-slate-200" } : HEALTH[health];
  const disabled = tabKey === null || locked;

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => tabKey !== null && onOpen(tabKey)}
      className={`text-left bg-white rounded-2xl border border-slate-200 p-5 flex flex-col gap-2.5 transition group ${
        disabled ? "opacity-60 cursor-default" : "hover:shadow-md hover:border-[#1d64b8]/40 cursor-pointer"
      }`}
    >
      <span className="w-full flex items-center justify-between gap-2">
        <span className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center p-2 shrink-0">
          <img src={area.icon} alt="" className="w-4 h-4 object-contain" />
        </span>
        <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${badge.style}`}>{badge.label}</span>
      </span>
      <span className="text-sm font-bold text-slate-900 group-enabled:group-hover:text-[#1d64b8]">{area.name}</span>
      <span className="text-xs text-slate-500 leading-relaxed flex-1">{area.description}</span>
      {tabKey !== null && (
        <span className="text-xs font-bold text-slate-700 group-enabled:group-hover:text-[#1d64b8]">
          {locked ? "No access. Ask your company admin." : "Open"}
        </span>
      )}
    </button>
  );
}
