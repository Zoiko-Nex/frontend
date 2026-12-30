"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { OFFER_TRANSITIONS } from "@/lib/admin/transitions";
import { Field, Modal, ModalActions, StatusPill, TransitionButtons, inputClass } from "@/components/admin/primitives";
import { Cell, DataTable, primaryBtn } from "@/components/admin/revenue/shared";
import type { Plan } from "./shared";

interface Offer { id: string; product_id: string; offer_name: string; description?: string; validity_days?: number; status: string }

export function Bundles({ plans }: { plans: Plan[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", description: "", plan: "", days: "30" });
  const days = /^[1-9]\d{0,3}$/.test(f.days.trim()) ? Number(f.days) : null;
  // Offers can be read per plan only.
  const q = useQuery({
    queryKey: ["catalog", "offers", plans.map((p) => p.id).join(",")],
    queryFn: async () => (await Promise.all(plans.map((p) => api.get<{ offers?: Offer[] }>("catalogue", `/v1/products/${p.id}/offers`)))).flatMap((r) => r.offers ?? []),
  });
  const send = useMutation({
    mutationFn: (r: { id?: string; action?: string }) => r.id
      ? api.patch("catalogue", `/v1/offers/${r.id}`, { action: r.action, ...(r.action === "RETIRE" ? { reason: "Retired in the console" } : {}) })
      : api.post("catalogue", "/v1/offers", { product_id: f.plan, offer_name: f.name.trim(), description: f.description.trim(), validity_days: days }),
    onSuccess: () => {
      toast.success("Saved");
      setOpen(false);
      setF({ name: "", description: "", plan: "", days: "30" });
      qc.invalidateQueries({ queryKey: ["catalog", "offers"] });
    },
    onError: (e) => toast.error(errMessage(e, "The offer could not be saved")),
  });
  return (
    <>
      <div className="self-stretch flex flex-wrap items-center gap-3">
        <p className="text-xs text-slate-500 flex-1">A name and a validity for one plan. Discounts and promotions are in Monthly Billing.</p>
        <button type="button" onClick={() => setOpen(true)} className={primaryBtn}>New offer</button>
      </div>
      <DataTable heads={["Offer", "Plan", "Valid for", "Status", ""]} rows={q.data ?? []} loading={q.isLoading} error={q.error} empty="No offers yet."
        render={(o) => (
          <tr key={o.id}>
            <Cell><b className="text-slate-800">{o.offer_name}</b>{o.description && <div>{o.description}</div>}</Cell>
            <Cell>{plans.find((p) => p.id === o.product_id)?.product_name ?? "-"}</Cell>
            <Cell>{o.validity_days ? `${o.validity_days} days` : "-"}</Cell>
            <Cell><StatusPill status={o.status} /></Cell>
            <Cell><TransitionButtons table={OFFER_TRANSITIONS} status={o.status} pending={send.isPending} onAction={(action) => send.mutate({ id: o.id, action })} /></Cell>
          </tr>
        )} />
      {open && (
        <Modal title="New offer" onClose={() => setOpen(false)}
          footer={<ModalActions onCancel={() => setOpen(false)} onConfirm={() => send.mutate({})} confirmLabel="Save draft" pending={send.isPending} disabled={!f.name.trim() || !f.plan || !days} />}>
          <Field label="Name"><input aria-label="Offer name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputClass} /></Field>
          <Field label="Plan">
            <select aria-label="Offer plan" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })} className={inputClass}>
              <option value="">Choose</option>
              {plans.filter((p) => p.status !== "RETIRED").map((p) => <option key={p.id} value={p.id}>{p.product_name}</option>)}
            </select>
          </Field>
          <Field label="Valid for how many days?"><input aria-label="Valid days" inputMode="numeric" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} className={inputClass} /></Field>
          <Field label="Description (optional)"><textarea aria-label="Offer description" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={inputClass} /></Field>
        </Modal>
      )}
    </>
  );
}
