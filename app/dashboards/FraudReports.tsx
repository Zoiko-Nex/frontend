"use client";

/** Public fraud reports: the form of each brand, and the report behind a case. */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiException, api } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { KINDS, type FraudReport, type ReportContact, type ReportForm } from "@/lib/admin/fraud-report";
import { when } from "@/lib/admin/tickets";
import { DetailList, Field, inputClass, type DetailRow } from "@/components/admin/primitives";
import { useBrand } from "@/components/admin/revenue/brands";
import { RevenueProvider } from "@/components/admin/revenue/context";
import { Notice, card, lightBtn, primaryBtn } from "@/components/admin/revenue/shared";

const FORMS = ["fraud", "report-forms"];

export function PublicForms() {
  return <RevenueProvider><BrandForm /></RevenueProvider>;
}

function BrandForm() {
  const brand = useBrand();
  const q = useQuery({ queryKey: FORMS, queryFn: () => api.get<{ forms: ReportForm[] | null }>("fraud", "/v1/fraud-report-forms") });
  return (
    <section className={card}>
      <h3 className="text-slate-800 text-sm font-bold">Public fraud report form</h3>
      <p>Anybody can report fraud here for free, without signing in. Each report opens a fraud case. Put the link on the brand&apos;s website.</p>
      {brand.notice}{brand.picker}
      {q.isError && <Notice>The form could not be read.</Notice>}
      {q.data && brand.brand && <Editor key={brand.brand} id={brand.brand} name={brand.name} form={q.data.forms?.find((f) => f.brand_id === brand.brand)} />}
    </section>
  );
}

function Editor({ id, name, form }: { id: string; name: string; form?: ReportForm }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ brand_name: form?.brand_name ?? name, help_phone: form?.help_phone ?? "", help_email: form?.help_email ?? "", enabled: form?.enabled ?? false });
  const save = useMutation({
    mutationFn: () => api.put<ReportForm>("fraud", `/v1/fraud-report-forms/${id}`, v),
    onSuccess: () => { toast.success("Saved"); return qc.invalidateQueries({ queryKey: FORMS }); },
    onError: (e) => toast.error(errMessage(e, "The form could not be saved")),
  });
  const link = form?.enabled ? `${window.location.origin}/report-fraud/${form.form_id}` : "";
  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Field label="Name people know the brand by"><input className={inputClass} value={v.brand_name} onChange={(e) => setV({ ...v, brand_name: e.target.value })} /></Field>
        <Field label="Help phone" hint="Shown on the page, for people who cannot use the form."><input className={inputClass} value={v.help_phone} onChange={(e) => setV({ ...v, help_phone: e.target.value })} /></Field>
        <Field label="Help email"><input className={inputClass} value={v.help_email} onChange={(e) => setV({ ...v, help_email: e.target.value })} /></Field>
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} />The page is open</label>
      <button className={`${primaryBtn} w-fit`} disabled={save.isPending || !v.brand_name.trim() || (v.enabled && !v.help_phone.trim() && !v.help_email.trim())} onClick={() => save.mutate()}>Save</button>
      {link && (
        <div className="flex flex-wrap items-center gap-2">
          <a href={link} target="_blank" rel="noreferrer" className="underline text-sky-700 break-all">{link}</a>
          <button className={lightBtn} onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Copied"), () => toast.error("Copy it by hand"))}>Copy link</button>
        </div>
      )}
    </>
  );
}

/** The report behind a case; nothing when the case did not come from the form. */
export function CaseReport({ caseId }: { caseId: string }) {
  const qc = useQueryClient();
  const key = ["fraud", "case-report", caseId];
  const path = `/v1/fraud-cases/${caseId}/report`;
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<FraudReport>("fraud", path).catch((e) => {
      if (e instanceof ApiException && e.status === 404) return null;
      throw e;
    }),
  });
  // Kept in this component only, so the details go when the row closes.
  const contact = useMutation({ mutationFn: () => api.get<ReportContact>("fraud", `${path}/contact`), onError: (e) => toast.error(errMessage(e, "The contact details could not be read")) });
  const given = useMutation({
    mutationFn: () => api.post("fraud", `${path}/documents-given`, {}),
    onSuccess: () => { toast.success("Recorded"); return qc.invalidateQueries({ queryKey: key }); },
    onError: (e) => toast.error(errMessage(e, "This could not be recorded")),
  });
  if (q.isError) return <p className="text-rose-600 text-[11px]">The public report could not be read.</p>;
  const r = q.data;
  if (!r) return null;
  const c = contact.data;
  const rows: DetailRow[] = [["Reference", r.reference], ["Brand", r.brand_name], ["Reported", KINDS[r.kind] ?? r.kind], ["Happened on", r.happened_on || "Not said"], ["Sent", when(r.created_at)],
    ["Written proof", !r.documents_wanted ? "Not asked for" : r.documents_given_at ? `Given ${when(r.documents_given_at)}` : "Asked for, not given yet"]];
  if (c) rows.push(["Name", c.name], ["Phone", c.phone || "None"], ["Email", c.email || "None"], ["Number concerned", c.line || "None"]);
  return (
    <div className="mt-2 flex flex-col gap-2 whitespace-normal text-[11px]">
      <p className="font-bold text-slate-800">Public report. Nobody has checked who sent it: confirm the person before you change a line.</p>
      <DetailList rows={rows} />
      <div className="flex flex-wrap gap-2">
        {!c && <button className={lightBtn} disabled={contact.isPending} onClick={() => contact.mutate()}>Show contact details</button>}
        {r.documents_wanted && !r.documents_given_at && <button className={lightBtn} disabled={given.isPending} onClick={() => given.mutate()}>Written proof was given</button>}
      </div>
    </div>
  );
}
