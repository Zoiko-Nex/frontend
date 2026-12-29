"use client";

// SIM stock from the carrier's delivery files (backend #192). A file is read
// and checked first, then staged for review; SIMs enter stock only when the
// batch is approved, and each is still verified with the carrier before it can
// be reserved. ICCIDs are shown by their last four digits.

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { ENVELOPE, errMessage, listOf } from "@/lib/admin/envelope";

/** The provider whose files the backend can read (its provider catalogue). */
const FILE_PROVIDER = "mvnoc_sftp";
const SIM_FOLDER = "sim_out";

interface FileConnector {
  connector_id: string;
  connector_name: string;
  provider_name: string;
}

interface FileEntry {
  name: string;
  size_bytes: number;
  modified_at: string;
  is_dir: boolean;
}

interface BatchRequest {
  batch_reference: string;
  source_file_name: string;
  rows: { iccid: string; sim_type: string; on_carrier_line?: boolean }[];
}

interface CheckedFile {
  batch: BatchRequest;
  line_report: { report_date: string; lines: number };
  rows: number;
  on_carrier_line: number;
}

interface Batch {
  batch_id: string;
  batch_reference: string;
  source_account: string;
  source_file_name: string;
  total_rows: number;
  accepted_rows: number;
  quarantined_rows: number;
  duplicate_rows: number;
  published_rows: number | null;
  already_held_rows: number | null;
  refused_other_tenant: number | null;
  status: string;
  staged_by: string;
  decided_by?: string;
  decided_at: string | null;
  decision_note?: string;
  version: number;
  created_at: string;
}

interface BatchRow {
  row_id: string;
  row_number: number;
  iccid: string;
  provider_status?: string;
  reason?: string;
}

interface StockLine {
  status: string;
  provider_verification: string;
  sim_type: string;
  count: number;
}

const STATUS_LABEL: Record<string, string> = {
  STAGED: "Waiting for review",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

const REASON_LABEL: Record<string, string> = {
  ON_CARRIER_LINE: "Already on a line at the carrier",
  INVALID_ICCID: "The SIM number is not valid",
  INVALID_SIM_TYPE: "Physical SIM or eSIM could not be told",
  HELD_BY_ANOTHER_TENANT: "Held by another company",
  HELD_BY_ANOTHER_BRAND: "Held by another of your brands",
  DUPLICATE_IN_FILE: "Repeated in the file",
};

const STOCK_LABEL: Record<string, string> = {
  INVENTORY: "In stock",
  ASSIGNED: "Assigned",
  ACTIVATED: "Active",
  SUSPENDED: "Suspended",
  TERMINATED: "Ended",
  REPLACED: "Replaced",
  UNVERIFIED: "not checked with the carrier yet",
  VERIFIED: "checked with the carrier",
  REJECTED: "refused by the carrier check",
};

const card = "bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-2";
const darkBtn =
  "px-2.5 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded font-bold text-[11px] cursor-pointer";
const lightBtn =
  "px-2 py-1 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 text-slate-700 rounded font-bold text-[11px] cursor-pointer";
const field =
  "w-full bg-white border border-slate-300 rounded px-2 py-1.5 outline-none focus:border-sky-500 text-[11px]";

const BATCHES_KEY = ["sim-inventory", "batches"];
const STOCK_KEY = ["sim-inventory", "summary"];

const simType = (t: string) => (t === "ESIM" ? "eSIM" : t === "PHYSICAL" ? "Physical SIM" : t);
const lastFour = (iccid: string) => (iccid.length > 4 ? `ending ${iccid.slice(-4)}` : iccid);
const day = (at: string) => new Date(at).toLocaleDateString();

/** Whole days since a YYYY-MM-DD date, in UTC. */
function daysSince(date: string): number {
  return Math.floor((Date.now() - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
}

function Message({ children, error = false }: { children: React.ReactNode; error?: boolean }) {
  return <p className={`text-[11px] ${error ? "text-rose-600" : "text-slate-500"}`}>{children}</p>;
}

export default function SimInventory() {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-4 w-full">
      <Stock />
      <CarrierFiles onStaged={setSelected} />
      <Batches selected={selected} onSelect={setSelected} />
      {selected && <BatchDetail key={selected} batchId={selected} />}
    </div>
  );
}

function Stock() {
  const stockQ = useQuery({
    queryKey: STOCK_KEY,
    queryFn: async () => listOf<StockLine>(await api.get("order", "/v1/sim-inventory/summary"), ENVELOPE.simStock),
  });
  const lines = stockQ.data ?? [];
  return (
    <div className={card}>
      <span className="font-bold text-slate-800 text-sm">SIM stock</span>
      {stockQ.isLoading ? (
        <Message>Loading...</Message>
      ) : stockQ.isError ? (
        <Message error>{errMessage(stockQ.error, "Could not read the stock.")}</Message>
      ) : lines.length === 0 ? (
        <Message>No SIMs in stock yet. Load them from a carrier file below.</Message>
      ) : (
        <ul className="text-[11px] text-slate-700 flex flex-col gap-0.5">
          {lines.map((l) => (
            <li key={`${l.status}-${l.provider_verification}-${l.sim_type}`}>
              <span className="font-bold">{l.count.toLocaleString()}</span> {simType(l.sim_type)}:{" "}
              {STOCK_LABEL[l.status] ?? l.status}, {STOCK_LABEL[l.provider_verification] ?? l.provider_verification}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CarrierFiles({ onStaged }: { onStaged: (batchId: string) => void }) {
  const connectorsQ = useQuery({
    queryKey: ["sim-inventory", "connectors"],
    queryFn: async () =>
      listOf<FileConnector>(await api.get("integration", "/v1/connectors"), ENVELOPE.connectors).filter(
        (c) => c.provider_name === FILE_PROVIDER,
      ),
  });
  const connectors = connectorsQ.data ?? [];
  return (
    <div className={card}>
      <span className="font-bold text-slate-800 text-sm">Load SIMs from a carrier file</span>
      <Message>
        Each file is one SIM order the carrier delivered. Checking a file changes nothing: it counts the SIMs and finds
        those already on a line.
      </Message>
      {connectorsQ.isLoading ? (
        <Message>Loading...</Message>
      ) : connectorsQ.isError ? (
        <Message error>{errMessage(connectorsQ.error, "Could not read the connections.")}</Message>
      ) : connectors.length === 0 ? (
        <Message>No carrier file server is connected. Set it up in Integrations first.</Message>
      ) : (
        connectors.map((c) => (
          <ConnectorFiles key={c.connector_id} connector={c} showName={connectors.length > 1} onStaged={onStaged} />
        ))
      )}
    </div>
  );
}

function ConnectorFiles({
  connector,
  showName,
  onStaged,
}: {
  connector: FileConnector;
  showName: boolean;
  onStaged: (batchId: string) => void;
}) {
  const qc = useQueryClient();
  const base = `/v1/connectors/${encodeURIComponent(connector.connector_id)}/sftp`;
  const [allFiles, setAllFiles] = useState(false);
  const [checked, setChecked] = useState<{ file: string; result: CheckedFile } | null>(null);

  const filesQ = useQuery({
    queryKey: ["sim-inventory", "files", connector.connector_id],
    queryFn: async () =>
      listOf<FileEntry>(await api.get("integration", `${base}/files?path=${SIM_FOLDER}`), ENVELOPE.sftpEntries)
        .filter((f) => !f.is_dir)
        .sort((a, b) => b.modified_at.localeCompare(a.modified_at)),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const files = filesQ.data ?? [];
  const shown = allFiles ? files : files.filter((f) => f.name.toLowerCase().endsWith(".csv"));

  const check = useMutation({
    mutationFn: (file: string) =>
      api.get<CheckedFile>("integration", `${base}/sim-batch?path=${encodeURIComponent(`${SIM_FOLDER}/${file}`)}`),
    onMutate: () => setChecked(null),
    onSuccess: (result, file) => setChecked({ file, result }),
    onError: (e) => toast.error(errMessage(e, "Could not check the file.")),
  });

  const stage = useMutation({
    mutationFn: (batch: BatchRequest) =>
      api.post<Batch>("order", "/v1/sim-inventory/batches", batch, { idempotencyKey: api.uuid() }),
    onSuccess: (b) => {
      if (b.status === "STAGED") toast.success("Ready for review. Nothing is in stock yet.");
      else toast.info(`This file was already ${(STATUS_LABEL[b.status] ?? b.status).toLowerCase()}.`);
      setChecked(null);
      qc.invalidateQueries({ queryKey: BATCHES_KEY });
      onStaged(b.batch_id);
    },
    onError: (e) => toast.error(errMessage(e, "Could not send the file for review.")),
  });

  return (
    <div className="flex flex-col gap-1.5">
      {showName && <span className="font-bold text-slate-700 text-[11px]">{connector.connector_name}</span>}
      {filesQ.isLoading ? (
        <Message>Reading the carrier&apos;s files...</Message>
      ) : filesQ.isError ? (
        <div className="flex items-center gap-2">
          <Message error>{errMessage(filesQ.error, "Could not read the carrier's files.")}</Message>
          <button className={lightBtn} onClick={() => filesQ.refetch()}>Try again</button>
        </div>
      ) : (
        <>
          {shown.length === 0 && <Message>No SIM files found.</Message>}
          {shown.map((f) => (
            <div key={f.name} className="border border-slate-200 rounded-lg p-2 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-800 break-all">
                  {f.name} <span className="text-slate-500">({day(f.modified_at)})</span>
                </span>
                <button className={lightBtn} disabled={check.isPending || stage.isPending} onClick={() => check.mutate(f.name)}>
                  {check.isPending && check.variables === f.name ? "Checking..." : "Check"}
                </button>
              </div>
              {checked?.file === f.name && (
                <CheckResult result={checked.result} busy={stage.isPending} onStage={() => stage.mutate(checked.result.batch)} />
              )}
            </div>
          ))}
          {files.length !== files.filter((f) => f.name.toLowerCase().endsWith(".csv")).length && (
            <button className={`${lightBtn} self-start`} onClick={() => setAllFiles(!allFiles)}>
              {allFiles ? "Show .csv files only" : "Show other files too"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function CheckResult({ result, busy, onStage }: { result: CheckedFile; busy: boolean; onStage: () => void }) {
  const types = new Map<string, number>();
  for (const r of result.batch.rows) types.set(r.sim_type, (types.get(r.sim_type) ?? 0) + 1);
  const age = daysSince(result.line_report.report_date);
  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 flex flex-col gap-1 text-[11px] text-slate-700">
      <span>
        <span className="font-bold">{result.rows.toLocaleString()} SIMs</span> (
        {[...types].map(([t, n]) => `${n.toLocaleString()} ${t ? simType(t) : "of unknown type"}`).join(", ")})
      </span>
      <span>
        {result.on_carrier_line.toLocaleString()} already on a line, from the carrier&apos;s report of{" "}
        {result.line_report.report_date}. They will be set aside.
      </span>
      {age > 2 && (
        <span className="text-amber-800 font-bold">
          That report is {age} days old, so newer lines are not counted. Ask the carrier for the latest report first.
        </span>
      )}
      <button className={`${darkBtn} self-start`} disabled={busy} onClick={onStage}>
        {busy ? "Sending..." : "Send for review"}
      </button>
    </div>
  );
}

function Batches({ selected, onSelect }: { selected: string | null; onSelect: (id: string) => void }) {
  const batchesQ = useQuery({
    queryKey: BATCHES_KEY,
    queryFn: async () => listOf<Batch>(await api.get("order", "/v1/sim-inventory/batches?page_size=50"), ENVELOPE.simBatches),
  });
  const batches = batchesQ.data ?? [];
  return (
    <div className={card}>
      <span className="font-bold text-slate-800 text-sm">Loaded files, latest first</span>
      {batchesQ.isLoading ? (
        <Message>Loading...</Message>
      ) : batchesQ.isError ? (
        <Message error>{errMessage(batchesQ.error, "Could not read the loaded files.")}</Message>
      ) : batches.length === 0 ? (
        <Message>No file has been sent for review yet.</Message>
      ) : (
        batches.map((b) => (
          <button
            key={b.batch_id}
            onClick={() => onSelect(b.batch_id)}
            className={`text-left border rounded-lg p-2 flex justify-between gap-2 text-[11px] cursor-pointer ${
              selected === b.batch_id ? "border-sky-400 bg-sky-50" : "border-slate-200 hover:bg-slate-50"
            }`}
          >
            <span className="text-slate-800 break-all">
              {b.source_file_name} <span className="text-slate-500">({b.total_rows.toLocaleString()} SIMs)</span>
            </span>
            <span className={`shrink-0 font-bold ${b.status === "STAGED" ? "text-amber-700" : "text-slate-600"}`}>
              {STATUS_LABEL[b.status] ?? b.status}
            </span>
          </button>
        ))
      )}
    </div>
  );
}

function BatchDetail({ batchId }: { batchId: string }) {
  const qc = useQueryClient();
  const path = `/v1/sim-inventory/batches/${encodeURIComponent(batchId)}`;
  const key = ["sim-inventory", "batch", batchId];
  const [note, setNote] = useState("");
  const batchQ = useQuery({ queryKey: key, queryFn: () => api.get<Batch>("order", path) });
  const decide = useMutation({
    mutationFn: ({ action, version }: { action: "approve" | "reject"; version: number }) =>
      api.post<Batch>("order", `${path}/${action}`, { version, note: note.trim() }, { idempotencyKey: api.uuid() }),
    onSuccess: (b) => {
      toast.success(
        b.status === "APPROVED" ? `${(b.published_rows ?? 0).toLocaleString()} SIMs added to stock.` : "Rejected. Nothing was added to stock.",
      );
      setNote("");
    },
    onError: (e) => toast.error(errMessage(e, "Could not save the decision.")),
    // Also after a refusal: someone else may have decided it first.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: BATCHES_KEY });
      qc.invalidateQueries({ queryKey: STOCK_KEY });
    },
  });

  if (batchQ.isLoading) return <Message>Loading the file...</Message>;
  if (batchQ.isError || !batchQ.data) return <Message error>{errMessage(batchQ.error, "Could not read the file.")}</Message>;
  const b = batchQ.data;
  const decideBtn = (action: "approve" | "reject", label: string, style: string, blocked = false) => (
    <button
      className={style}
      disabled={blocked || decide.isPending || !note.trim()}
      onClick={() => decide.mutate({ action, version: b.version })}
    >
      {label}
    </button>
  );

  return (
    <div className={card}>
      <div className="flex justify-between gap-2">
        <span className="font-bold text-slate-800 text-sm break-all">{b.source_file_name}</span>
        <span className="font-bold text-slate-600 text-[11px] shrink-0">{STATUS_LABEL[b.status] ?? b.status}</span>
      </div>
      <span className="text-[10px] text-slate-500">
        {b.source_account} · sent by {b.staged_by} on {new Date(b.created_at).toLocaleString()}
      </span>
      <ul className="text-[11px] text-slate-700 flex flex-col gap-0.5">
        <li><span className="font-bold">{b.accepted_rows.toLocaleString()}</span> can go into stock</li>
        <li><span className="font-bold">{b.quarantined_rows.toLocaleString()}</span> set aside</li>
        <li><span className="font-bold">{b.duplicate_rows.toLocaleString()}</span> repeated in the file</li>
      </ul>
      {b.quarantined_rows > 0 && <SetAside path={path} batchId={batchId} total={b.quarantined_rows} />}
      {b.status === "STAGED" ? (
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
            Why you approve or reject this file
            <input className={field} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)}
              placeholder="For example: the count matches the carrier's order" />
          </label>
          <div className="flex gap-1.5">
            {decideBtn("approve", `Add ${b.accepted_rows.toLocaleString()} SIMs to stock`, darkBtn, b.accepted_rows === 0)}
            {decideBtn("reject", "Reject", lightBtn)}
          </div>
          <Message>Approving activates nothing. Each SIM is checked with the carrier before it can be given to a customer.</Message>
        </div>
      ) : (
        <div className="text-[11px] text-slate-700 flex flex-col gap-0.5">
          <span>
            Decided by {b.decided_by} on {b.decided_at ? new Date(b.decided_at).toLocaleString() : ""}: {b.decision_note}
          </span>
          {b.status === "APPROVED" && (
            <span>
              {(b.published_rows ?? 0).toLocaleString()} added, {(b.already_held_rows ?? 0).toLocaleString()} already in stock,{" "}
              {(b.refused_other_tenant ?? 0).toLocaleString()} refused because someone else holds them.
            </span>
          )}
        </div>
      )}
    </div>
  );
}

const SET_ASIDE_PAGE = 50;

function SetAside({ path, batchId, total }: { path: string; batchId: string; total: number }) {
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const rowsQ = useQuery({
    queryKey: ["sim-inventory", "batch", batchId, "set-aside", offset],
    queryFn: async () =>
      listOf<BatchRow>(
        await api.get("order", `${path}/rows?outcome=QUARANTINED&page_size=${SET_ASIDE_PAGE}&offset=${offset}`),
        ENVELOPE.simBatches,
      ),
    enabled: open,
  });
  if (!open) {
    return <button className={`${lightBtn} self-start`} onClick={() => setOpen(true)}>Show the SIMs set aside</button>;
  }
  return (
    <div className="border border-slate-200 rounded-lg p-2 flex flex-col gap-1 text-[11px] text-slate-700">
      {rowsQ.isLoading ? (
        <Message>Loading...</Message>
      ) : rowsQ.isError ? (
        <Message error>{errMessage(rowsQ.error, "Could not read the SIMs set aside.")}</Message>
      ) : (
        (rowsQ.data ?? []).map((r) => (
          <span key={r.row_id}>
            Row {r.row_number}, SIM {lastFour(r.iccid)}: {REASON_LABEL[r.reason ?? ""] ?? r.reason}
            {r.provider_status ? ` (${r.provider_status.toLowerCase()})` : ""}
          </span>
        ))
      )}
      <div className="flex items-center gap-1.5">
        <button className={lightBtn} onClick={() => setOpen(false)}>Hide</button>
        {total > SET_ASIDE_PAGE && (
          <>
            <button className={lightBtn} disabled={offset === 0} onClick={() => setOffset(offset - SET_ASIDE_PAGE)}>Previous</button>
            <button className={lightBtn} disabled={offset + SET_ASIDE_PAGE >= total} onClick={() => setOffset(offset + SET_ASIDE_PAGE)}>Next</button>
            <span className="text-slate-500">{offset + 1} to {Math.min(offset + SET_ASIDE_PAGE, total)} of {total}</span>
          </>
        )}
      </div>
    </div>
  );
}
