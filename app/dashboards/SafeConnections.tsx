"use client";

// Safe Connections line separation cases (47 CFR Part 64 Subpart II), for the
// trained handler only. The record holds no names, contact details or
// documents: the checklist says whether each element of a complete request
// was given. Numbers are shown masked. Lines named in a request have their
// SIM-change and port-out alerts held, so the account holder is not told.

import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { ENVELOPE, errMessage, listOf } from "@/lib/admin/envelope";

interface CaseLine {
  msisdn: string;
  role: string;
  protection_id?: string;
  sim_change_requested?: boolean;
  port_out_requested?: boolean;
  cancellation_requested?: boolean;
}

interface Checklist {
  relief_requested: boolean;
  names_provided: boolean;
  contact_method: string;
  contact_language: string;
  represented: boolean;
  representative_info_provided: boolean;
  in_care_affidavit: boolean;
  evidence_type: string;
}

interface SCCase {
  case_id: string;
  status: string;
  lines: CaseLine[];
  checklist: Checklist;
  missing: string[];
  overdue: boolean;
  account_locked?: boolean;
  auth_status: string;
  auth_method?: string;
  received_at: string;
  completed_at: string | null;
  due_at: string;
  submission_notice_at: string | null;
  outcome_notice_at: string | null;
  formal_notice_date_at: string | null;
  closed_at: string | null;
  close_reason?: string;
  alternatives_offered: boolean;
  dispose_after: string;
  disposed_at: string | null;
  retain_until?: string | null;
  retention_ref?: string;
  version: number;
}

interface Hold {
  hold_id: string;
  case_ref?: string;
  status: string;
  placed_at: string;
  version: number;
}

const ROLES: { value: string; label: string }[] = [
  { value: "SURVIVOR", label: "Survivor's line" },
  { value: "IN_CARE", label: "Line of a person in the survivor's care" },
  { value: "ABUSER", label: "Abuser's line" },
];

const CONTACT_METHODS: { value: string; label: string }[] = [
  { value: "", label: "Not given yet" },
  { value: "PHONE_CALL", label: "Phone call" },
  { value: "SMS", label: "Text message" },
  { value: "EMAIL", label: "Email" },
  { value: "MAIL", label: "Post" },
  { value: "IN_PERSON", label: "In person" },
];

const EVIDENCE: { value: string; label: string }[] = [
  { value: "", label: "Not given yet" },
  { value: "PROFESSIONAL_AFFIDAVIT", label: "Signed affidavit from a medical, mental health, social work, victim services or court professional" },
  { value: "POLICE_REPORT", label: "Police report" },
  { value: "STATEMENT_TO_COURT", label: "Police statement to a magistrate or judge" },
  { value: "CHARGING_DOCUMENT", label: "Charging document" },
  { value: "PROTECTIVE_ORDER", label: "Protective or restraining order" },
  { value: "MILITARY_PROTECTIVE_ORDER", label: "Military protective order" },
  { value: "OTHER_OFFICIAL_RECORD", label: "Other official record" },
];

const AUTH_METHODS: { value: string; label: string }[] = [
  { value: "ACCOUNT_HOLDER_STANDARD", label: "Our usual check for account holders and authorised users" },
  { value: "LINE_USER_CHECK", label: "A check that the survivor uses the line" },
];

const MISSING_LABEL: Record<string, string> = {
  relief_requested: "The survivor asks for the lines to be separated",
  "a line used by the survivor or a person in their care": "A line used by the survivor or a person in their care",
  in_care_affidavit: "Signed affidavit for the person in the survivor's care",
  names_provided: "The survivor's and abuser's names",
  contact_method: "How the survivor wants to be contacted",
  representative_info_provided: "The representative's name, relationship and statement",
  evidence_type: "Evidence of the abuse",
};

const CLOSE_REASONS: Record<string, { value: string; label: string }[]> = {
  NOT_FEASIBLE: [
    { value: "TECHNICAL", label: "Technically not possible" },
    { value: "OPERATIONAL", label: "Operationally not possible" },
  ],
  REJECTED: [
    { value: "INCOMPLETE", label: "The request is incomplete" },
    { value: "SUSPECTED_FRAUD", label: "Reasonable belief of fraud" },
    { value: "AUTHENTICATION_FAILED", label: "The survivor could not be authenticated" },
  ],
};

const STATUS_LABEL: Record<string, string> = {
  RECEIVED: "Waiting for missing items",
  COMPLETE: "Complete: separate the lines",
  SEPARATED: "Separated",
  NOT_FEASIBLE: "Not feasible",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
};

const input =
  "w-full bg-white border border-slate-300 rounded px-2 py-1.5 outline-none focus:border-sky-500 text-[11px]";
const darkBtn =
  "px-2.5 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded font-bold text-[11px] cursor-pointer";
const lightBtn =
  "px-2 py-1 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-slate-700 rounded font-bold text-[11px] cursor-pointer";

const CASES_KEY = ["safe-connections", "list"];

function masked(msisdn: string): string {
  return msisdn.length > 4 ? `ending ${msisdn.slice(-4)}` : msisdn;
}

// Deadlines are kept in New York time, the zone the backend uses for close of business.
function dueText(at: string): string {
  return new Date(at).toLocaleString(undefined, {
    timeZone: "America/New_York",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function timeLeft(at: string): string {
  const mins = Math.round((new Date(at).getTime() - Date.now()) / 60_000);
  const abs = Math.abs(mins);
  const span = abs < 60 ? `${abs} min` : abs < 48 * 60 ? `${Math.round(abs / 60)} h` : `${Math.round(abs / 1440)} days`;
  return mins >= 0 ? `in ${span}` : `${span} late`;
}

function when(at: string | null): string {
  return at ? new Date(at).toLocaleString() : "";
}

const emptyChecklist = (): Checklist => ({
  relief_requested: false,
  names_provided: false,
  contact_method: "",
  contact_language: "",
  represented: false,
  representative_info_provided: false,
  in_care_affidavit: false,
  evidence_type: "",
});

export default function SafeConnections() {
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [closed, setClosed] = useState(false);
  const status = closed ? "CLOSED" : "OPEN";
  const casesQ = useQuery({
    queryKey: [...CASES_KEY, status],
    queryFn: async () =>
      listOf<SCCase>(await api.get("customer", `/v1/safe-connections-cases?status=${status}&page_size=200`), ENVELOPE.lineProtection),
    refetchInterval: 60_000,
  });
  const cases = casesQ.data ?? [];

  return (
    <div className="flex flex-col gap-4 w-full">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-slate-800 text-sm">Safe Connections line separation</span>
          <button className={darkBtn} onClick={() => { setCreating(true); setSelected(null); }}>
            New request
          </button>
        </div>
        <p className="text-[11px] text-slate-600">
          A complete request must be done by close of business on the second business day after it is complete. An
          incomplete one must be answered within two business days of receipt. Do not ask for the account holder&apos;s
          consent, a payment, a credit check or a fee.
        </p>
        <p className="text-[11px] text-slate-600">
          Do not type names, contact details or document contents here. Tick that they were given and keep them in
          the restricted channel. Details are deleted automatically 90 days after receipt,
          unless a law enforcement request lets us keep them longer.
        </p>
      </div>

      {creating && (
        <NewCaseForm
          onDone={(id) => {
            setCreating(false);
            if (id) setSelected(id);
          }}
        />
      )}

      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-slate-700 text-xs">
            {closed ? "Closed requests, latest first" : "Open requests, nearest deadline first"}
          </span>
          <button className={lightBtn} onClick={() => { setClosed(!closed); setSelected(null); }}>
            {closed ? "Show open" : "Show closed"}
          </button>
        </div>
        {casesQ.isLoading ? (
          <div className="text-slate-400 italic text-[11px]">Loading...</div>
        ) : casesQ.isError ? (
          <p className="text-[11px] text-rose-600">{errMessage(casesQ.error, "Could not read the requests.")}</p>
        ) : cases.length === 0 ? (
          <p className="text-[11px] text-slate-500">{closed ? "No closed requests." : "No open requests."}</p>
        ) : (
          cases.map((c) => (
            <button
              key={c.case_id}
              onClick={() => { setSelected(c.case_id); setCreating(false); }}
              className={`text-left border rounded-lg p-2 flex flex-col gap-0.5 cursor-pointer ${
                c.overdue ? "border-rose-300 bg-rose-50" : selected === c.case_id ? "border-sky-400 bg-sky-50" : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div className="flex justify-between gap-2 text-[11px]">
                <span className="font-bold text-slate-800">{STATUS_LABEL[c.status] ?? c.status}</span>
                {closed ? (
                  <span className="text-slate-600">
                    Closed {when(c.closed_at)}{c.outcome_notice_at ? "" : " · outcome notice not given"}
                  </span>
                ) : (
                  <span className={c.overdue ? "font-bold text-rose-700" : "text-slate-600"}>
                    Due {dueText(c.due_at)} ({timeLeft(c.due_at)})
                  </span>
                )}
              </div>
              <span className="text-[10px] text-slate-500">
                {c.lines.length} {c.lines.length === 1 ? "line" : "lines"}: {c.lines.map((l) => masked(l.msisdn)).join(", ")}
                {!closed && c.missing.length > 0 ? ` · ${c.missing.length} missing` : ""}
              </span>
            </button>
          ))
        )}
      </div>

      {selected && <CaseDetail key={selected} caseId={selected} onClosed={() => setSelected(null)} />}
    </div>
  );
}

function ChecklistFields({ value, onChange, lines }: { value: Checklist; onChange: (c: Checklist) => void; lines: CaseLine[] }) {
  const set = <K extends keyof Checklist>(k: K, v: Checklist[K]) => onChange({ ...value, [k]: v });
  const inCare = lines.some((l) => l.role === "IN_CARE");
  const box = (k: "relief_requested" | "names_provided" | "represented" | "representative_info_provided" | "in_care_affidavit", label: string) => (
    <label className="flex items-start gap-1.5 text-[11px] text-slate-700">
      <input type="checkbox" checked={value[k]} onChange={(e) => set(k, e.target.checked)} className="mt-0.5" />
      {label}
    </label>
  );
  return (
    <div className="flex flex-col gap-1.5">
      {box("relief_requested", "The survivor asks for the lines to be separated")}
      {box("names_provided", "The survivor's and abuser's names were given")}
      {inCare && box("in_care_affidavit", "Signed affidavit received for the person in the survivor's care")}
      {box("represented", "A representative is making the request for the survivor")}
      {value.represented && box("representative_info_provided", "The representative gave their name, relationship and a statement that they assisted")}
      <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
        How the survivor wants to be contacted
        <select className={input} value={value.contact_method} onChange={(e) => set("contact_method", e.target.value)}>
          {CONTACT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </label>
      <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
        Language for notices (for example en or es)
        <input className={input} value={value.contact_language} onChange={(e) => set("contact_language", e.target.value)} maxLength={35} />
      </label>
      <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
        Evidence of the abuse received
        <select className={input} value={value.evidence_type} onChange={(e) => set("evidence_type", e.target.value)}>
          {EVIDENCE.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

function NewCaseForm({ onDone }: { onDone: (caseId?: string) => void }) {
  const qc = useQueryClient();
  const [lines, setLines] = useState<CaseLine[]>([{ msisdn: "", role: "SURVIVOR" }]);
  const [checklist, setChecklist] = useState<Checklist>(emptyChecklist());
  const [receivedAt, setReceivedAt] = useState("");

  const create = useMutation({
    mutationFn: () =>
      api.post<SCCase>("customer", "/v1/safe-connections-cases", {
        lines: lines.filter((l) => l.msisdn.trim()).map((l) => ({ msisdn: l.msisdn.trim(), role: l.role })),
        checklist,
        ...(receivedAt ? { received_at: new Date(receivedAt).toISOString() } : {}),
      }),
    onSuccess: (c) => {
      toast.success("Request recorded. Alerts on its protected lines are now held.");
      qc.invalidateQueries({ queryKey: CASES_KEY });
      onDone(c.case_id);
    },
    onError: (e) => toast.error(errMessage(e, "Could not record the request.")),
  });

  const setLine = (i: number, patch: Partial<CaseLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-3">
      <span className="font-bold text-slate-700 text-xs">New request</span>
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-bold text-slate-600">Lines in the request</span>
        {lines.map((l, i) => (
          <div key={i} className="flex gap-1.5">
            <input className={input} placeholder="Phone number" value={l.msisdn} onChange={(e) => setLine(i, { msisdn: e.target.value })} />
            <select className={input} value={l.role} onChange={(e) => setLine(i, { role: e.target.value })}>
              {ROLES.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
            {lines.length > 1 && (
              <button className={lightBtn} onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</button>
            )}
          </div>
        ))}
        <button className={`${lightBtn} self-start`} onClick={() => setLines([...lines, { msisdn: "", role: "SURVIVOR" }])}>
          Add a line
        </button>
      </div>
      <ChecklistFields value={checklist} onChange={setChecklist} lines={lines} />
      <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
        When the request was received (leave empty for now)
        <input type="datetime-local" className={input} value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} />
      </label>
      <div className="flex gap-1.5">
        <button className={darkBtn} disabled={create.isPending || !lines.some((l) => l.msisdn.trim())} onClick={() => create.mutate()}>
          Record request
        </button>
        <button className={lightBtn} onClick={() => onDone()}>Cancel</button>
      </div>
    </div>
  );
}

function CaseDetail({ caseId, onClosed }: { caseId: string; onClosed: () => void }) {
  const qc = useQueryClient();
  const key = ["safe-connections", "case", caseId];
  const caseQ = useQuery({ queryKey: key, queryFn: () => api.get<SCCase>("customer", `/v1/safe-connections-cases/${caseId}`) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: CASES_KEY });
  };

  if (caseQ.isLoading) return <div className="text-slate-400 italic text-[11px]">Loading the request...</div>;
  if (caseQ.isError || !caseQ.data) {
    return <p className="text-[11px] text-rose-600">{errMessage(caseQ.error, "Could not read the request.")}</p>;
  }
  const c = caseQ.data;
  const open = c.status === "RECEIVED" || c.status === "COMPLETE";

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-3">
      <div className="flex justify-between gap-2">
        <span className="font-bold text-slate-800 text-sm">{STATUS_LABEL[c.status] ?? c.status}</span>
        {open && (
          <span className={c.overdue ? "font-bold text-rose-700 text-[11px]" : "text-slate-600 text-[11px]"}>
            Due {dueText(c.due_at)} ({timeLeft(c.due_at)})
          </span>
        )}
      </div>
      <div className="text-[10px] text-slate-500 flex flex-col">
        <span>Received {when(c.received_at)}{c.completed_at ? ` · complete ${when(c.completed_at)}` : ""}</span>
        <span>
          {c.disposed_at ? `Details deleted ${when(c.disposed_at)}` : c.retain_until
              ? `Details kept until ${when(c.retain_until)} for a law enforcement request (${c.retention_ref})`
              : `Details deleted automatically after ${when(c.dispose_after)}`}
        </span>
      </div>

      {open && c.missing.length > 0 && !c.disposed_at && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-2 text-[11px] text-amber-900">
          <span className="font-bold">Still missing for a complete request:</span>
          <ul className="list-disc ml-4">
            {c.missing.map((m) => (
              <li key={m}>{MISSING_LABEL[m] ?? m}</li>
            ))}
          </ul>
          <span>If it stays incomplete, reject it before the deadline and say how to complete it.</span>
        </div>
      )}

      {c.account_locked && (
        <p className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2">
          SIM changes, port-outs and cancellations are blocked on every line of this account, and the account cannot be
          closed, until this request is closed. Only the changes ticked below go through. Finish those changes before you close it.
        </p>
      )}
      <LinesSection lines={c.lines} caseId={c.case_id} />
      {open && <EditSection c={c} onSaved={refresh} />}
      {!c.disposed_at && <NoticesSection c={c} onSaved={refresh} />}
      {!c.disposed_at && <RetentionSection c={c} onSaved={refresh} />}
      {open && <CloseSection c={c} onSaved={() => { refresh(); onClosed(); }} />}
      {!open && (
        <p className="text-[11px] text-slate-600">
          Closed {when(c.closed_at)}{c.close_reason ? ` (${c.close_reason.toLowerCase().replace(/_/g, " ")})` : ""}.
          {c.alternatives_offered ? " Alternatives were offered." : ""}
        </p>
      )}
    </div>
  );
}

function LinesSection({ lines, caseId }: { lines: CaseLine[]; caseId: string }) {
  if (lines.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-bold text-slate-600">Lines</span>
      {lines.map((l) => (
        <div key={l.msisdn} className="border border-slate-200 rounded-lg p-2 flex flex-col gap-1">
          <span className="text-[11px] text-slate-700">
            {ROLES.find((r) => r.value === l.role)?.label ?? l.role}, {masked(l.msisdn)}
          </span>
          {l.protection_id ? (
            <HoldStatus protectionId={l.protection_id} caseId={caseId} />
          ) : (
            <span className="text-[10px] text-slate-500">Not a protected line here, so no alert hold could be placed.</span>
          )}
        </div>
      ))}
    </div>
  );
}

function HoldStatus({ protectionId, caseId }: { protectionId: string; caseId: string }) {
  const qc = useQueryClient();
  const key = ["safe-connections", "holds", protectionId];
  const holdsQ = useQuery({
    queryKey: key,
    queryFn: async () =>
      listOf<Hold>(await api.get("customer", `/v1/line-protections/${protectionId}/alert-holds`), ENVELOPE.lineProtection),
  });
  const [note, setNote] = useState("");
  const active = (holdsQ.data ?? []).find((h) => h.status === "ACTIVE");
  const release = useMutation({
    mutationFn: (h: Hold) => api.post("customer", `/v1/line-alert-holds/${h.hold_id}/release`, { version: h.version, note: note.trim() }),
    onSuccess: () => {
      toast.success("Alerts on this line resume.");
      setNote("");
      qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => toast.error(errMessage(e, "Could not release the hold.")),
  });

  if (holdsQ.isLoading) return null;
  if (holdsQ.isError) return <span className="text-[10px] text-rose-600">{errMessage(holdsQ.error, "Could not read the hold.")}</span>;
  if (!active) return <span className="text-[10px] text-slate-500">Alerts are not held on this line.</span>;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] text-emerald-700">
        SIM-change and port-out alerts are held{active.case_ref === caseId ? " for this request" : " (another request)"} since {when(active.placed_at)}.
      </span>
      <div className="flex gap-1.5">
        <input className={input} placeholder="Why alerts can resume (required)" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className={lightBtn} disabled={!note.trim() || release.isPending} onClick={() => release.mutate(active)}>
          Release hold
        </button>
      </div>
    </div>
  );
}

function EditSection({ c, onSaved }: { c: SCCase; onSaved: () => void }) {
  const [checklist, setChecklist] = useState<Checklist>(c.checklist);
  const [authStatus, setAuthStatus] = useState(c.auth_status);
  const [authMethod, setAuthMethod] = useState(c.auth_method ?? "");
  const [lines, setLines] = useState<CaseLine[]>(c.lines);
  const changeable = lines.filter((l) => l.role !== "ABUSER");
  const setChange = (msisdn: string, patch: Partial<CaseLine>) =>
    setLines(lines.map((l) => (l.msisdn === msisdn ? { ...l, ...patch } : l)));
  const save = useMutation({
    mutationFn: () =>
      api.patch("customer", `/v1/safe-connections-cases/${c.case_id}`, {
        version: c.version,
        checklist,
        auth_status: authStatus,
        ...(authMethod ? { auth_method: authMethod } : {}),
        line_changes: changeable.map((l) => ({
          msisdn: l.msisdn,
          sim_change_requested: !!l.sim_change_requested,
          port_out_requested: !!l.port_out_requested,
          cancellation_requested: !!l.cancellation_requested,
        })),
      }),
    onSuccess: () => {
      toast.success("Saved.");
      onSaved();
    },
    onError: (e) => toast.error(errMessage(e, "Could not save. Reload the request and try again.")),
  });
  return (
    <div className="flex flex-col gap-2 border-t border-slate-100 pt-2">
      <span className="text-[11px] font-bold text-slate-600">Request details</span>
      <ChecklistFields value={checklist} onChange={setChecklist} lines={c.lines} />
      {changeable.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-bold text-slate-600">Changes this separation needs</span>
          {changeable.map((l) => (
            <div key={l.msisdn} className="flex flex-wrap items-center gap-3 text-[11px] text-slate-700">
              <span>Line {masked(l.msisdn)}</span>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={!!l.sim_change_requested}
                  onChange={(e) => setChange(l.msisdn, { sim_change_requested: e.target.checked })}
                />
                New SIM
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={!!l.port_out_requested}
                  onChange={(e) => setChange(l.msisdn, { port_out_requested: e.target.checked })}
                />
                Move the number to another carrier
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={!!l.cancellation_requested}
                  onChange={(e) => setChange(l.msisdn, { cancellation_requested: e.target.checked })}
                />
                Cancel this line
              </label>
            </div>
          ))}
          <p className="text-[10px] text-slate-500">Ticked changes go through any lock once the survivor is verified.</p>
        </div>
      )}
      <span className="text-[11px] font-bold text-slate-600">Authenticating the survivor</span>
      <select className={input} value={authStatus} onChange={(e) => setAuthStatus(e.target.value)}>
        <option value="PENDING">Not done yet</option>
        <option value="VERIFIED">Verified</option>
        <option value="FAILED">Could not be verified</option>
      </select>
      {authStatus !== "PENDING" && (
        <select className={input} value={authMethod} onChange={(e) => setAuthMethod(e.target.value)}>
          <option value="">How it was checked</option>
          {AUTH_METHODS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      )}
      <p className="text-[10px] text-slate-500">
        Do not contact whoever wrote the evidence, and do not judge whether the abuse happened. Only check the
        document is genuine.
      </p>
      <button className={`${darkBtn} self-start`} disabled={save.isPending || (authStatus !== "PENDING" && !authMethod)} onClick={() => save.mutate()}>
        Save
      </button>
    </div>
  );
}

function NoticesSection({ c, onSaved }: { c: SCCase; onSaved: () => void }) {
  const open = c.status === "RECEIVED" || c.status === "COMPLETE";
  const record = useMutation({
    mutationFn: (kind: string) => api.post("customer", `/v1/safe-connections-cases/${c.case_id}/notices`, { version: c.version, kind }),
    onSuccess: () => {
      toast.success("Notice recorded.");
      onSaved();
    },
    onError: (e) => toast.error(errMessage(e, "Could not record the notice.")),
  });
  const row = (kind: string, label: string, at: string | null, enabled: boolean) => (
    <div className="flex justify-between items-center gap-2 text-[11px] text-slate-700">
      <span>{label}</span>
      {at ? (
        <span className="text-emerald-700">Given {when(at)}</span>
      ) : (
        <button className={lightBtn} disabled={!enabled || record.isPending} onClick={() => record.mutate(kind)}>
          Mark as given now
        </button>
      )}
    </div>
  );
  return (
    <div className="flex flex-col gap-1.5 border-t border-slate-100 pt-2">
      <span className="text-[11px] font-bold text-slate-600">Notices to the survivor (by the way and in the language they chose)</span>
      {row("SUBMISSION", "We may contact them to confirm, or if we cannot separate the lines", c.submission_notice_at, true)}
      {row("FORMAL_NOTICE_DATE", "The date the account holder or abuser will be formally notified", c.formal_notice_date_at, true)}
      {row("OUTCOME", "The outcome of the request", c.outcome_notice_at, !open)}
    </div>
  );
}

function CloseSection({ c, onSaved }: { c: SCCase; onSaved: () => void }) {
  const [outcome, setOutcome] = useState("");
  const [reason, setReason] = useState("");
  const [alternatives, setAlternatives] = useState(false);
  const needsReason = outcome === "NOT_FEASIBLE" || outcome === "REJECTED";
  const canSeparate = c.status === "COMPLETE" && c.auth_status === "VERIFIED";
  const close = useMutation({
    mutationFn: () =>
      api.post("customer", `/v1/safe-connections-cases/${c.case_id}/close`, {
        version: c.version,
        outcome,
        ...(needsReason ? { reason, alternatives_offered: alternatives } : {}),
      }),
    onSuccess: () => {
      toast.success("Request closed. Find it under Show closed to record the outcome notice. Alert holds stay until released.");
      onSaved();
    },
    onError: (e) => toast.error(errMessage(e, "Could not close the request.")),
  });
  const ready = outcome !== "" && (!needsReason || (reason !== "" && alternatives)) && (outcome !== "SEPARATED" || canSeparate);
  return (
    <div className="flex flex-col gap-1.5 border-t border-slate-100 pt-2">
      <span className="text-[11px] font-bold text-slate-600">Close the request</span>
      <select className={input} value={outcome} onChange={(e) => { setOutcome(e.target.value); setReason(""); }}>
        <option value="">Choose the outcome</option>
        <option value="SEPARATED" disabled={!canSeparate}>
          Lines separated{canSeparate ? "" : " (needs a complete request and a verified survivor)"}
        </option>
        <option value="NOT_FEASIBLE">Cannot be done</option>
        <option value="REJECTED">Rejected</option>
        <option value="WITHDRAWN">Withdrawn by the survivor</option>
      </select>
      {needsReason && (
        <>
          <select className={input} value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Why</option>
            {CLOSE_REASONS[outcome].map((r) => (
              <option key={r.value} value={r.value}>{r.label}</option>
            ))}
          </select>
          <label className="flex items-start gap-1.5 text-[11px] text-slate-700">
            <input type="checkbox" checked={alternatives} onChange={(e) => setAlternatives(e.target.checked)} className="mt-0.5" />
            I told the survivor the other options, including starting a new account of their own
            {outcome === "REJECTED" ? ", and how to complete or resubmit the request" : ""}
          </label>
        </>
      )}
      <button className={`${darkBtn} self-start`} disabled={!ready || close.isPending} onClick={() => close.mutate()}>
        Close request
      </button>
    </div>
  );
}

// 47 CFR 64.6401(d)(2): the record may be kept past 90 days only for a legitimate law enforcement request.
function RetentionSection({ c, onSaved }: { c: SCCase; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [ref, setRef] = useState(c.retention_ref ?? "");
  const [until, setUntil] = useState("");
  const save = useMutation({
    mutationFn: (end: boolean) =>
      end
        ? api.post("customer", `/v1/safe-connections-cases/${c.case_id}/retention/end`, { version: c.version })
        : api.post("customer", `/v1/safe-connections-cases/${c.case_id}/retention`, {
            version: c.version,
            request_ref: ref.trim(),
            retain_until: new Date(until).toISOString(),
          }),
    onSuccess: () => {
      toast.success("Saved.");
      setEditing(false);
      onSaved();
    },
    onError: (e) => toast.error(errMessage(e, "Could not change how long the record is kept.")),
  });
  return (
    <div className="flex flex-col gap-1.5 border-t border-slate-100 pt-2">
      <span className="text-[11px] font-bold text-slate-600">Law enforcement request</span>
      {editing ? (
        <>
          <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
            Reference of the request (no names)
            <input className={input} maxLength={64} value={ref} onChange={(e) => setRef(e.target.value)} />
          </label>
          <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
            Keep the details until (after {when(c.dispose_after)})
            <input type="datetime-local" className={input} value={until} onChange={(e) => setUntil(e.target.value)} />
          </label>
          <div className="flex gap-1.5">
            <button className={darkBtn} disabled={!ref.trim() || !until || save.isPending} onClick={() => save.mutate(false)}>
              Keep the details
            </button>
            <button className={lightBtn} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </>
      ) : (
        <div className="flex gap-1.5">
          <button className={lightBtn} onClick={() => setEditing(true)}>
            {c.retain_until ? "Change the date" : "Keep the details past 90 days"}
          </button>
          {c.retain_until && (
            <button className={lightBtn} disabled={save.isPending} onClick={() => save.mutate(true)}>
              Stop keeping them
            </button>
          )}
        </div>
      )}
    </div>
  );
}
