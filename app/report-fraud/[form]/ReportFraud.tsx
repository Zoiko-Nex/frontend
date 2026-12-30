"use client";

import React, { useEffect, useState } from "react";
import { ApiException, genUuid } from "@/lib/admin/client";
import { KINDS, needsLine, readPublicForm, sendReport, type PublicForm, type Submission } from "@/lib/admin/fraud-report";

const input = "w-full rounded-lg border border-slate-400 bg-white px-3 py-2.5 text-base text-slate-900 focus:outline-2 focus:outline-sky-700";
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

function Row({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-bold text-slate-900">{label}</label>
      {hint && <p id={`${id}-hint`} className="text-sm text-slate-600">{hint}</p>}
      {children}
    </div>
  );
}

function Help({ form }: { form: PublicForm }) {
  return (
    <p className="text-base text-slate-800">
      {form.help_phone && <>Call <a className="font-bold underline" href={`tel:${form.help_phone.replace(/[^+\d]/g, "")}`}>{form.help_phone}</a>{form.help_email ? " or email " : ""}</>}
      {form.help_email && <>{form.help_phone ? "" : "Email "}<a className="font-bold underline" href={`mailto:${form.help_email}`}>{form.help_email}</a></>}. It is free to report.
    </p>
  );
}

export function ReportFraud({ form }: { form: string }) {
  const [info, setInfo] = useState<PublicForm | null>(null);
  const [problem, setProblem] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [reference, setReference] = useState("");
  // One id for the whole page: pressing Send again cannot make a second report.
  const [v, setV] = useState<Submission>(() => ({ submission_id: genUuid(), kind: "", name: "", phone: "", email: "", line: "", happened_on: "", details: "", documents_wanted: false }));
  const set = (change: Partial<Submission>) => setV((old) => ({ ...old, ...change }));

  useEffect(() => {
    let live = true;
    readPublicForm(form).then((f) => live && setInfo(f), (e) => live && setProblem(
      e instanceof ApiException && e.status === 404 ? "This page is not open. Contact your phone company another way." : messageOf(e)));
    return () => { live = false; };
  }, [form]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.phone.trim() && !v.email.trim()) return setError("Give a phone or an email where we can reach you.");
    setError("");
    setSending(true);
    try {
      setReference((await sendReport(form, v)).reference);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-10">
      <h1 className="text-2xl font-bold text-slate-900">Report fraud{info ? ` to ${info.brand_name}` : ""}</h1>
      {problem && <p role="alert" className="text-base text-rose-700">{problem}</p>}
      {!info && !problem && <p role="status" className="text-base text-slate-600">Loading...</p>}
      {info && reference && (
        <div role="status" className="flex flex-col gap-3 rounded-lg border border-green-700 bg-green-50 p-5 text-base text-slate-900">
          <p className="font-bold">We have your report.</p>
          <p>Your reference is <span className="font-mono text-lg font-bold">{reference}</span>. Write it down: we ask for it when you contact us.</p>
          <p>Our team will look into it and contact you. We never ask for your password or a code.</p>
          <Help form={info} />
        </div>
      )}
      {info && !reference && !info.accepting && (
        <><p className="text-base text-slate-900">Reports cannot be sent online right now.</p><Help form={info} /></>
      )}
      {info && !reference && info.accepting && (
        <>
          <Help form={info} />
          <form onSubmit={submit} className="flex flex-col gap-5">
            <Row id="kind" label="What happened?">
              <select id="kind" required className={input} value={v.kind} onChange={(e) => set({ kind: e.target.value })}>
                <option value="">Choose one</option>
                {Object.entries(KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </Row>
            <Row id="line" label={needsLine(v.kind) ? "The number this is about" : "The number this is about, if any"}>
              <input id="line" type="tel" required={needsLine(v.kind)} className={input} value={v.line} onChange={(e) => set({ line: e.target.value })} />
            </Row>
            <Row id="name" label="Your name"><input id="name" required maxLength={200} autoComplete="name" className={input} value={v.name} onChange={(e) => set({ name: e.target.value })} /></Row>
            <Row id="phone" label="A phone we can reach you on" hint="Use another phone if yours stopped working. A phone or an email is enough.">
              <input id="phone" type="tel" aria-describedby="phone-hint" className={input} value={v.phone} onChange={(e) => set({ phone: e.target.value })} />
            </Row>
            <Row id="email" label="Your email"><input id="email" type="email" autoComplete="email" className={input} value={v.email} onChange={(e) => set({ email: e.target.value })} /></Row>
            <Row id="date" label="When did it happen? (if you know)"><input id="date" type="date" className={input} value={v.happened_on} onChange={(e) => set({ happened_on: e.target.value })} /></Row>
            <Row id="details" label="Tell us what happened" hint="Do not write passwords, codes, card numbers or your Social Security number.">
              <textarea id="details" required rows={6} maxLength={4000} aria-describedby="details-hint" className={input} value={v.details} onChange={(e) => set({ details: e.target.value })} />
            </Row>
            <label className="flex items-start gap-3 text-base text-slate-900">
              <input type="checkbox" className="mt-1 h-5 w-5" checked={v.documents_wanted} onChange={(e) => set({ documents_wanted: e.target.checked })} />
              Send me written proof of what happened, for the police or my bank. It is free.
            </label>
            {error && <p role="alert" className="text-base font-bold text-rose-700">{error}</p>}
            <button type="submit" disabled={sending} className="rounded-lg bg-sky-700 px-5 py-3 text-base font-bold text-white hover:bg-sky-800 disabled:opacity-60">{sending ? "Sending..." : "Send report"}</button>
          </form>
        </>
      )}
    </div>
  );
}
