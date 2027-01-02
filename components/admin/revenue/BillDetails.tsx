"use client";

/**
 * Who a brand's bills come from: the name customers know, and the company that
 * legally sells the service. The tenant states both. A bill keeps the details in
 * force when it was issued.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listOf } from "@/lib/admin/envelope";
import type { BillDetailsVersion } from "@/lib/admin/revenue";
import { Field, inputClass } from "@/components/admin/primitives";
import { report, usePeople, useRevenue } from "./context";
import { Notice, ReasonDialog, card, day, lightBtn, newKey, primaryBtn } from "./shared";

/** What the server accepts. */
const LOGO_BYTES = 200 * 1024;
const Logo = ({ data }: { data: string }) => (
  // eslint-disable-next-line @next/next/no-img-element -- the picture is in the answer itself
  <img src={`data:image/png;base64,${data}`} alt="Logo on the bill" className="max-h-14 max-w-60 object-contain object-left" />
);

type Text = Pick<BillDetailsVersion, "brand_name" | "legal_name" | "address" | "support_phone" | "support_email" | "website" | "note">;

const FIELDS: { key: keyof Text; label: string; hint?: string; long?: boolean }[] = [
  { key: "brand_name", label: "Brand name", hint: "Printed large at the top of the bill." },
  { key: "legal_name", label: "Company that sells the service", hint: "The full legal name in your customer terms. It can differ from the brand and from the company that signed with the carrier." },
  { key: "address", label: "Its address", long: true },
  { key: "support_phone", label: "Support phone", hint: "A phone or an email is needed, so customers can ask about a bill." },
  { key: "support_email", label: "Support email" },
  { key: "website", label: "Website (optional)" },
  { key: "note", label: "Text at the end of the bill (optional)", long: true },
];

/** Only the fields that are typed, never the rest of a saved version. */
const startFrom = (now: BillDetailsVersion | undefined, brandName: string) =>
  Object.fromEntries(FIELDS.map(({ key }) => [key, now ? now[key] : key === "brand_name" ? brandName : ""])) as Text;

export default function BillDetails({ brand, brandName }: { brand: string; brandName: string }) {
  const { client, tenant } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const [form, setForm] = useState<Text | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [saving, setSaving] = useState("");
  const key = ["revenue", tenant, "bill-details", brand];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => listOf<BillDetailsVersion>(await client.get("billing", `/v1/bill-details?brand_id=${brand}`), "data"),
  });
  const [now, ...before] = q.data ?? [];

  const save = useMutation({
    mutationFn: (reason: string) => client.post("billing", "/v1/bill-details", { brand_id: brand, ...form, ...((logo || now?.logo) && { logo }), reason }, { idempotencyKey: saving }),
    onSuccess: () => { toast.success("Saved. Bills issued from now on carry it."); setSaving(""); setForm(null); void qc.invalidateQueries({ queryKey: key }); },
    onError: report("The bill details could not be saved."),
  });

  if (q.isLoading) return <p className="text-xs text-slate-500">Loading…</p>;
  if (q.isError) return <Notice>The bill details could not be read.</Notice>;

  const pickLogo = (file?: File) => {
    if (!file) return;
    if (file.size > LOGO_BYTES) { toast.error("The logo is too big. Use a picture of at most 200 KB."); return; }
    const reader = new FileReader();
    reader.onload = () => setLogo(String(reader.result).split(",")[1] ?? null);
    reader.onerror = () => toast.error("The picture could not be read.");
    reader.readAsDataURL(file);
  };

  if (form) {
    const missing = !form.brand_name.trim() || !form.legal_name.trim() || !form.address.trim() || !(form.support_phone.trim() || form.support_email.trim());
    return (
      <section className={card}>
        <h3 className="text-slate-800 text-sm font-bold">Bill details</h3>
        {FIELDS.map(({ key: k, label, hint, long }) => {
          const props = { "aria-label": label, value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }), className: `${inputClass} max-w-lg` };
          return <Field key={k} label={label} hint={hint}>{long ? <textarea rows={3} {...props} /> : <input {...props} />}</Field>;
        })}
        <Field label="Logo (optional)" hint="PNG or JPEG, at most 200 KB and 1600 by 800 pixels. Printed above the brand name.">
          <input type="file" accept="image/png,image/jpeg" aria-label="Logo" onChange={(e) => pickLogo(e.target.files?.[0])} />
        </Field>
        {logo && <div className="flex flex-wrap items-center gap-3"><Logo data={logo} /><button className={lightBtn} onClick={() => setLogo(null)}>Remove the logo</button></div>}
        <div className="flex gap-2">
          <button className={primaryBtn} disabled={missing} onClick={() => setSaving(newKey())}>Save</button>
          <button className={lightBtn} onClick={() => setForm(null)}>Cancel</button>
        </div>
        {saving && <ReasonDialog title="Save bill details" subtitle="Bills already issued keep the details they were issued with." label="Where the company name comes from" confirmLabel="Save" pending={save.isPending} onClose={() => setSaving("")} onConfirm={(r) => save.mutate(r)} />}
      </section>
    );
  }
  return (
    <div className="self-stretch flex flex-col gap-4 text-xs text-slate-700">
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-slate-800 text-sm font-bold mr-auto">Bill details</h3>
          <button className={lightBtn} onClick={() => { setForm(startFrom(now, brandName)); setLogo(now?.logo || null); }}>{now ? "Change" : "Add"}</button>
        </div>
        {now ? (
          <>
            {now.logo && <Logo data={now.logo} />}
            <dl className="grid sm:grid-cols-2 gap-3">
              {FIELDS.filter((f) => now[f.key]).map((f) => (
                <div key={f.key}>
                  <dt className="text-[10px] text-slate-500">{f.label.replace(" (optional)", "")}</dt>
                  <dd className="text-slate-800 whitespace-pre-line break-words">{now[f.key]}</dd>
                </div>
              ))}
            </dl>
            <p className="text-slate-500">Version {now.details_version}, by {who(now.published_by)} on {day(now.created_at)}: {now.reason}</p>
          </>
        ) : <Notice>Not added yet. No bill of this brand can be issued until you add them.</Notice>}
      </section>
      {before.length > 0 && (
        <details className={card}>
          <summary className="cursor-pointer font-bold text-slate-800">Earlier versions ({before.length})</summary>
          {before.map((d) => (
            <p key={d.details_id} className="leading-5">Version {d.details_version}, {day(d.created_at)}: {d.brand_name}, sold by {d.legal_name}. <span className="text-slate-500">{who(d.published_by)}: {d.reason}</span></p>
          ))}
        </details>
      )}
    </div>
  );
}
