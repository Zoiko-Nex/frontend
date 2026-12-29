"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { listOf } from "@/lib/admin/envelope";
import { getSession } from "@/lib/admin/session";
import { inputClass } from "@/components/admin/primitives";
import { useRevenue } from "./context";
import { Notice } from "./shared";

/** The brand a screen is about: the login's own at first, then the one chosen. */
export function useBrand() {
  const { client, tenant } = useRevenue();
  const [chosen, setChosen] = useState(getSession()?.brandId ?? "");
  const q = useQuery({
    queryKey: ["revenue", tenant, "brands"],
    queryFn: async () => listOf<{ id: string; name: string }>(await client.get("identity", "/v1/brands"), "brands"),
  });
  const brands = q.data ?? [];
  const brand = brands.some((b) => b.id === chosen) ? chosen : (brands[0]?.id ?? "");
  return {
    brand,
    name: brands.find((b) => b.id === brand)?.name ?? "",
    picker: brands.length > 0 && (
      <label className="flex items-center gap-2 text-xs text-slate-700 w-fit whitespace-nowrap">Brand
        <select value={brand} onChange={(e) => setChosen(e.target.value)} className={inputClass}>
          {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
    ),
    notice: q.isError ? <Notice>Your brands could not be read.</Notice>
      : q.isSuccess && !brand ? <Notice>You have no brand yet. Add one in Admin Settings first.</Notice> : null,
  };
}
