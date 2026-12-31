"use client";

// What the SIM stock and existing lines screens share.

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/admin/client";
import { ENVELOPE, listOf } from "@/lib/admin/envelope";

/** The provider whose files the backend can read (its provider catalogue). */
const FILE_PROVIDER = "mvnoc_sftp";

export interface FileConnector {
  connector_id: string;
  connector_name: string;
  provider_name: string;
}

export const card = "bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-2";
export const darkBtn =
  "px-2.5 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded font-bold text-[11px] cursor-pointer";
export const lightBtn =
  "px-2 py-1 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-slate-700 rounded font-bold text-[11px] cursor-pointer";
export const field =
  "w-full bg-white border border-slate-300 rounded px-2 py-1.5 outline-none focus:border-sky-500 text-[11px]";

export const simType = (t: string) => (t === "ESIM" ? "eSIM" : t === "PHYSICAL" ? "Physical SIM" : t);
export const lastFour = (iccid: string) => (iccid.length > 4 ? `ending ${iccid.slice(-4)}` : iccid);

/** Whole days since a YYYY-MM-DD date, in UTC. */
export function daysSince(date: string): number {
  return Math.floor((Date.now() - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
}

export function Message({ children, error = false }: { children: React.ReactNode; error?: boolean }) {
  return <p className={`text-[11px] ${error ? "text-rose-600" : "text-slate-500"}`}>{children}</p>;
}

/** The brand's carrier file servers. */
export function useFileConnectors() {
  return useQuery({
    queryKey: ["sim-inventory", "connectors"],
    queryFn: async () =>
      listOf<FileConnector>(await api.get("integration", "/v1/connectors"), ENVELOPE.connectors).filter(
        (c) => c.provider_name === FILE_PROVIDER,
      ),
  });
}
