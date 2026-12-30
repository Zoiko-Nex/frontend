"use client";

import React, { useState, useEffect, useRef, useCallback, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession, clearSession, patchSession } from "@/lib/admin/session";
import { fetchMe, canAccessDomain, hasExplicitPermission, hasFullAccess, type Me } from "@/lib/admin/permissions";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiException } from "@/lib/admin/client";
import { formatMoney } from "@/lib/admin/money";
import { PermissionPicker, type PolicyRule } from "../components/admin/PermissionPicker";
import { StaffAccountButtons } from "../components/admin/StaffAccountButtons";
import { buildInvite, generatePassword } from "../components/admin/invite";
import IntegrationTab from "./IntegrationTab";
import MfaSecurity from "./MfaSecurity";
import CatalogManagement from "./CatalogManagement";
import CustomerManagement from "./CustomerManagement";
import OrderManagement from "./OrderManagement";
import BillingManagement from "./BillingManagement";
import PaymentsManagement from "./PaymentsManagement";
import Tickets from "./Tickets";
import Incidents from "./Incidents";
import { CustomerMessages, MissedPayments, MoneyPolicies, MonthlyBilling, RefundsAndWriteOffs } from "@/components/admin/revenue";
import FinanceLedger from "./FinanceLedger";
import TaxJurisdiction from "./TaxJurisdiction";
import UsageCharging from "./UsageCharging";
import PartnerSettlement from "./PartnerSettlement";
import RevenueAssurance from "./RevenueAssurance";
import FraudRisk from "./FraudRisk";
import BrandSetup from "./BrandSetup";
import DunningDisputes from "./DunningDisputes";
import RegulatoryExports from "./RegulatoryExports";
import AccessGroups from "./AccessGroups";
import CustomerLifecycleKyc from "./CustomerLifecycleKyc";
import EvidenceLedger from "./EvidenceLedger";
import SafeConnections from "./SafeConnections";
import SimInventory from "./SimInventory";
import ScreenGuide from "./ScreenGuide";
import { NAV_BY_TAB, NAV_SECTIONS, NAV_ENTRIES, SECTION_BY_TAB } from "./navigation";
import { SERVICE_GROUPS } from "./service-areas";
import ServiceCard, { type AreaHealth } from "./ServiceCard";
import GettingStarted from "./GettingStarted";
import { resolveTenant } from "@/lib/admin/tenant-resolver";
import { errMessage, isNotFound } from "@/lib/admin/envelope";
import { SERVICES, type ServiceKey } from "@/lib/admin/services";
import { fetchHealthSnapshot } from "@/lib/admin/health";

interface TenantRole { role_id?: string; id?: string; name?: string; description?: string; }

interface AuditTrail {
  id?: string;
  tenant_id?: string;
  event_type?: string;
  actor_id?: string;
  actor_type?: string;
  client_ip?: string;
  user_agent?: string;
  timestamp?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Maps this dashboard's own service-card ids and sidebar tabs to the real
// backend domain vocabulary (ServiceKey in lib/admin/services.ts) so a
// non-admin role's granted permissions (from GET /v1/me) can gate them.
// NOT the same as the dead, differently-named `serviceMapping` further down
// this file (used only for backend proxy port lookups) -- that one doesn't
// match SERVICES/NAV domain keys and isn't a permission map.
const SERVICE_DOMAIN: Record<string, string> = {
  "prod-catalog": "catalogue",
  "rt-charging": "rating",
  "rating-engine": "rating",
  "billing-invoice": "billing",
  "payments-collections": "payments",
  "partner-settlement": "partner",
  "cust-lifecycle": "customer",
  "esim-sim-mgmt": "order",
  "taxation-regulatory": "tax",
  "compliance-kyc": "kyc",
  "evidence-ledger": "evidence",
  "analytics-reporting": "reporting",
  "mediation-usage": "usage",
  "api-gateway": "integration",
};

// Only tabs that map cleanly to one gated domain get whole-tab locking;
// Dashboard/Services/Documentation stay visible
// to everyone (Services is gated per-card instead, via SERVICE_DOMAIN).
const TAB_DOMAIN: Record<string, string> = {
  Trust: "evidence",
  Billing: "billing",
  Integration: "integration",
  Incidents: "integration",
  Settings: "identity",
  BrandSetup: "identity",
  CatalogManagement: "catalogue",
  CustomerManagement: "customer",
  CustomerMessages: "customer",
  SupportTickets: "customer",
  OrderManagement: "order",
  SimInventory: "order",
  BillingManagement: "billing",
  PaymentsManagement: "payments",
  MonthlyBilling: "billing",
  RefundsWriteOffs: "billing",
  MoneyPolicies: "billing",
  FinanceLedger: "finance",
  TaxJurisdiction: "tax",
  // Two services on one screen; gated on usage, the one that owns the records.
  UsageCharging: "usage",
  PartnerSettlement: "partner",
  RevenueAssurance: "revenueAssurance",
  FraudRisk: "fraud",
  MissedPayments: "dunning",
  DunningDisputes: "dunning",
  RegulatoryExports: "reporting",
  AccessGroups: "identity",
  CustomerLifecycleKyc: "kyc",
  EvidenceLedger: "evidence",
};

/**
 * The tenant the customer-portal preview should operate on: whoever is signed
 * in. Several proxy calls in that flow used to hardcode the seeded Acme tenant
 * UUID, which meant they read and wrote that tenant's records no matter who was
 * signed in — a cross-tenant access bug, not just fixture data. Returning ""
 * when there is no session is deliberate: the backend rejects it, which is the
 * correct outcome for an unauthenticated call.
 */
function portalTenantId(): string {
  return getSession()?.tenantId ?? "";
}

function LockedPanel({ label }: { label: string }) {
  return (
    <div className="self-stretch flex flex-col items-center justify-center gap-3 w-full py-24 bg-white rounded-2xl border border-slate-200">
      <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      </div>
      <div className="text-slate-800 text-sm font-bold font-['Plus_Jakarta_Sans']">Access blocked</div>
      <div className="text-slate-500 text-xs font-normal font-['Plus_Jakarta_Sans'] text-center max-w-[360px]">
        Your role doesn&apos;t grant access to {label}. Request access from your company admin.
      </div>
    </div>
  );
}

interface Brand { id: string; name: string; code_name: string; created_at: string }

/** Minimal invoice shape for the Billing & Commercials summary. */
interface BillingInvoiceRow {
  id: string;
  invoice_number: string;
  status: string;
  currency_code: string;
  total_minor_units: number;
  due_date?: string;
}

/**
 * Lets a multi-brand tenant (e.g. "VI Group") add every brand it operates
 * under this one account (Vodafone, Idea, Vi, ...) -- backed by the new
 * POST/GET /v1/brands endpoints (tenant-scoped via X-Tenant-ID, deliberately
 * NOT under /v1/tenants/{id}/* which is reserved for platform-admin-only
 * operations). Previously there was no way to add a brand after tenant
 * creation at all.
 */
function BrandsPanel() {
  const qc = useQueryClient();

  const brandsQ = useQuery({
    queryKey: ["dash", "brands"],
    enabled: typeof window !== "undefined" && !!getSession()?.accessToken,
    queryFn: () => api.get<{ brands?: Brand[] }>("identity", "/v1/brands"),
  });
  const brands = brandsQ.data?.brands ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: "", code_name: "" });
  const createBrand = useMutation({
    mutationFn: () => api.post("identity", "/v1/brands", form),
    onSuccess: () => {
      toast.success("Brand added");
      setCreateOpen(false);
      setForm({ name: "", code_name: "" });
      qc.invalidateQueries({ queryKey: ["dash", "brands"] });
    },
    onError: (e) => toast.error(e instanceof ApiException ? e.message : "Failed to add brand"),
  });

  return (
    <>
      <div className="self-stretch bg-white rounded-2xl border border-slate-200 flex flex-col shadow-sm mt-2">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-slate-800 text-sm font-bold font-['Plus_Jakarta_Sans'] leading-5">Brands</h3>
            <p className="text-slate-500 text-xs mt-0.5">Every brand your company operates under this account.</p>
          </div>
          <button
            onClick={() => setCreateOpen(true)}
            className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-bold transition shadow-sm cursor-pointer"
          >
            + New brand
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600 whitespace-nowrap">
            <thead className="bg-slate-50/50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">BRAND</th>
                <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">CODE</th>
                <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">ADDED</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans">
              {brandsQ.isLoading ? (
                <tr><td colSpan={3} className="px-6 py-6 text-xs text-slate-400">Loading brands…</td></tr>
              ) : brandsQ.isError ? (
                <tr><td colSpan={3} className="px-6 py-6 text-xs text-rose-500">Failed to load brands.</td></tr>
              ) : brands.length === 0 ? (
                <tr><td colSpan={3} className="px-6 py-6 text-xs text-slate-400">No additional brands yet — add one to run more than one storefront/brand under this account.</td></tr>
              ) : brands.map((b) => (
                <tr key={b.id}>
                  <td className="px-6 py-4 font-bold text-slate-800 text-xs">{b.name}</td>
                  <td className="px-6 py-4 text-xs font-mono">{b.code_name}</td>
                  <td className="px-6 py-4 text-xs text-slate-500">{new Date(b.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {createOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-[480px] flex flex-col overflow-hidden">
            <div className="flex justify-between items-center p-5 border-b border-slate-200">
              <h2 className="text-slate-800 text-lg font-bold font-['Plus_Jakarta_Sans']">New brand</h2>
              <button onClick={() => setCreateOpen(false)} aria-label="Close" className="text-slate-400 hover:text-slate-600 transition cursor-pointer">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>
            <div className="p-6 flex flex-col gap-5">
              <div className="flex flex-col gap-1.5">
                <label className="text-slate-700 text-sm font-semibold">Brand name</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Idea"
                  className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-slate-800 text-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition shadow-sm"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-slate-700 text-sm font-semibold">Code name</label>
                <input
                  value={form.code_name}
                  onChange={(e) => setForm({ ...form, code_name: e.target.value.toLowerCase() })}
                  placeholder="idea"
                  className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-slate-800 text-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition shadow-sm font-mono"
                />
                <span className="text-slate-400 text-xs">Lowercase letters, numbers and hyphens only.</span>
              </div>
            </div>
            <div className="p-5 border-t border-slate-200 bg-slate-50 flex justify-end gap-3">
              <button onClick={() => setCreateOpen(false)} className="px-4 py-2 text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition font-semibold text-sm cursor-pointer shadow-sm">Cancel</button>
              <button
                onClick={() => createBrand.mutate()}
                disabled={createBrand.isPending || !form.name.trim() || !form.code_name.trim()}
                className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-sm font-bold transition shadow-sm cursor-pointer disabled:opacity-60"
              >
                {createBrand.isPending ? "Adding…" : "Add brand"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function SessionSecurityCard() {
  const [idleTimeoutEnabled, setIdleTimeoutEnabled] = useState<boolean>(true);
  const [idleMinutes, setIdleMinutes] = useState<number>(30);

  useEffect(() => {
    try {
      const storedIdle = localStorage.getItem("zx_session_idle_timeout");
      if (storedIdle !== null) {
        setIdleTimeoutEnabled(storedIdle === "true");
      }
      const storedMins = localStorage.getItem("zx_session_idle_minutes");
      if (storedMins !== null) {
        const parsed = parseInt(storedMins, 10);
        if (!isNaN(parsed) && parsed > 0) setIdleMinutes(parsed);
      }
    } catch {
      // localStorage not accessible
    }
  }, []);

  const toggleIdleTimeout = () => {
    const nextVal = !idleTimeoutEnabled;
    setIdleTimeoutEnabled(nextVal);
    try {
      localStorage.setItem("zx_session_idle_timeout", String(nextVal));
    } catch {}
    if (nextVal) {
      toast.success(`Idle timeout enabled: auto-logout after ${idleMinutes} minutes of inactivity`);
    } else {
      toast.info("Idle timeout disabled");
    }
  };

  return (
    <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between">
      <div className="pb-2.5">
        <h3 className="text-slate-800 text-sm font-bold font-['Plus_Jakarta_Sans'] leading-5">Session security</h3>
      </div>
      <div className="py-3 flex justify-between items-center">
        <div className="flex flex-col">
          <span className="text-slate-800 text-xs font-bold leading-5">Idle timeout</span>
          <span className="text-slate-500 text-xs leading-4">
            {idleTimeoutEnabled ? `${idleMinutes} minutes` : "Disabled"}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={idleTimeoutEnabled}
          aria-label="Toggle idle timeout"
          onClick={toggleIdleTimeout}
          className={`w-11 h-6 rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer flex items-center ${
            idleTimeoutEnabled ? "bg-lime-600 justify-end" : "bg-slate-300 justify-start"
          }`}
        >
          <div className="size-4 bg-white rounded-full shadow-md transform transition-transform duration-200" />
        </button>
      </div>
    </div>
  );
}

/**
 * Whether this tenant's provider connections are live. Reads the connections
 * themselves: the badge used to say PRODUCTION for everyone. Shows nothing when
 * there is no connection yet or the list can't be read.
 */
function ConnectionModeBadge({ enabled }: { enabled: boolean }) {
  const connectorsQ = useQuery({
    queryKey: ["dash", "connection-mode"],
    enabled,
    retry: false,
    queryFn: () => api.get<{ connectors?: { status?: string }[] }>("integration", "/v1/connectors"),
  });
  const statuses = (connectorsQ.data?.connectors ?? [])
    .map((c) => c.status)
    .filter((st) => st !== "ARCHIVED" && st !== "RETIRED");
  if (statuses.length === 0) return null;
  const live = statuses.includes("ACTIVE");
  return (
    <div
      className={`h-10 px-4 py-2.5 rounded-[10px] outline outline-1 flex items-center gap-2 cursor-default ${live ? "bg-lime-500/20 outline-lime-500/40" : "bg-amber-500/20 outline-amber-400/40"}`}
      title={live ? "At least one provider connection is live." : "No provider connection is live yet."}
    >
      <div className={`w-1.5 h-1.5 rounded-sm ${live ? "bg-lime-500" : "bg-amber-400"}`}></div>
      <div className={`text-[11px] font-semibold leading-3 whitespace-nowrap ${live ? "text-lime-200" : "text-amber-100"}`}>{live ? "Live" : "Test mode"}</div>
    </div>
  );
}

function AuditLogPanel() {
  const auditQ = useQuery({
    queryKey: ["dash", "audit-trails"],
    enabled: typeof window !== "undefined" && !!getSession()?.accessToken,
    queryFn: () => api.get<{ audit_trails?: AuditTrail[] }>("identity", "/v1/audit-trails?limit=50"),
  });
  const auditLogs = auditQ.data?.audit_trails ?? [];

  const formatEventType = (type?: string) => {
    if (!type) return { label: "System Event", color: "bg-slate-50 text-slate-700 border-slate-200" };
    const map: Record<string, { label: string; color: string }> = {
      UserCreated: { label: "User Created", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
      UserInvited: { label: "User Invited", color: "bg-sky-50 text-sky-700 border-sky-200" },
      InviteAccepted: { label: "Invite Accepted", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
      RoleCreated: { label: "Role Created", color: "bg-indigo-50 text-indigo-700 border-indigo-200" },
      RoleAssigned: { label: "Role Assigned", color: "bg-blue-50 text-blue-700 border-blue-200" },
      RoleMemberRemoved: { label: "Role Removed", color: "bg-amber-50 text-amber-700 border-amber-200" },
      PermissionsUpdated: { label: "Permissions Updated", color: "bg-purple-50 text-purple-700 border-purple-200" },
      GroupCreated: { label: "Group Created", color: "bg-indigo-50 text-indigo-700 border-indigo-200" },
      GroupMemberAdded: { label: "Group Member Added", color: "bg-blue-50 text-blue-700 border-blue-200" },
      GroupMemberRemoved: { label: "Group Member Removed", color: "bg-amber-50 text-amber-700 border-amber-200" },
      MFAPolicyUpdated: { label: "MFA Policy Updated", color: "bg-teal-50 text-teal-700 border-teal-200" },
      MFAEnrolled: { label: "MFA Factor Enrolled", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
      MFADisabled: { label: "MFA Factor Disabled", color: "bg-rose-50 text-rose-700 border-rose-200" },
      BrandCreated: { label: "Brand Added", color: "bg-cyan-50 text-cyan-700 border-cyan-200" },
      LoginSuccess: { label: "Login Success", color: "bg-slate-50 text-slate-700 border-slate-200" },
    };
    return map[type] ?? {
      label: type.replace(/([A-Z])/g, " $1").trim(),
      color: "bg-slate-50 text-slate-700 border-slate-200",
    };
  };

  return (
    <div className="self-stretch bg-white rounded-2xl border border-slate-200 flex flex-col shadow-sm mt-2">
      <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center">
        <div>
          <h3 className="text-slate-800 text-sm font-bold font-['Plus_Jakarta_Sans'] leading-5">Audit log</h3>
          <p className="text-slate-500 text-xs mt-0.5">Authoritative tamper-evident event stream from identity-tenancy.</p>
        </div>
        <button
          onClick={() => auditQ.refetch()}
          disabled={auditQ.isFetching}
          className="text-xs text-sky-600 hover:text-sky-800 font-semibold px-2.5 py-1 rounded-md transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5 border border-slate-200 hover:bg-slate-50"
        >
          <svg className={`w-3.5 h-3.5 ${auditQ.isFetching ? "animate-spin" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          {auditQ.isFetching ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-600 whitespace-nowrap">
          <thead className="bg-slate-50/50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200">
            <tr>
              <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">TIME (UTC)</th>
              <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">ACTOR</th>
              <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">ACTION / EVENT</th>
              <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">CLIENT IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-sans">
            {auditQ.isLoading ? (
              <tr>
                <td colSpan={4} className="px-6 py-8 text-center text-xs text-slate-400">
                  <div className="flex items-center justify-center gap-2">
                    <svg className="w-4 h-4 animate-spin text-sky-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Loading authoritative audit events…
                  </div>
                </td>
              </tr>
            ) : auditQ.isError ? (
              <tr>
                <td colSpan={4} className="px-6 py-8 text-center text-xs text-red-500">
                  {auditQ.error instanceof ApiException ? auditQ.error.message : "Unable to load audit logs from identity service."}
                </td>
              </tr>
            ) : auditLogs.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-6 py-10 text-center">
                  <div className="flex flex-col items-center justify-center gap-1 text-slate-400">
                    <svg className="w-7 h-7 text-slate-300 mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <span className="text-xs font-semibold text-slate-600">No audit log entries recorded for this tenant yet.</span>
                    <span className="text-[11px] text-slate-400">Security, user, role, and authentication events will appear here in real time.</span>
                  </div>
                </td>
              </tr>
            ) : (
              auditLogs.map((log, idx) => {
                const eventInfo = formatEventType(log.event_type);
                return (
                  <tr key={log.id || `${log.timestamp}-${idx}`} className="hover:bg-slate-50/50 transition">
                    <td className="px-6 py-4 text-xs font-mono text-slate-500">
                      {log.timestamp ? new Date(log.timestamp).toUTCString().replace("GMT", "UTC") : "—"}
                    </td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-700">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs text-slate-800">{log.actor_id ? (log.actor_id.length > 18 ? `${log.actor_id.substring(0, 8)}…` : log.actor_id) : "system"}</span>
                        {log.actor_type && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 text-slate-600 border border-slate-200">
                            {log.actor_type}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-xs">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border ${eventInfo.color}`}>
                        {eventInfo.label}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-xs font-mono text-slate-400">
                      {log.client_ip || "—"}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Real role management, ported from app/admin/identity's RolesTab +
 * RoleManageModal into this page's Tailwind visual language. This is now
 * where the tenant admin creates custom roles (e.g. "payment_operator"),
 * grants them real fine-grained permissions via PermissionPicker, and
 * assigns people to them -- /admin/identity remains a separate demo tool,
 * not the source of truth for this flow anymore.
 */
function RolesPanel({ tenantUsers, usersLoading, usersError, onUsersChanged }: { tenantUsers: any[]; usersLoading: boolean; usersError?: string | null; onUsersChanged: () => void }) {
  const qc = useQueryClient();

  const rolesQ = useQuery({
    queryKey: ["dash", "roles"],
    queryFn: () => api.get<{ roles?: TenantRole[] }>("identity", "/v1/roles"),
  });
  const roles = rolesQ.data?.roles ?? [];
  const roleIds = roles.map((r) => (r.role_id || r.id)!);

  const membersQ = useQuery({
    queryKey: ["dash", "role-members", roleIds.join(",")],
    queryFn: async () => {
      const entries = await Promise.all(
        roleIds.map(async (id) => {
          const res = await api.get<{ user_ids?: string[] }>("identity", `/v1/roles/${id}/members`);
          return [id, res.user_ids ?? []] as const;
        }),
      );
      return Object.fromEntries(entries) as Record<string, string[]>;
    },
    enabled: roleIds.length > 0,
  });
  const roleMembers = membersQ.data ?? {};
  const rolesForUser = (userId: string) => roles.filter((r) => (roleMembers[(r.role_id || r.id)!] ?? []).includes(userId));

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ name: "", description: "" });
  const createRole = useMutation({
    mutationFn: () => api.post("identity", "/v1/roles", createForm),
    onSuccess: () => {
      toast.success("Role created");
      setCreateOpen(false);
      setCreateForm({ name: "", description: "" });
      qc.invalidateQueries({ queryKey: ["dash", "roles"] });
    },
    onError: (e) => toast.error(e instanceof ApiException ? e.message : "Failed to create role"),
  });

  const [managingRole, setManagingRole] = useState<TenantRole | null>(null);
  const [assigningUser, setAssigningUser] = useState<any | null>(null);

  return (
    <>
      {/* Roles card */}
      <div className="self-stretch bg-white rounded-2xl border border-slate-200 flex flex-col shadow-sm mt-2">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-slate-800 text-sm font-bold font-['Plus_Jakarta_Sans'] leading-5">Roles</h3>
            <p className="text-slate-500 text-xs mt-0.5">Create a role, pick its permissions, then assign people to it.</p>
          </div>
          <button
            onClick={() => setCreateOpen(true)}
            className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-bold transition shadow-sm cursor-pointer"
          >
            + New role
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600 whitespace-nowrap">
            <thead className="bg-slate-50/50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">ROLE</th>
                <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">DESCRIPTION</th>
                <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">MEMBERS</th>
                <th className="px-6 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans">
              {rolesQ.isLoading ? (
                <tr><td colSpan={4} className="px-6 py-6 text-xs text-slate-400">Loading roles…</td></tr>
              ) : rolesQ.isError ? (
                <tr><td colSpan={4} className="px-6 py-6 text-xs text-rose-500">Failed to load roles.</td></tr>
              ) : roles.length === 0 ? (
                <tr><td colSpan={4} className="px-6 py-6 text-xs text-slate-400">No custom roles yet — create one to start assigning fine-grained access.</td></tr>
              ) : roles.map((r) => {
                const id = (r.role_id || r.id)!;
                return (
                  <tr key={id}>
                    <td className="px-6 py-4 font-bold text-slate-800 text-xs">{r.name}</td>
                    <td className="px-6 py-4 text-xs">{r.description || "—"}</td>
                    <td className="px-6 py-4 text-xs">{(roleMembers[id] ?? []).length}</td>
                    <td className="px-6 py-4 text-right">
                      <button
                        onClick={() => setManagingRole(r)}
                        className="px-3 py-1.5 bg-slate-50 rounded border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-100 transition cursor-pointer"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Users & roles card */}
      <div className="self-stretch bg-white rounded-2xl border border-slate-200 flex flex-col shadow-sm mt-2">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-slate-800 text-sm font-bold font-['Plus_Jakarta_Sans'] leading-5">Users & roles</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600 whitespace-nowrap">
            <thead className="bg-slate-50/50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">USER</th>
                <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">ROLE</th>
                <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">STATUS</th>
                <th className="px-6 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans">
              {usersLoading ? (
                <tr><td colSpan={4} className="px-6 py-6 text-xs text-slate-400">Loading…</td></tr>
              ) : usersError ? (
                <tr><td colSpan={4} className="px-6 py-6 text-xs text-rose-500">{usersError}</td></tr>
              ) : tenantUsers.length === 0 ? (
                <tr><td colSpan={4} className="px-6 py-6 text-xs text-slate-400">No users yet.</td></tr>
              ) : tenantUsers.map((user) => {
                const userRoles = rolesForUser(user.id);
                return (
                  <tr key={user.id}>
                    <td className="px-6 py-4 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-sky-700 to-lime-600 flex items-center justify-center text-white text-xs font-bold">{user.initials}</div>
                      <span className="text-slate-800 text-xs font-bold font-['Plus_Jakarta_Sans']">{user.name}</span>
                    </td>
                    <td className="px-6 py-4">
                      {userRoles.length === 0 ? (
                        <span className="text-slate-400 text-xs">No role</span>
                      ) : userRoles.map((r) => (
                        <span key={r.role_id || r.id} className="px-2 py-1 bg-slate-50 rounded text-slate-600 border border-slate-200 text-[10px] font-semibold font-['IBM_Plex_Mono'] mr-1">{r.name}</span>
                      ))}
                    </td>
                    <td className="px-6 py-4">
                      {user.status === "ACTIVE" ? (
                        <span className="px-2 py-1 bg-stone-100 rounded text-lime-600 border border-lime-300 text-[10px] font-bold font-mono inline-flex items-center gap-1 uppercase">
                          <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                          ACTIVE
                        </span>
                      ) : (
                        <span className="px-2 py-1 bg-indigo-50 rounded text-indigo-500 border border-indigo-200 text-[10px] font-bold font-mono uppercase inline-flex items-center gap-1">{user.status}</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right space-x-2">
                      <StaffAccountButtons
                          person={user}
                          selfId={getSession()?.userId}
                          post={(path, body, opts) => api.post("identity", path, body, opts)}
                          onChanged={onUsersChanged}
                          className="px-3 py-1.5 bg-white rounded border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-100 disabled:opacity-60 transition cursor-pointer"
                      />
                      <button
                        onClick={() => setAssigningUser(user)}
                        className="px-3 py-1.5 bg-slate-50 rounded border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-100 transition cursor-pointer"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {createOpen && (
        <CreateRoleModal
          form={createForm}
          setForm={setCreateForm}
          onClose={() => setCreateOpen(false)}
          onSubmit={() => createRole.mutate()}
          loading={createRole.isPending}
        />
      )}
      {managingRole && <RoleManageModal role={managingRole} onClose={() => setManagingRole(null)} />}
      {assigningUser && (
        <AssignRoleModal
          user={assigningUser}
          roles={roles}
          assignedRoleIds={roleIds.filter((id) => (roleMembers[id] ?? []).includes(assigningUser.id))}
          onClose={() => setAssigningUser(null)}
        />
      )}
    </>
  );
}

function CreateRoleModal({ form, setForm, onClose, onSubmit, loading }: {
  form: { name: string; description: string };
  setForm: (f: { name: string; description: string }) => void;
  onClose: () => void;
  onSubmit: () => void;
  loading: boolean;
}) {
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-[480px] flex flex-col overflow-hidden">
        <div className="flex justify-between items-center p-5 border-b border-slate-200">
          <h2 className="text-slate-800 text-lg font-bold font-['Plus_Jakarta_Sans']">New role</h2>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-600 transition cursor-pointer">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </div>
        <div className="p-6 flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <label className="text-slate-700 text-sm font-semibold">Name</label>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="payment_operator"
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-slate-800 text-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition shadow-sm"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-slate-700 text-sm font-semibold">Description</label>
            <input
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-slate-800 text-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition shadow-sm"
            />
          </div>
        </div>
        <div className="p-5 border-t border-slate-200 bg-slate-50 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition font-semibold text-sm cursor-pointer shadow-sm">Cancel</button>
          <button
            onClick={onSubmit}
            disabled={loading || !form.name.trim()}
            className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-sm font-bold transition shadow-sm cursor-pointer disabled:opacity-60"
          >
            {loading ? "Creating…" : "Create"}
          </button>
        </div>
      </div>
    </div>
  );
}

function RoleManageModal({ role, onClose }: { role: TenantRole; onClose: () => void }) {
  const qc = useQueryClient();
  const roleId = (role.role_id || role.id)!;

  const permsQ = useQuery({
    queryKey: ["dash", "roles", roleId, "permissions"],
    queryFn: () => api.get<{ rules?: PolicyRule[] }>("identity", `/v1/roles/${roleId}/permissions`),
  });
  const membersQ = useQuery({
    queryKey: ["dash", "roles", roleId, "members"],
    queryFn: () => api.get<{ user_ids?: string[] }>("identity", `/v1/roles/${roleId}/members`),
  });
  const usersQ = useQuery({
    queryKey: ["dash", "identity-users"],
    queryFn: () => api.get<{ users?: any[] }>("identity", "/v1/users"),
  });
  const users = usersQ.data?.users ?? [];
  const emailFor = (userId: string) => users.find((u) => (u.user_id || u.id) === userId)?.email || userId;

  const [draftRules, setDraftRules] = useState<PolicyRule[] | null>(null);
  const currentRules = draftRules ?? permsQ.data?.rules ?? [];

  const savePermissions = useMutation({
    mutationFn: () => api.put("identity", `/v1/roles/${roleId}/permissions`, { rules: currentRules }),
    onSuccess: () => {
      toast.success("Permissions saved");
      qc.invalidateQueries({ queryKey: ["dash", "roles", roleId, "permissions"] });
    },
    onError: (e) => toast.error(e instanceof ApiException ? e.message : "Failed to save permissions"),
  });

  const [assignId, setAssignId] = useState("");
  const assign = useMutation({
    mutationFn: () => api.post("identity", `/v1/roles/${roleId}/members`, { user_id: assignId }),
    onSuccess: () => {
      toast.success("User assigned");
      setAssignId("");
      qc.invalidateQueries({ queryKey: ["dash", "roles", roleId, "members"] });
      qc.invalidateQueries({ queryKey: ["dash", "role-members"] });
    },
    onError: (e) => toast.error(e instanceof ApiException ? e.message : "Failed to assign user"),
  });
  const unassign = useMutation({
    mutationFn: (userId: string) => api.del("identity", `/v1/roles/${roleId}/members/${userId}`),
    onSuccess: () => {
      toast.success("User removed");
      qc.invalidateQueries({ queryKey: ["dash", "roles", roleId, "members"] });
      qc.invalidateQueries({ queryKey: ["dash", "role-members"] });
    },
    onError: (e) => toast.error(e instanceof ApiException ? e.message : "Failed to remove user"),
  });

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-[600px] flex flex-col overflow-hidden">
        <div className="flex justify-between items-center p-5 border-b border-slate-200">
          <h2 className="text-slate-800 text-lg font-bold font-['Plus_Jakarta_Sans']">Manage &quot;{role.name}&quot;</h2>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-600 transition cursor-pointer">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </div>
        <div className="p-6 flex flex-col gap-6 overflow-y-auto max-h-[70vh]">
          <div>
            <div className="text-slate-500 text-xs font-bold uppercase tracking-wide mb-2.5">Dashboard access</div>
            {permsQ.isLoading ? (
              <div className="text-slate-400 text-sm">Loading…</div>
            ) : (
              <PermissionPicker rules={currentRules} onChange={setDraftRules} />
            )}
          </div>

          <div>
            <div className="text-slate-500 text-xs font-bold uppercase tracking-wide mb-2.5">Assigned users</div>
            {membersQ.isLoading ? (
              <div className="text-slate-400 text-sm">Loading…</div>
            ) : (
              <div className="flex flex-col gap-1.5 mb-3">
                {(membersQ.data?.user_ids ?? []).length === 0 ? (
                  <div className="text-slate-400 text-xs">No users assigned yet.</div>
                ) : membersQ.data!.user_ids!.map((userId) => (
                  <div key={userId} className="flex justify-between items-center py-1.5 border-b border-slate-100">
                    <span className="text-slate-700 text-xs">{emailFor(userId)}</span>
                    <button onClick={() => unassign.mutate(userId)} disabled={unassign.isPending} className="text-slate-500 hover:text-slate-700 text-xs font-semibold cursor-pointer">Remove</button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <select
                value={assignId}
                onChange={(e) => setAssignId(e.target.value)}
                className="flex-1 bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-800 text-xs outline-none focus:border-sky-500"
              >
                <option value="">Select a user to assign…</option>
                {users.map((u) => {
                  const id = u.user_id || u.id;
                  return <option key={id} value={id}>{u.email || id}</option>;
                })}
              </select>
              <button
                onClick={() => assign.mutate()}
                disabled={!assignId || assign.isPending}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition disabled:opacity-60 cursor-pointer"
              >
                Assign
              </button>
            </div>
          </div>
        </div>
        <div className="p-5 border-t border-slate-200 bg-slate-50 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition font-semibold text-sm cursor-pointer shadow-sm">Close</button>
          <button
            onClick={() => savePermissions.mutate()}
            disabled={savePermissions.isPending}
            className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-sm font-bold transition shadow-sm cursor-pointer disabled:opacity-60"
          >
            {savePermissions.isPending ? "Saving…" : "Save permissions"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AssignRoleModal({ user, roles, assignedRoleIds, onClose }: {
  user: any;
  roles: TenantRole[];
  assignedRoleIds: string[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string[]>(assignedRoleIds);

  const save = useMutation({
    mutationFn: async () => {
      // role_members.user_id is a UUID column, so anything else (an email from a
      // half-populated users table, say) fails deep in the DB as a 500.
      if (!UUID_RE.test(String(user.id))) {
        throw new ApiException(400, {
          code: "INVALID_USER",
          message: "This row has no backend user id yet — reload the users list and try again.",
        });
      }
      const toAdd = selected.filter((id) => !assignedRoleIds.includes(id));
      const toRemove = assignedRoleIds.filter((id) => !selected.includes(id));
      await Promise.all([
        ...toAdd.map((roleId) => api.post("identity", `/v1/roles/${roleId}/members`, { user_id: user.id })),
        ...toRemove.map((roleId) => api.del("identity", `/v1/roles/${roleId}/members/${user.id}`)),
      ]);
    },
    onSuccess: () => {
      toast.success("Roles updated");
      qc.invalidateQueries({ queryKey: ["dash", "role-members"] });
      onClose();
    },
    onError: (e) => toast.error(e instanceof ApiException ? e.message : "Failed to update roles"),
  });

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-[440px] flex flex-col overflow-hidden">
        <div className="flex justify-between items-center p-5 border-b border-slate-200">
          <h2 className="text-slate-800 text-lg font-bold font-['Plus_Jakarta_Sans']">Roles for {user.name}</h2>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-600 transition cursor-pointer">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </div>
        <div className="p-6 flex flex-col gap-2 max-h-[50vh] overflow-y-auto">
          {roles.length === 0 ? (
            <div className="text-slate-400 text-sm">No roles exist yet — create one first.</div>
          ) : roles.map((r) => {
            const id = (r.role_id || r.id)!;
            return (
              <label key={id} className="flex items-center gap-2.5 text-sm cursor-pointer py-1">
                <input type="checkbox" checked={selected.includes(id)} onChange={() => toggle(id)} />
                <span className="text-slate-700 font-medium">{r.name}</span>
              </label>
            );
          })}
        </div>
        <div className="p-5 border-t border-slate-200 bg-slate-50 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition font-semibold text-sm cursor-pointer shadow-sm">Cancel</button>
          <button
            onClick={() => save.mutate()}
            disabled={save.isPending}
            className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-sm font-bold transition shadow-sm cursor-pointer disabled:opacity-60"
          >
            {save.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Documentation index — editorial content, deliberately not API-backed. */
const docGuides = [
  { title: "Getting started", category: "PLATFORM", desc: "Overview & first steps" },
  { title: "Real-time charging", category: "MONETIZATION", desc: "Charging concepts & APIs" },
  { title: "Billing & invoicing", category: "MONETIZATION", desc: "Bill cycles & templates" },
  { title: "Taxation guide", category: "COMPLIANCE", desc: "Jurisdiction tax logic" },
  { title: "eSIM / RSP integration", category: "CONNECTIVITY", desc: "Profiles & sync" },
  { title: "API reference", category: "PLATFORM", desc: "Auth, endpoints, limits" },
  { title: "Webhooks", category: "PLATFORM", desc: "Events & retries" },
  { title: "Evidence ledger", category: "COMPLIANCE", desc: "Verification & exports" },
  { title: "AI governance", category: "INTELLIGENCE", desc: "Control tiers & approvals" },
];

const neverChanges = () => () => {};

function tabInAddress(): string {
  const tab = new URLSearchParams(window.location.search).get("tab");
  return tab && NAV_BY_TAB[tab] ? tab : "Dashboard";
}

export default function DashboardsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [sessionData, setSessionData] = useState<{ email?: string; tenantId?: string }>({});
  // Starts at null, not 18. The old default asserted a fully healthy estate on
  // first paint, before a single probe had returned — so the reassuring number
  // was showing precisely when nothing was known yet.
  const [onlineCount, setOnlineCount] = useState<number | null>(null);
  const [serviceTotal, setServiceTotal] = useState<number | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [meLoaded, setMeLoaded] = useState(false);

  const [activeBrandId, setActiveBrandId] = useState<string>("");
  const [brandSelectorOpen, setBrandSelectorOpen] = useState(false);
  const brandRef = useRef<HTMLDivElement>(null);

  const brandsQ = useQuery({
    queryKey: ["dash", "brands"],
    enabled: typeof window !== "undefined" && !!getSession()?.accessToken,
    queryFn: () => api.get<{ brands?: Brand[] }>("identity", "/v1/brands"),
  });
  const brands = brandsQ.data?.brands ?? [];

  const handleBrandChange = (brandId: string) => {
    patchSession({ brandId });
    setActiveBrandId(brandId);
    setBrandSelectorOpen(false);
    toast.success("Switched active brand context");
    qc.invalidateQueries();
  };

  const activeBrand = brands.find((b) => b.id === activeBrandId);
  const activeBrandLabel = activeBrand
    ? activeBrand.name
    : activeBrandId
    ? `Brand: ${activeBrandId.substring(0, 6)}`
    : "Select Brand";

  // While /v1/me hasn't resolved yet, treat everything as accessible so
  // nothing flickers locked-then-unlocked on first paint. A tenant admin or
  // platform admin (hasFullAccess) always sees everything; anyone else is
  // gated per-domain against their actual granted permissions.
  // The tenant's real name. Looked up from the address this console is opened on,
  // and used only when it belongs to the signed-in tenant.
  const tenantQ = useQuery({
    queryKey: ["dash", "tenant-name", sessionData.tenantId],
    enabled: !!sessionData.tenantId,
    staleTime: Infinity,
    queryFn: async () => {
      const found = (await resolveTenant()) ?? (await resolveTenant(localStorage.getItem("zx_tenant_workspace") ?? undefined));
      return found && found.tenant_id === sessionData.tenantId && found.domain_suffix !== found.tenant_id ? found.name : null;
    },
  });
  const tenantName = tenantQ.data || (sessionData.tenantId ? `Tenant ${sessionData.tenantId.substring(0, 8)}` : "Tenant");

  const canAccess = (domain?: string) =>
    !domain || !meLoaded || hasFullAccess(me) || canAccessDomain(domain, me);

  const handleLogout = () => {
    clearSession();
    router.push('/login');
  };

  // Modal states for API client
  const [currentConsole, setCurrentConsole] = useState<"tenant-admin" | "super-admin" | "customer-portal">("tenant-admin");

  // Active Tab state
  // On-call messages link to ?tab=Incidents; it holds until a tab is chosen.
  const linkedTab = useSyncExternalStore(neverChanges, tabInAddress, () => "Dashboard");
  const [chosenTab, setCurrentTab] = useState("");
  const currentTab = chosenTab || linkedTab;

  /**
   * Backs the Billing & Commercials tab. Three services, one tile row: the
   * tenant's own customer count, its rated-usage volume and its issued
   * invoices. Each is caught individually so one unreachable service degrades
   * a single tile to "—" instead of blanking the panel.
   */
  const commercialsQ = useQuery({
    queryKey: ["commercials", "summary"],
    enabled: currentTab === "Billing",
    queryFn: async () => {
      const [customers, rated, invoices] = await Promise.all([
        api.get<{ customers?: unknown[] }>("customer", "/v1/customers")
          .then((r) => (r.customers ?? []).length)
          .catch(() => null),
        api.get<{ data?: unknown[] }>("usage", "/v1/usage/rated?limit=100")
          .then((r) => (r.data ?? []).length)
          .catch(() => null),
        api.get<{ items?: BillingInvoiceRow[] }>("billing", "/v1/invoices?limit=100")
          .then((r) => r.items ?? [])
          .catch(() => [] as BillingInvoiceRow[]),
      ]);

      const issued = invoices.filter((i) => i.status === "ISSUED");
      // Grouped by currency: a single total mixing GBP and USD minor units
      // would be a fiction.
      const issuedByCurrency = issued.reduce<Record<string, number>>((acc, i) => {
        acc[i.currency_code] = (acc[i.currency_code] ?? 0) + i.total_minor_units;
        return acc;
      }, {});

      return {
        customers,
        ratedRecords: rated,
        issuedCount: issued.length,
        issuedByCurrency,
        invoices,
      };
    },
  });

  // ── Navbar dynamic states ──
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);

  // ── Sidebar navigation state ──
  // `navQuery` filters the menu in place; `collapsed` holds the section
  // headings the operator has folded away. 26 screens in one always-open list
  // is a wall to read, and most roles work in two or three sections all day.
  const [navQuery, setNavQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const toggleSection = (section: string) =>
    setCollapsed((prev) => ({ ...prev, [section]: !prev[section] }));
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [tenantInfoOpen, setTenantInfoOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const helpRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);
  const tenantRef = useRef<HTMLDivElement>(null);
  const [isInviteModalOpen, setInviteModalOpen] = useState(false);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [invitePassword, setInvitePassword] = useState("");
  // Real policy rules from the backend permission catalog (GET /v1/permissions),
  // which is what POST /v1/users actually accepts as `rules`. The old 18
  // free-text checkbox labels were sent as `access_domains` -- a field no
  // endpoint has ever read.
  const [inviteRules, setInviteRules] = useState<PolicyRule[]>([]);
  const [isCreatingUser, setIsCreatingUser] = useState(false);
  const [createdUserDetails, setCreatedUserDetails] = useState<{
    email: string;
    password: string;
    tenantId: string;
  } | null>(null);

  const [tenantUsers, setTenantUsers] = useState<any[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState<string | null>(null);

  // GET /v1/users is tenant-scoped and requires a Bearer token
  // (authTenantChain + "tenant:user:read"). It must go through the api client,
  // which attaches the session token and X-Tenant-ID and throws on a non-2xx --
  // a raw fetch to /api/proxy sends no Authorization header and, because the
  // proxy always answers HTTP 200 wrapping {status, ok, data}, a bare `res.ok`
  // check reads a backend 401 as success.
  const fetchUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersError(null);
    try {
      // Backend returns {users: [{user_id, email, full_name, status, created_at}]} --
      // NOT {items: [...]} with roles/access_domains/is_active, which never existed
      // on this response and meant this table always rendered "User"/"None"/"INVITED".
      const data = await api.get<{ users?: any[] }>("identity", "/v1/users");
      const fetchedUsers = (data.users ?? [])
        // user_id is the only usable identity here: role membership is keyed on
        // a UUID (authorization.role_members.user_id), so a row without one
        // cannot be assigned a role and must not reach the table.
        .filter((u: any) => u.user_id)
        .map((u: any) => {
          const initials = u.full_name ? u.full_name.split(" ").map((n: string) => n[0]).join("").substring(0, 2).toUpperCase() : "U";
          return {
            id: u.user_id,
            initials,
            name: u.full_name || u.email,
            email: u.email,
            status: (u.status || "invited").toUpperCase(),
            hasSecondFactor: !!u.has_second_factor,
          };
        });
      setTenantUsers(fetchedUsers);
    } catch (err) {
      console.warn("Failed to fetch users:", err);
      setUsersError(err instanceof ApiException ? err.message : "Failed to load users — check your connection and try again.");
    } finally {
      setUsersLoading(false);
    }
  }, []);

  const closeInviteModal = () => {
    setInviteModalOpen(false);
    setInviteEmail("");
    setInviteName("");
    setInvitePassword("");
    setInviteRules([]);
  };

  /**
   * POST /v1/users (identity-tenancy OnboardUser). The backend requires
   * email + full_name + brand_id + password (>= 12 chars) and optional `rules`;
   * it is behind authTenantChain, so the call must carry the session Bearer
   * token. Going through the api client means a rejection throws instead of
   * being mistaken for success -- previously any backend error still showed the
   * "User created" modal and printed credentials for an account that did not
   * exist, which is exactly why those invitees could never sign in.
   */
  const handleCreateUser = async () => {
    if (!inviteEmail || !inviteName || !invitePassword) {
      toast.error("Please fill in email, name, and generate a password");
      return;
    }
    if (invitePassword.length < 12) {
      toast.error("Temporary password must be at least 12 characters");
      return;
    }

    const brandId = me?.brand_id || getSession()?.brandId;
    if (!brandId) {
      toast.error("No brand is associated with your session — sign out and back in, then try again.");
      return;
    }

    setIsCreatingUser(true);
    try {
      await api.post("identity", "/v1/users", {
        email: inviteEmail,
        full_name: inviteName,
        brand_id: brandId,
        password: invitePassword,
        rules: inviteRules,
      });

      setCreatedUserDetails({
        email: inviteEmail,
        password: invitePassword,
        tenantId: sessionData.tenantId || "",
      });
      closeInviteModal();
      // Re-read from the backend rather than appending a synthetic row: role
      // assignment needs the server-generated user_id (a UUID).
      fetchUsers();
    } catch (err) {
      toast.error(err instanceof ApiException ? err.message : "Error creating user: " + String(err));
    } finally {
      setIsCreatingUser(false);
    }
  };

  interface DashboardNotification {
    id: string | number;
    type: "alert" | "success" | "warning" | "info";
    title: string;
    description?: string;
    time: string;
    read: boolean;
    actionTab?: string;
  }

  const [notifications, setNotifications] = useState<DashboardNotification[]>([]);

  // Load tenant-scoped notifications from localStorage 
  useEffect(() => {
    const tenantId = sessionData.tenantId || getSession()?.tenantId || "default";
    const storageKey = `zx_notifications_${tenantId}`;
    const raw = typeof window !== "undefined" ? localStorage.getItem(storageKey) : null;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // Older builds stored two made-up alerts for every new user.
          setNotifications(parsed.filter((n) => n?.id !== "notif-welcome" && n?.id !== "notif-setup"));
          return;
        }
      } catch {}
    }
    setNotifications([]);
  }, [sessionData.tenantId]);

  const unreadCount = notifications.filter(n => !n.read).length;

  const handleMarkAllRead = () => {
    const updated = notifications.map(n => ({ ...n, read: true }));
    setNotifications(updated);
    const tenantId = sessionData.tenantId || getSession()?.tenantId || "default";
    if (typeof window !== "undefined") {
      localStorage.setItem(`zx_notifications_${tenantId}`, JSON.stringify(updated));
    }
    toast.success("All notifications marked as read");
  };

  const handleToggleNotification = (id: string | number, actionTab?: string) => {
    const updated = notifications.map(n => n.id === id ? { ...n, read: true } : n);
    setNotifications(updated);
    const tenantId = sessionData.tenantId || getSession()?.tenantId || "default";
    if (typeof window !== "undefined") {
      localStorage.setItem(`zx_notifications_${tenantId}`, JSON.stringify(updated));
    }
    if (actionTab) {
      setCurrentTab(actionTab);
      setNotificationsOpen(false);
    }
  };

  const handleDismissNotification = (id: string | number, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = notifications.filter(n => n.id !== id);
    setNotifications(updated);
    const tenantId = sessionData.tenantId || getSession()?.tenantId || "default";
    if (typeof window !== "undefined") {
      localStorage.setItem(`zx_notifications_${tenantId}`, JSON.stringify(updated));
    }
    toast.info("Notification dismissed");
  };

  const handleClearAllNotifications = () => {
    setNotifications([]);
    const tenantId = sessionData.tenantId || getSession()?.tenantId || "default";
    if (typeof window !== "undefined") {
      localStorage.setItem(`zx_notifications_${tenantId}`, JSON.stringify([]));
    }
    toast.info("All notifications cleared");
  };

  // Derived from the navigation registry rather than hand-listed. The previous
  // literal covered 10 of the console's screens: searching "orders", "fraud",
  // "tax" or "catalog" returned nothing at all, and four entries pointed at the
  // Services tab instead of the screen they named, so the result opened the
  // wrong place. Every screen is now searchable, by its own name and by the
  // synonyms in the registry, and lands on itself.
  const searchableItems = NAV_ENTRIES.map((e) => ({
    label: e.label,
    tabKey: e.tabKey,
    category: SECTION_BY_TAB[e.tabKey] ?? "Navigation",
    summary: e.summary,
    keywords: e.keywords ?? [],
  }));

  const searchTerm = searchQuery.trim().toLowerCase();
  const filteredSearch = searchTerm
    ? searchableItems
        .filter(
          (item) =>
            item.label.toLowerCase().includes(searchTerm) ||
            item.summary.toLowerCase().includes(searchTerm) ||
            item.keywords.some((k) => k.includes(searchTerm))
        )
        // A name match is what the operator meant; a description or synonym
        // match is a fallback, so it ranks below.
        .sort(
          (a, b) =>
            Number(b.label.toLowerCase().includes(searchTerm)) -
            Number(a.label.toLowerCase().includes(searchTerm))
        )
        .slice(0, 8)
    : [];

  // Close all navbar dropdowns on outside click
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      const t = e.target as Node;
      if (searchRef.current && !searchRef.current.contains(t)) setSearchFocused(false);
      if (notifRef.current && !notifRef.current.contains(t)) setNotificationsOpen(false);
      if (helpRef.current && !helpRef.current.contains(t)) setHelpOpen(false);
      if (userRef.current && !userRef.current.contains(t)) setUserMenuOpen(false);
      if (tenantRef.current && !tenantRef.current.contains(t)) setTenantInfoOpen(false);
      if (brandRef.current && !brandRef.current.contains(t)) setBrandSelectorOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // Keyboard shortcut: Ctrl+K / Cmd+K to focus search
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        setSearchFocused(true);
        const input = searchRef.current?.querySelector("input");
        input?.focus();
      }
      if (e.key === "Escape") {
        setSearchFocused(false);
        setNotificationsOpen(false);
        setHelpOpen(false);
        setUserMenuOpen(false);
        setTenantInfoOpen(false);
        setBrandSelectorOpen(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Customer Self-Service Portal states
  // Blank by default. These used to be pre-filled with seeded demo UUIDs, which
  // exist in no real tenant — the portal opened on an error that read as a bug
  // rather than as "you have not chosen a customer yet".
  const [custPortalCustomerId, setCustPortalCustomerId] = useState("");
  const [custPortalAccountId, setCustPortalAccountId] = useState("");
  const [orderOfferId, setOrderOfferId] = useState("");
  const [orderProductId, setOrderProductId] = useState("");
  // Prepaid wallet: read from rating-charging GET /v1/balance-accounts/{subscriberID}.
  // The balance is keyed by subscriber, so nothing is shown until one is entered.
  // There is no top-up endpoint in rating-charging, so no top-up control is offered.
  const [walletSubscriberInput, setWalletSubscriberInput] = useState("");
  const [walletSubscriber, setWalletSubscriber] = useState("");
  const walletQ = useQuery({
    queryKey: ["rating", "balance", walletSubscriber],
    enabled: !!walletSubscriber,
    retry: false,
    queryFn: async () => {
      try {
        return await api.get<{
          subscriber_id: string;
          balance_minor_units: number;
          reserved_minor_units: number;
          currency: string;
          status: string;
        }>("rating", `/v1/balance-accounts/${encodeURIComponent(walletSubscriber)}`);
      } catch (e) {
        if (isNotFound(e)) return null;
        throw e;
      }
    },
  });
  const [portalInvoices, setPortalInvoices] = useState<any[]>([]);
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalMessage, setPortalMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const fetchPortalInvoices = async (accountId: string) => {
    if (!accountId) return;
    try {
      const res = await fetch("/api/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          port: 8092,
          method: "GET",
          path: `/v1/invoices?limit=20`,
          headers: { "X-Tenant-ID": portalTenantId() }
        })
      });
      if (res.ok) {
        const result = await res.json();
        if (result.status === 200 && result.data && result.data.items) {
          const filtered = result.data.items.filter((inv: any) => inv.account_id === accountId);
          setPortalInvoices(filtered);
        }
      }
    } catch (err) {
      console.warn("Failed to fetch portal invoices:", err);
    }
  };

  useEffect(() => {
    if (currentConsole === "customer-portal" && custPortalAccountId) {
      fetchPortalInvoices(custPortalAccountId);
    }
  }, [currentConsole, custPortalAccountId]);

  const handlePlaceOrder = async () => {
    setPortalLoading(true);
    setPortalMessage(null);
    try {
      // 1. Place the order
      const resOrder = await fetch("/api/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          port: 8083,
          method: "POST",
          path: "/v1/orders",
          headers: { "X-Tenant-ID": portalTenantId() },
          body: {
            customer_id: custPortalCustomerId,
            account_id: custPortalAccountId,
            order_type: "NEW_SERVICE",
            catalog_version_id: "CATALOG-2026-Q2",
            currency_code: "USD",
            country_code: "US",
            jurisdiction_code: "US-CA"
          }
        })
      });
      const resultOrder = await resOrder.json();

      if (!resOrder.ok || resultOrder.status !== 201) {
        const errMsg = resultOrder.data?.message || resultOrder.error || "";
        const backendUnavailable = errMsg.includes("relation") || errMsg.includes("does not exist") || resultOrder.status === 422 || resultOrder.status >= 500;
        if (backendUnavailable) {
          console.warn("Order backend unavailable:", errMsg);
          setPortalMessage({
            text: `Order was NOT placed — the order-management backend is unavailable right now (${errMsg || `HTTP ${resultOrder.status}`}). Nothing was provisioned or billed.`,
            type: "error"
          });
          return;
        }
        throw new Error(errMsg || "Failed to place order.");
      }

      const orderId = resultOrder.data?.id;

      // 2. Provision eSIM profile
      const resProv = await fetch("/api/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          port: 8083,
          method: "POST",
          path: "/v1/provisioning",
          headers: { "X-Tenant-ID": portalTenantId() },
          body: {
            order_id: orderId,
            customer_id: custPortalCustomerId,
            account_id: custPortalAccountId,
            product_id: orderProductId,
            service_type: "MOBILE_DATA",
            jurisdiction_code: "US-CA"
          }
        })
      });
      const resultProv = await resProv.json();
      if (!resProv.ok || resultProv.status !== 201) {
        throw new Error(resultProv.data?.message || resultProv.error || "Order placed, but eSIM provisioning failed.");
      }

      setPortalMessage({
        text: `Order placed successfully (ID: ${orderId})! eSIM Profile provisioned (ID: ${resultProv.data?.id || "N/A"}) and registered.`,
        type: "success"
      });
    } catch (err: any) {
      setPortalMessage({ text: err.message || "Order placement failed.", type: "error" });
    } finally {
      setPortalLoading(false);
    }
  };

  const handleRunBilling = async () => {
    setPortalLoading(true);
    setPortalMessage(null);
    try {
      // 1. Create draft invoice
      const resDraft = await fetch("/api/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          port: 8092,
          method: "POST",
          path: "/v1/invoices",
          headers: { "X-Tenant-ID": portalTenantId(), "Idempotency-Key": crypto.randomUUID() },
          body: {
            account_id: custPortalAccountId,
            customer_id: custPortalCustomerId,
            currency_code: "USD"
          }
        })
      });
      const resultDraft = await resDraft.json();

      if (!resDraft.ok || resultDraft.status !== 201) {
        const errMsg = resultDraft.data?.message || resultDraft.error || "";
        const backendUnavailable = errMsg.includes("relation") || errMsg.includes("does not exist") || resultDraft.status === 422 || resultDraft.status >= 500;
        if (backendUnavailable) {
          console.warn("Billing backend unavailable:", errMsg);
          setPortalMessage({
            text: `Billing run did NOT succeed — the billing backend is unavailable right now (${errMsg || `HTTP ${resultDraft.status}`}). No invoice was issued.`,
            type: "error"
          });
          return;
        }
        throw new Error(errMsg || "Failed to create draft invoice.");
      }

      const invoiceId = resultDraft.data?.id;

      // 2. Submit it for approval. Issuing is maker-checker (backend #109):
      // a different user approves and issues it from Billing, so this run
      // cannot issue the invoice it created.
      const resSubmit = await fetch("/api/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          port: 8092,
          method: "POST",
          path: `/v1/invoices/${invoiceId}/submit`,
          headers: { "X-Tenant-ID": portalTenantId(), "Idempotency-Key": crypto.randomUUID() },
          body: {}
        })
      });
      const resultSubmit = await resSubmit.json();
      if (!resSubmit.ok || resultSubmit.status !== 200) {
        throw new Error(resultSubmit.data?.message || resultSubmit.error || "Failed to submit the invoice for approval.");
      }

      setPortalMessage({
        text: `Billing run created invoice ${invoiceId} and submitted it for approval. A different user must approve and issue it in Billing.`,
        type: "success"
      });
      fetchPortalInvoices(custPortalAccountId);
    } catch (err: any) {
      setPortalMessage({ text: err.message || "Billing cycle execution failed.", type: "error" });
    } finally {
      setPortalLoading(false);
    }
  };

  // Result of the last health check, per service port. Null until it returns.
  const [portHealth, setPortHealth] = useState<Map<number, boolean> | null>(null);

  // Load session context and poll backend health checks and logs
  useEffect(() => {
    const session = getSession();
    if (session && session.accessToken) {
      setSessionData({ email: session.email, tenantId: session.tenantId });
      setActiveBrandId(session.brandId || "");
      fetchUsers();
      fetchMe()
        .then((m) => setMe(m))
        .catch(() => setMe(null))
        .finally(() => setMeLoaded(true));
    } else {
      router.replace('/login');
    }

    const serviceMapping: Record<string, string> = {
      "prod-catalog": "product-catalogue-commercial",
      "rt-charging": "rating-charging",
      "rating-engine": "rating-charging",
      "billing-invoice": "billing-invoice",
      "payments-collections": "payments",
      "partner-settlement": "partner-settlement",
      "cust-lifecycle": "customer-account",
      "notifications-campaigns": "integration-ecosystem",
      "esim-sim-mgmt": "order-management-provisioning",
      "iot-connectivity": "order-management-provisioning",
      "number-inventory": "order-management-provisioning",
      "taxation-regulatory": "tax-jurisdiction",
      "compliance-kyc": "custmr-lfc-kyc",
      "evidence-ledger": "evidence-ledger",
      "ai-gov-controls": "reporting-regulatory",
      "analytics-reporting": "reporting-regulatory",
      "mediation-usage": "usage-ingestion-mediation",
      "api-gateway": "integration-ecosystem"
    };

    /**
     * Probe every service's own /health, and report what each one answers.
     *
     * This previously made ONE authenticated call to identity-tenancy and, if it
     * came back 200, set onlineCount to a literal 18 and stamped ACTIVE + HEALTHY
     * on all eighteen cards. So a single reachable service was rendered as the
     * whole estate being healthy: seventeen could be down and the dashboard still
     * read 18/18. On an operations screen that is worse than showing nothing,
     * because it actively answers the question "is anything wrong" with a no.
     *
     * Each card's status comes from its own service's GET /health. The probing
     * happens once on the server (app/api/health/route.ts), cached and shared by
     * every open console, so this is one request rather than one per service
     * from every tab. Several cards are different views onto the same service
     * (rt-charging and rating-engine are both 8085; esim, IoT and numbering are
     * all 8083), so only the distinct ports behind the cards are counted.
     *
     * /health is unauthenticated, so an expired session shows infrastructure
     * state rather than turning the whole board red. If the snapshot itself
     * can't be read, every card shows UNREACHABLE rather than a stale "healthy".
     */
    const checkBackendServices = async () => {
      const ports = Array.from(new Set(Object.values(SERVICE_ID_TO_PORT)));

      let liveByPort = new Map<number, boolean>();
      try {
        const snapshot = await fetchHealthSnapshot();
        liveByPort = new Map(
          (Object.keys(SERVICES) as ServiceKey[]).map((k) => [SERVICES[k].port, snapshot.services[k] === "live"] as const),
        );
      } catch {
        // Leave the map empty: every card below reads as not live.
      }
      const healthByPort = new Map<number, boolean>(ports.map((port) => [port, liveByPort.get(port) === true] as const));

      // Counted over distinct services, not cards — otherwise one service backing
      // three cards would be counted three times and inflate the total.
      const healthy = Array.from(healthByPort.values()).filter(Boolean).length;
      setOnlineCount(healthy);
      setServiceTotal(healthByPort.size);

      setPortHealth(healthByPort);
    };

    const tick = () => { void checkBackendServices(); };

    tick();
    // Health is one request for the server's shared snapshot, which the server
    // refreshes at most every HEALTH_CACHE_MS, so this tick adds no backend
    // traffic per open tab.
    const intervalId = setInterval(tick, 15000);
    return () => clearInterval(intervalId);
  }, []);

  // Real-time idle timeout listener (ZN 9)
  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout>;

    const resetTimer = () => {
      clearTimeout(timeoutId);
      if (typeof window === "undefined") return;

      const isEnabled = localStorage.getItem("zx_session_idle_timeout") !== "false";
      if (!isEnabled) return;

      const mins = parseInt(localStorage.getItem("zx_session_idle_minutes") || "30", 10);
      const timeoutMs = (mins > 0 ? mins : 30) * 60 * 1000;

      timeoutId = setTimeout(() => {
        if (getSession()?.accessToken) {
          toast.warning(`Session expired due to ${mins > 0 ? mins : 30} minutes of inactivity`);
          clearSession();
          router.replace("/login?reason=idle_timeout");
        }
      }, timeoutMs);
    };

    const events = ["mousedown", "mousemove", "keydown", "scroll", "touchstart"];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      clearTimeout(timeoutId);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [router]);

  const areaHealth = (id: string): AreaHealth => {
    const port = SERVICE_ID_TO_PORT[id];
    if (port === undefined || portHealth === null) return "checking";
    return portHealth.get(port) === true ? "up" : "down";
  };

  // The menu now comes from ./navigation, which is also what the top-bar search
  // and the per-screen ScreenGuide read. It replaces a hand-kept list whose
  // sections had stopped describing anything ("REVENUE & ASSURANCE" and
  // "ASSURE" were two groups for one idea, "Billing & Invoice" and "Billing &
  // Commercials" two entries a new operator could not tell apart) and which had
  // simply lost Tax & Jurisdiction -- that screen is rendered below but was
  // reachable only by finding its card on the Services tab. Sections are now
  // ordered along the lifecycle the console actually operates: sell, charge,
  // bill, collect, settle, assure, prove.
  const sidebarItems = NAV_SECTIONS;

  // Typing in the sidebar filter searches labels, summaries and keywords, so
  // "vat" finds Tax & Jurisdiction and "cdr" finds Usage & Charging. While a
  // filter is active every section that still has a match is force-expanded --
  // a hit hidden inside a collapsed section is the same as no hit at all.
  const navFilter = navQuery.trim().toLowerCase();
  const matchesFilter = (item: (typeof NAV_ENTRIES)[number]) =>
    !navFilter ||
    item.label.toLowerCase().includes(navFilter) ||
    item.summary.toLowerCase().includes(navFilter) ||
    (item.keywords ?? []).some((k) => k.includes(navFilter));

  const visibleSections = sidebarItems
    .map((section) => ({ ...section, items: section.items.filter(matchesFilter) }))
    .filter((section) => section.items.length > 0);

  return (
    <div className="w-full bg-[#f8fafc] min-h-screen flex flex-col justify-start items-start font-sans">

      {/* ═══ Top Header Navbar ═══ */}
      <div className="w-full h-14 px-4 bg-sky-950 border-b-[0.80px] border-white/5 flex justify-between items-center shrink-0 z-50">

        {/* Left Side: Logo & Context Pills */}
        <div className="flex items-center gap-5">
          {/* Logo */}
          <Link href="/dashboards" className="w-60 flex justify-start items-center hover:opacity-90 transition-opacity">
            <img src="/image/ZoikoNex_Logo_Official/PNG/ZoikoNex_Logo_PNG.png" alt="ZoikoNex Logo" className="h-8 object-contain" />
          </Link>

          {/* Context Pills */}
          <div className="flex items-center gap-4">
            {/* Tenant Info Pill */}
            <div className="relative" ref={tenantRef}>
              <button
                onClick={() => { setTenantInfoOpen(!tenantInfoOpen); setNotificationsOpen(false); setHelpOpen(false); setUserMenuOpen(false); }}
                className={`h-10 px-3 py-1.5 rounded-[10px] outline outline-1 flex items-center gap-2 cursor-pointer transition-all duration-200 ${tenantInfoOpen
                  ? "bg-white/20 outline-white/40 ring-1 ring-sky-400/40"
                  : "bg-white/10 outline-white/20 hover:bg-white/20"
                  }`}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-blue-300" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>
                <div className="text-white text-xs font-semibold font-['Plus_Jakarta_Sans'] leading-4 whitespace-nowrap">
                  {tenantName}
                </div>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" className={`text-slate-400 transition-transform duration-200 ${tenantInfoOpen ? "rotate-180" : ""}`} strokeWidth="2.5"><polyline points="6 9 12 15 18 9"></polyline></svg>
              </button>

              {/* Tenant Info Dropdown */}
              {tenantInfoOpen && (
                <div className="absolute top-[calc(100%+8px)] left-0 w-72 bg-[#0c1f3f] border border-white/10 rounded-xl shadow-2xl overflow-hidden z-[100] animate-[fadeSlideIn_0.15s_ease-out]">
                  <div className="p-4 border-b border-white/10">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400 mb-2">Active Tenant</div>
                    <div className="text-white text-sm font-bold">{tenantName}</div>
                    <div className="text-slate-400 text-[11px] font-mono mt-1 break-all">{sessionData.tenantId || "—"}</div>
                  </div>
                  <div className="p-3 space-y-1">
                    <div className="flex items-center justify-between px-2 py-2 rounded-lg hover:bg-white/5 transition cursor-pointer">
                      <span className="text-slate-300 text-xs">Services</span>
                      <span className="text-white text-xs font-medium">
                        {onlineCount === null || serviceTotal === null ? "checking…" : `${onlineCount}/${serviceTotal} online`}
                      </span>
                    </div>
                  </div>
                  <div className="p-3 border-t border-white/10">
                    <button onClick={() => { setCurrentTab("Settings"); setTenantInfoOpen(false); }} className="w-full text-center text-xs text-sky-400 font-semibold hover:text-sky-300 transition py-1 cursor-pointer">Manage Tenant Settings →</button>
                  </div>
                </div>
              )}
            </div>

            {/* Brand Info Pill */}
            <div className="relative" ref={brandRef}>
              <button
                onClick={() => { setBrandSelectorOpen(!brandSelectorOpen); setTenantInfoOpen(false); setNotificationsOpen(false); setHelpOpen(false); setUserMenuOpen(false); }}
                className={`h-10 px-3 py-1.5 rounded-[10px] outline outline-1 flex items-center gap-2 cursor-pointer transition-all duration-200 ${brandSelectorOpen
                  ? "bg-white/20 outline-white/40 ring-1 ring-sky-400/40"
                  : "bg-white/10 outline-white/20 hover:bg-white/20"
                  }`}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-lime-300" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>
                <div className="text-white text-xs font-semibold font-['Plus_Jakarta_Sans'] leading-4">
                  {activeBrandLabel}
                </div>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" className={`text-slate-400 transition-transform duration-200 ${brandSelectorOpen ? "rotate-180" : ""}`} strokeWidth="2.5"><polyline points="6 9 12 15 18 9"></polyline></svg>
              </button>

              {/* Brand Selector Dropdown */}
              {brandSelectorOpen && (
                <div className="absolute top-[calc(100%+8px)] left-0 w-64 bg-[#0c1f3f] border border-white/10 rounded-xl shadow-2xl overflow-hidden z-[100] animate-[fadeSlideIn_0.15s_ease-out]">
                  <div className="p-4 border-b border-white/10">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-lime-400 mb-2">Switch Active Brand</div>
                    <div className="text-slate-400 text-[11px] leading-4">Select the brand context for operations, users and providers.</div>
                  </div>
                  <div className="p-2 max-h-56 overflow-y-auto space-y-0.5">
                    {brandsQ.isLoading ? (
                      <div className="px-3 py-2.5 text-xs text-slate-400">Loading brands…</div>
                    ) : brands.length === 0 ? (
                      <div className="px-3 py-2.5 text-xs text-slate-400">No brands registered. Go to Settings to add one.</div>
                    ) : (
                      brands.map((b) => (
                        <button
                          key={b.id}
                          onClick={() => handleBrandChange(b.id)}
                          className={`w-full text-left px-3 py-2 rounded-lg transition flex items-center justify-between cursor-pointer ${
                            b.id === activeBrandId
                              ? "bg-white/10 text-white font-bold"
                              : "text-slate-300 hover:bg-white/5 hover:text-white"
                          }`}
                        >
                          <div className="flex flex-col">
                            <span className="text-xs">{b.name}</span>
                            <span className="text-[10px] text-slate-500 font-mono mt-0.5">{b.code_name}</span>
                          </div>
                          {b.id === activeBrandId && (
                            <svg className="w-3.5 h-3.5 text-lime-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                  <div className="p-3 border-t border-white/10">
                    <button onClick={() => { setCurrentTab("Settings"); setBrandSelectorOpen(false); }} className="w-full text-center text-xs text-sky-400 font-semibold hover:text-sky-300 transition py-1 cursor-pointer">Manage Brands →</button>
                  </div>
                </div>
              )}
            </div>

            <ConnectionModeBadge enabled={meLoaded && canAccess("integration")} />
          </div>
        </div>

        {/* Center: Search Bar */}
        <div className="flex-1 min-w-0 max-w-lg mx-4 relative" ref={searchRef}>
          <div className={`w-full px-4 py-2 rounded-[10px] outline outline-1 flex items-center gap-2 transition-all duration-200 ${searchFocused
            ? "bg-white/20 outline-sky-400/50 ring-1 ring-sky-400/30"
            : "bg-white/10 outline-white/20 hover:bg-white/15"
            }`}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" className={`transition-colors duration-200 ${searchFocused ? "text-sky-300" : "text-slate-400"}`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              placeholder="Search services, docs, settings…"
              className="bg-transparent text-white text-xs font-normal font-['Plus_Jakarta_Sans'] flex-1 outline-none placeholder-slate-400"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery("")} aria-label="Clear search" className="text-slate-400 hover:text-white transition cursor-pointer">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            )}
            {!searchFocused && (
              <div className="flex items-center gap-1 text-slate-500 text-[10px] font-mono border border-white/10 rounded px-1.5 py-0.5">⌘K</div>
            )}
          </div>

          {/* Search Results Dropdown */}
          {searchFocused && (searchQuery.trim() ? filteredSearch.length > 0 : true) && (
            <div className="absolute top-[calc(100%+6px)] left-0 right-0 bg-[#0c1f3f] border border-white/10 rounded-xl shadow-2xl overflow-hidden z-[100] animate-[fadeSlideIn_0.15s_ease-out]">
              {searchQuery.trim() === "" ? (
                <div className="p-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 px-2 mb-2">Quick Navigation</div>
                  {/* Keyed by tabKey, not by label. The old list looked its
                      targets up by display name, so renaming a screen silently
                      sent the shortcut to the Dashboard fallback instead. */}
                  {["Dashboard", "Services", "OrderManagement", "BillingManagement", "Settings"].map(tabKey => (
                    <button key={tabKey} onClick={() => { setCurrentTab(tabKey); setSearchFocused(false); setSearchQuery(""); }} className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:bg-white/5 hover:text-white rounded-lg transition flex items-center gap-2 cursor-pointer">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-slate-500" strokeWidth="2"><polyline points="9 18 15 12 9 6"></polyline></svg>
                      {searchableItems.find(i => i.tabKey === tabKey)?.label ?? tabKey}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="p-2 max-h-64 overflow-y-auto">
                  {filteredSearch.map((item, i) => (
                    <button key={i} onClick={() => { setCurrentTab(item.tabKey); setSearchFocused(false); setSearchQuery(""); }} className="w-full text-left px-3 py-2.5 hover:bg-white/5 rounded-lg transition flex items-start justify-between gap-3 cursor-pointer">
                      <div className="flex items-start gap-2 min-w-0">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-sky-400 mt-0.5 shrink-0" strokeWidth="2"><polyline points="9 18 15 12 9 6"></polyline></svg>
                        <span className="min-w-0">
                          <span className="block text-white text-xs font-medium">{item.label}</span>
                          {/* The summary is what makes a result choosable when
                              several screens sound alike. */}
                          <span className="block text-slate-400 text-[10.5px] leading-4 mt-0.5 line-clamp-2">{item.summary}</span>
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono shrink-0">{item.category}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Side: Interactive Icons */}
        <div className="flex items-center gap-3">

          {/* Help Button */}
          <div className="relative" ref={helpRef}>
            <button
              onClick={() => { setHelpOpen(!helpOpen); setNotificationsOpen(false); setUserMenuOpen(false); setTenantInfoOpen(false); }}
              className={`w-9 h-9 rounded-full outline outline-1 flex justify-center items-center transition-all duration-200 cursor-pointer ${helpOpen
                ? "bg-white/25 outline-sky-400/50 text-sky-300"
                : "bg-white/10 outline-white/20 text-indigo-50 hover:bg-white/20"
                }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
            </button>

            {/* Help Dropdown */}
            {helpOpen && (
              <div className="absolute top-[calc(100%+8px)] right-0 w-72 bg-[#0c1f3f] border border-white/10 rounded-xl shadow-2xl overflow-hidden z-[100] animate-[fadeSlideIn_0.15s_ease-out]">
                <div className="p-4 border-b border-white/10">
                  <div className="text-white text-sm font-bold">Help & Resources</div>
                  <div className="text-slate-400 text-[11px] mt-0.5">Quick access to docs and support</div>
                </div>
                <div className="p-2 space-y-0.5">
                  {[
                    { label: "Getting Started Guide", tabKey: "Documentation" },
                    { label: "API Reference", tabKey: "Documentation" },
                    { label: "Contact Support", href: "/contact-us" },
                  ].map((item: { label: string; tabKey?: string; href?: string }) => (
                    <button key={item.label} onClick={() => { if (item.href) window.open(item.href, "_blank", "noopener"); else if (item.tabKey) setCurrentTab(item.tabKey); setHelpOpen(false); }} className="w-full text-left px-3 py-2.5 hover:bg-white/5 rounded-lg transition flex items-center gap-3 cursor-pointer">
                      <span className="text-slate-200 text-xs font-medium">{item.label}</span>
                    </button>
                  ))}
                </div>
                <div className="p-3 border-t border-white/10 bg-white/[0.02]">
                  <div className="text-[10px] text-slate-500 text-center">Press <span className="font-mono bg-white/10 px-1 py-0.5 rounded text-slate-400">Esc</span> to close · <span className="font-mono bg-white/10 px-1 py-0.5 rounded text-slate-400">⌘K</span> to search</div>
                </div>
              </div>
            )}
          </div>

          {/* Notifications Bell */}
          <div className="relative" ref={notifRef}>
            <button
              onClick={() => { setNotificationsOpen(!notificationsOpen); setHelpOpen(false); setUserMenuOpen(false); setTenantInfoOpen(false); }}
              className={`w-9 h-9 relative rounded-full outline outline-1 flex justify-center items-center transition-all duration-200 cursor-pointer ${notificationsOpen
                ? "bg-white/25 outline-sky-400/50 text-sky-300"
                : "bg-white/10 outline-white/20 text-indigo-50 hover:bg-white/20"
                }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>
              {unreadCount > 0 && (
                <div className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 bg-red-500 rounded-full border-2 border-sky-950 flex items-center justify-center">
                  <span className="text-white text-[9px] font-bold">{unreadCount}</span>
                </div>
              )}
            </button>

            {/* Notifications Dropdown */}
            {notificationsOpen && (
              <div className="absolute top-[calc(100%+8px)] right-0 w-84 bg-[#0c1f3f] border border-white/10 rounded-xl shadow-2xl overflow-hidden z-[100] animate-[fadeSlideIn_0.15s_ease-out]">
                <div className="p-4 border-b border-white/10 flex items-center justify-between">
                  <div>
                    <div className="text-white text-sm font-bold">Notifications</div>
                    <div className="text-slate-400 text-[11px] mt-0.5">
                      {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {unreadCount > 0 && (
                      <button
                        onClick={handleMarkAllRead}
                        className="text-[10px] text-sky-400 font-semibold hover:text-sky-300 transition cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                    {notifications.length > 0 && (
                      <button
                        onClick={handleClearAllNotifications}
                        className="text-[10px] text-slate-400 font-semibold hover:text-slate-200 transition cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <div className="py-8 px-4 text-center flex flex-col items-center justify-center gap-2">
                      <div className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-slate-400">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>
                      </div>
                      <div className="text-white text-xs font-semibold">No notifications</div>
                      <div className="text-slate-400 text-[11px] max-w-[200px] leading-relaxed">
                        Nothing needs your attention.
                      </div>
                    </div>
                  ) : (
                    notifications.map(n => (
                      <div
                        key={n.id}
                        onClick={() => handleToggleNotification(n.id, n.actionTab)}
                        className={`group px-4 py-3 border-b border-white/5 hover:bg-white/[0.04] transition cursor-pointer flex items-start gap-3 ${!n.read ? "bg-sky-500/[0.05]" : ""}`}
                      >
                        <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${n.type === "alert" ? "bg-red-400" :
                          n.type === "success" ? "bg-lime-400" :
                            n.type === "warning" ? "bg-amber-400" : "bg-sky-400"
                          }`} />
                        <div className="min-w-0 flex-1">
                          <div className={`text-xs font-medium leading-snug ${!n.read ? "text-white font-semibold" : "text-slate-300"}`}>
                            {n.title}
                          </div>
                          {n.description && (
                            <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">{n.description}</div>
                          )}
                          <div className="text-[10px] text-slate-500 mt-1">{n.time}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 mt-1">
                          {!n.read && <div className="w-1.5 h-1.5 rounded-full bg-sky-400" />}
                          <button
                            onClick={(e) => handleDismissNotification(n.id, e)}
                            title="Dismiss notification"
                            className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-500 hover:text-red-400 transition cursor-pointer"
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* User Email + Logout (visible) */}
          {sessionData.email && (
            <div className="flex items-center gap-2 bg-white/10 px-3 py-1.5 rounded-lg border border-white/10">
              <div className="hidden xl:block text-xs text-white font-medium whitespace-nowrap">{sessionData.email}</div>
              <button
                onClick={handleLogout}
                className="text-xs text-red-300 hover:text-red-400 font-bold transition cursor-pointer"
              >
                Logout
              </button>
            </div>
          )}

          {/* User Avatar with Menu */}
          <div className="relative" ref={userRef}>
            <button
              onClick={() => { setUserMenuOpen(!userMenuOpen); setHelpOpen(false); setNotificationsOpen(false); setTenantInfoOpen(false); }}
              className={`w-9 h-9 rounded-full outline outline-1 flex justify-center items-center cursor-pointer transition-all duration-200 ${userMenuOpen
                ? "ring-2 ring-sky-400/50 outline-white/40 bg-gradient-to-br from-sky-600 to-lime-500"
                : "outline-white/20 bg-gradient-to-br from-sky-700 to-lime-600 hover:ring-2 hover:ring-white/20"
                }`}
            >
              <div className="text-white text-xs font-bold font-['Plus_Jakarta_Sans']">
                {sessionData.email ? sessionData.email.substring(0, 2).toUpperCase() : 'AM'}
              </div>
            </button>

            {/* User Menu Dropdown */}
            {userMenuOpen && (
              <div className="absolute top-[calc(100%+8px)] right-0 w-64 bg-[#0c1f3f] border border-white/10 rounded-xl shadow-2xl overflow-hidden z-[100] animate-[fadeSlideIn_0.15s_ease-out]">
                <div className="p-4 border-b border-white/10">
                  <div className="text-white text-sm font-bold">{sessionData.email || "Signed in"}</div>
                  <div className="text-slate-400 text-[11px] mt-0.5 font-mono">{sessionData.tenantId || "Tenant Admin"}</div>
                </div>
                <div className="p-2 space-y-0.5">
                  {[
                    { label: "Profile Settings", action: () => setCurrentTab("Settings") },
                    { label: "Billing & Usage", action: () => setCurrentTab("Billing") },
                    { label: "Team Members", action: () => setCurrentTab("Settings") },
                  ].map(item => (
                    <button key={item.label} onClick={() => { item.action(); setUserMenuOpen(false); }} className="w-full text-left px-3 py-2.5 hover:bg-white/5 rounded-lg transition flex items-center gap-3 cursor-pointer">
                      <span className="text-slate-200 text-xs font-medium">{item.label}</span>
                    </button>
                  ))}
                </div>
                <div className="p-2 border-t border-white/10">
                  <button onClick={() => { handleLogout(); setUserMenuOpen(false); }} className="w-full text-left px-3 py-2.5 hover:bg-red-500/10 rounded-lg transition flex items-center gap-3 cursor-pointer">
                    <span className="text-red-400 text-xs font-semibold">Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 flex w-full overflow-hidden relative">
        {/* Left Sidebar Section — static, no scroll */}
        <aside className="w-64 h-[calc(100vh-3.5rem)] sticky top-[3.5rem] bg-white border-r-[0.80px] border-slate-200 overflow-y-auto shrink-0 select-none flex flex-col" style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(0,0,0,0.08) transparent' }}>

          {/* Filter box. With 26 screens, scanning the menu is slower than
              typing two letters, and it also gives the operator a way to find a
              screen by what it does rather than by its official name. */}
          <div className="px-3 pt-4 pb-1">
            <div className="relative">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
              </svg>
              <input
                value={navQuery}
                onChange={(e) => setNavQuery(e.target.value)}
                placeholder="Find a screen..."
                aria-label="Filter navigation"
                className="w-full h-8 pl-8 pr-7 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-400 transition"
              />
              {navQuery && (
                <button
                  onClick={() => setNavQuery("")}
                  aria-label="Clear navigation filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition cursor-pointer"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6 6 18M6 6l12 12" /></svg>
                </button>
              )}
            </div>
          </div>

          {/* Sections headers and buttons (Mapped) */}
          <div className="flex-1 flex flex-col gap-4 pt-3 px-3">
            {visibleSections.length === 0 && (
              <div className="px-3 py-6 text-center text-slate-400 text-xs font-['Plus_Jakarta_Sans']">
                No screen matches &ldquo;{navQuery}&rdquo;.
              </div>
            )}
            {visibleSections.map((section, idx) => {
              // A filter result must never be hidden behind a fold, so an
              // active query overrides whatever the operator had collapsed.
              const folded = !navFilter && collapsed[section.section];
              return (
              <div key={idx} className="flex flex-col gap-1">
                <button
                  onClick={() => toggleSection(section.section)}
                  title={section.blurb}
                  aria-expanded={!folded}
                  className="px-3 pb-1.5 pt-0.5 flex justify-between items-center gap-2 group cursor-pointer"
                >
                  <span className="text-slate-500 group-hover:text-slate-800 text-[9.50px] font-normal font-['IBM_Plex_Mono'] uppercase leading-4 tracking-wide transition-colors text-left">{section.section}</span>
                  <svg
                    width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                    className={`shrink-0 text-slate-300 group-hover:text-slate-500 transition-all duration-200 ${folded ? "-rotate-90" : ""}`}
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>
                <div className={`flex flex-col gap-0.5 ${folded ? "hidden" : ""}`}>
                  {section.items.map(item => {
                    const locked = !canAccess(TAB_DOMAIN[item.tabKey]);
                    return (
                    <button
                      key={item.tabKey}
                      onClick={() => setCurrentTab(item.tabKey as any)}
                      // Every item now explains itself on hover. Locked items
                      // still say why they are locked, which is the more useful
                      // message when it applies.
                      title={locked ? `${item.label} -- locked. Request access from your company admin.` : `${item.label} -- ${item.summary}`}
                      className={`w-full px-3 py-2.5 rounded-[10px] inline-flex justify-start items-center gap-2.5 transition-all ${
                        currentTab === item.tabKey
                          ? "bg-slate-900 text-white shadow-md shadow-slate-900/10 font-bold"
                          : locked
                          ? "text-slate-400 hover:bg-slate-100 font-medium"
                          : "text-slate-500 hover:text-slate-900 hover:bg-slate-100 font-medium"
                      }`}
                    >
                      <img
                        src={item.iconPath}
                        className={`w-4 h-4 object-contain transition-all ${currentTab === item.tabKey ? "brightness-0 invert" : "opacity-60 grayscale hover:grayscale-0 hover:opacity-100"}`}
                        alt={item.label}
                      />
                      <div className="justify-center text-sm text-left">{item.label}</div>
                      {locked && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-slate-400">
                          <rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
                        </svg>
                      )}
                      {/* Services carries the only badge in the menu: the live
                          health count. The registry has no static `badge` field
                          because the one that existed said a hardcoded "18". */}
                      {!locked && item.tabKey === "Services" && (
                        <div className="flex-1 min-w-6 inline-flex flex-col justify-start items-end">
                          <div className={`px-1.5 py-px rounded-[20px] flex flex-col justify-start items-start ${currentTab === item.tabKey ? "bg-white/20 text-white backdrop-blur-sm" : "bg-slate-200 text-slate-500"}`}>
                            <div className="justify-center text-[10px] font-semibold font-['IBM_Plex_Mono']">
                              {onlineCount === null || serviceTotal === null ? "…" : `${onlineCount}/${serviceTotal}`}
                            </div>
                          </div>
                        </div>
                      )}
                    </button>
                    );
                  })}
                </div>
              </div>
              );
            })}
          </div>

          {/* Sidebar Footer */}
          <div className="px-3 pt-3.5 pb-3 border-t-[0.80px] border-slate-200 flex flex-col gap-1.5 mt-auto">
            <div className="pb-[0.60px] flex flex-col justify-start items-start">
              <a href="/trust" target="_blank" rel="noopener noreferrer" className="text-slate-500 text-xs font-normal font-['Plus_Jakarta_Sans'] leading-4 hover:text-slate-700 hover:underline">Trust Center</a>
            </div>
            <div className="pb-[0.60px] flex flex-col justify-start items-start">
              <a href="/privacy-policy" target="_blank" rel="noopener noreferrer" className="text-slate-500 text-xs font-normal font-['Plus_Jakarta_Sans'] leading-4 hover:text-slate-700 hover:underline">Privacy</a>
            </div>
            <div className="pt-[1.60px] flex flex-col justify-start items-start">
              <div className="text-slate-500 text-[10px] font-normal font-['IBM_Plex_Mono'] leading-4">Operator portal</div>
            </div>
          </div>
        </aside>

        {/* Main Panel Content Frame — scrollable */}
        <main className="flex-1 px-7 pt-6 pb-14 flex flex-col justify-start items-start bg-slate-50 min-w-0 overflow-y-auto h-[calc(100vh-3.5rem)]">

          <div className="self-stretch flex flex-col justify-start items-start gap-5 w-full">

            {/* Orientation strip: which section you are in, what this screen is
                for, and the steps to work it. Rendered once here rather than
                inside each of the 26 screens so every screen gets it and the
                wording lives in one file. */}
            <ScreenGuide tabKey={currentTab} />

            {/* Dashboard Tab */}
            {currentTab === "Dashboard" && (
              <div className="self-stretch flex flex-col justify-start items-start gap-4 w-full">
                <div className="self-stretch px-6 pt-7 pb-6 bg-white rounded-2xl border-l-[2.40px] border-r-[0.80px] border-t-[0.80px] border-b-[0.80px] border-lime-500 flex flex-col justify-start items-start gap-2 overflow-hidden">
                  <div className="px-2.5 py-[4.80px] bg-stone-100 rounded-[20px] outline outline-1 outline-offset-[-1px] outline-lime-500/30 inline-flex justify-start items-center gap-1.5">
                    <div className="size-3 relative overflow-hidden flex justify-center items-center">
                      <div className="w-1.5 h-[5px] absolute outline outline-1 outline-offset-[-0.50px] outline-lime-500"></div>
                    </div>
                    <div className="justify-center text-lime-600 text-[10px] font-normal font-['IBM_Plex_Mono'] uppercase leading-4 tracking-wide">OPERATOR WORKSPACE</div>
                  </div>
                  <div className="w-96 max-w-96 pt-[5px] flex flex-col justify-start items-start">
                    <div className="justify-center text-slate-800 text-2xl font-bold font-['Plus_Jakarta_Sans'] leading-9">Welcome to {tenantName}</div>
                  </div>
                  <div className="w-[614.88px] max-w-[614.88px] flex flex-col justify-start items-start">
                    <div className="justify-center text-slate-600 text-sm font-normal font-['Plus_Jakarta_Sans'] leading-5">Pick an area below, or use the menu on the left.</div>
                  </div>
                  <div className="self-stretch pt-2.5 inline-flex justify-start items-start">
                    <button type="button" onClick={() => setCurrentTab("Services")} className="min-h-10 px-4 py-3 bg-[#1d64b8] hover:bg-[#154e93] transition rounded-[10px] outline outline-1 outline-offset-[-1px] outline-transparent flex justify-center items-center gap-2">
                      <div className="text-center justify-center text-white text-sm font-bold font-['Plus_Jakarta_Sans']">Review service health</div>
                      <div className="size-4 relative overflow-hidden flex items-center justify-center">
                        <svg className="w-3.5 h-3.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                      </div>
                    </button>
                  </div>
                </div>

                <div className="self-stretch pt-0.5 inline-flex justify-center items-start gap-3">
                  <div className="flex-1 px-4 py-3.5 bg-white rounded-xl outline outline-1 outline-offset-[-1px] outline-slate-200 inline-flex flex-col justify-start items-start gap-1.5">
                    <div className="self-stretch flex flex-col justify-start items-start">
                      <div className="self-stretch justify-center text-slate-500 text-[9.50px] font-normal font-['IBM_Plex_Mono'] uppercase leading-4 tracking-wide">SERVICE HEALTH</div>
                    </div>
                    <div className="self-stretch flex flex-col justify-start items-start">
                      {/* Derived from the live service checks. This tile used to
                          show a fixed "Healthy · 86" for every tenant. */}
                      <div className="self-stretch justify-center text-slate-800 text-base font-extrabold font-['Plus_Jakarta_Sans'] leading-6">
                        {onlineCount === null || serviceTotal === null
                          ? "—"
                          : onlineCount === serviceTotal
                            ? "Healthy"
                            : onlineCount === 0
                              ? "Down"
                              : `Degraded · ${serviceTotal - onlineCount} down`}
                      </div>
                    </div>
                  </div>
                  <div className="flex-1 px-4 py-3.5 bg-white rounded-xl outline outline-1 outline-offset-[-1px] outline-slate-200 inline-flex flex-col justify-start items-start gap-1.5">
                    <div className="self-stretch flex flex-col justify-start items-start">
                      <div className="self-stretch justify-center text-slate-500 text-[9.50px] font-normal font-['IBM_Plex_Mono'] uppercase leading-4 tracking-wide">ACTIVE SERVICES</div>
                    </div>
                    <div className="self-stretch flex flex-col justify-start items-start">
                      <div className="self-stretch justify-center text-slate-800 text-base font-extrabold font-['Plus_Jakarta_Sans'] leading-6">
                        {onlineCount === null || serviceTotal === null ? "—" : `${onlineCount} / ${serviceTotal}`}
                      </div>
                    </div>
                  </div>
                </div>

                <GettingStarted
                  canAccess={canAccess}
                  ready={meLoaded}
                  userCount={usersLoading || usersError ? null : tenantUsers.length}
                  onOpen={setCurrentTab}
                />

                {/* Shown only when the live checks find services down. It used to
                    always say "Payment gateway test is failing" for every tenant. */}
                {onlineCount !== null && serviceTotal !== null && onlineCount < serviceTotal && (
                <div className="self-stretch px-4 py-4 bg-white rounded-2xl border-l-[2.40px] border-r-[0.80px] border-t-[0.80px] border-b-[0.80px] border-yellow-600 inline-flex justify-start items-center gap-3.5">
                  <div className="size-9 py-2.5 bg-orange-100 rounded-[10px] inline-flex flex-col justify-start items-center justify-center">
                    <div className="size-5 relative overflow-hidden flex justify-center items-center">
                      <img src="/image/dashboard/warning-exclamation.svg" className="w-5 h-5 object-contain" alt="Warning" />
                    </div>
                  </div>
                  <div className="flex-1 inline-flex flex-col justify-start items-start gap-0.5">
                    <div className="justify-center text-slate-800 text-sm font-bold font-['Plus_Jakarta_Sans'] leading-5">
                      {serviceTotal - onlineCount === 1 ? "1 service is not reachable" : `${serviceTotal - onlineCount} services are not reachable`}
                    </div>
                    <div className="self-stretch flex flex-col justify-start items-start">
                      <div className="self-stretch justify-center text-slate-600 text-xs font-normal font-['Plus_Jakarta_Sans'] leading-5">Open Services to see which ones and when they were last checked.</div>
                    </div>
                  </div>
                  <button type="button" onClick={() => setCurrentTab("Services")} className="px-3 py-1.5 bg-white rounded-lg outline outline-1 outline-offset-[-1px] outline-slate-300 flex justify-center items-center hover:bg-slate-50 transition cursor-pointer">
                    <div className="text-center justify-center text-slate-800 text-xs font-bold font-['Plus_Jakarta_Sans'] leading-5">Review</div>
                  </button>
                </div>
                )}

                <div className="self-stretch flex flex-col gap-3.5 w-full mt-2">
                  <h2 className="text-base font-extrabold text-slate-900 font-['Plus_Jakarta_Sans']">Your areas</h2>
                  <div className="self-stretch grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 w-full">
                    {SERVICE_GROUPS.flatMap((g) => g.areas).filter((a) => a.tabKey !== null).map((area) => (
                      <ServiceCard key={area.id} area={area} health={areaHealth(area.id)} locked={!canAccess(SERVICE_DOMAIN[area.id])} onOpen={setCurrentTab} />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Main Title Header */}
            {currentTab === "Services" && (
              <div className="self-stretch inline-flex justify-start items-center">
                <div className="w-full h-28 relative">
                  <div className="w-[704px] left-0 top-[20px] absolute inline-flex flex-col justify-start items-start">
                    <div className="justify-center text-slate-800 text-2xl font-extrabold font-['Plus_Jakarta_Sans'] leading-9">
                      {currentConsole === "super-admin"
                        ? "Super Admin Console"
                        : currentConsole === "customer-portal"
                          ? "GoLite Customer Portal"
                          : "Services"
                      }
                    </div>
                  </div>
                  <div className="w-[704px] max-w-[717.36px] pt-px left-0 top-[60px] absolute inline-flex flex-col justify-start items-start">
                    <div className="w-full justify-center text-slate-600 text-sm font-normal font-['Plus_Jakarta_Sans'] leading-5">
                      {currentConsole === "super-admin"
                        ? "Global operational command plane for governing tenants, platform integrity, and global infrastructure health."
                        : currentConsole === "customer-portal"
                          ? "White-label customer operating portal for managing connectivity plans, data usage, billing, and credentials."
                          : "See which services are running and open the screen for each area."
                      }
                    </div>
                    {currentConsole === "tenant-admin" && (
                      <div className="mt-2 inline-flex items-center gap-2 bg-indigo-50/50 border border-indigo-100/50 rounded-lg px-2.5 py-1 select-none">
                        <span className={`inline-block size-2 rounded-full ${
                          onlineCount === null
                            ? "bg-slate-300"
                            : serviceTotal !== null && onlineCount === serviceTotal
                              ? "bg-emerald-500 animate-pulse"
                              : onlineCount === 0
                                ? "bg-rose-500"
                                : "bg-amber-500"
                        }`}></span>
                        <span className="text-slate-600 text-[11px] font-semibold font-['IBM_Plex_Mono']">
                          {onlineCount === null || serviceTotal === null
                            ? "Checking service health…"
                            : onlineCount === serviceTotal
                              ? `All ${serviceTotal} services responding`
                              : `${onlineCount}/${serviceTotal} services responding`
                          }
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Tenant Admin view body */}
            {currentTab === "Services" && currentConsole === "tenant-admin" && (
              <div className="self-stretch flex flex-col justify-start items-start gap-10 w-full transition-all duration-300">
                {/* Working groups */}
                <div className="self-stretch flex flex-col justify-start items-start gap-10 w-full">
                  {SERVICE_GROUPS.map((group) => (
                    <div key={group.id} className="self-stretch flex flex-col gap-3.5 w-full">
                      <h3 className="text-slate-800 text-base font-extrabold font-['Plus_Jakarta_Sans'] leading-6">{group.title}</h3>
                      <div className="self-stretch grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 w-full">
                        {group.areas.map((area) => (
                          <ServiceCard key={area.id} area={area} health={areaHealth(area.id)} locked={!canAccess(SERVICE_DOMAIN[area.id])} onOpen={setCurrentTab} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {currentTab === "Services" && currentConsole === "super-admin" && (
              <div className="self-stretch flex flex-col gap-6 w-full transition-all duration-300">
                {/* This used to be a mockup of the platform console: invented tenant
                    counts, an invented tenant registry and an invented log feed. The
                    real console now exists at /Super-admin, and it is the only place
                    that can show this data honestly — cross-tenant reads need
                    role_platform_admin, which a tenant-console session does not have
                    (only identity-tenancy and order-management honour the override at
                    all). Faking it here was worse than not having it. */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 flex flex-col items-start gap-4">
                  <div>
                    <h3 className="text-slate-800 text-lg font-bold font-['Plus_Jakarta_Sans']">
                      The platform console is a separate application
                    </h3>
                    <p className="text-slate-600 text-sm mt-1 max-w-[640px]">
                      Cross-tenant views — the tenant registry, platform-wide health, the evidence chain — live at{" "}
                      <span className="font-mono text-xs">/Super-admin</span> and require a platform-admin session.
                      This tenant console cannot read another tenant&apos;s data, so anything shown here would be
                      invented rather than measured.
                    </p>
                  </div>
                  <Link
                    href="/Super-admin"
                    className="px-4 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-bold transition shadow-sm"
                  >
                    Open the platform console
                  </Link>
                  <p className="text-[11px] text-slate-400">
                    Signing in there is restricted to <span className="font-mono">super-admin.zoikonex.com</span>.
                  </p>
                </div>
              </div>
            )}

            {/* Customer Portal view body */}
            {currentTab === "Services" && currentConsole === "customer-portal" && (
              <div className="self-stretch flex flex-col gap-6 w-full transition-all duration-300">

                {/* Account Credentials Panel */}
                <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm font-sans flex flex-col md:flex-row gap-5 items-end">
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">BSS Customer ID</label>
                    <input
                      type="text"
                      value={custPortalCustomerId}
                      onChange={(e) => setCustPortalCustomerId(e.target.value)}
                      className="w-full h-10 border border-slate-200 rounded-lg px-3.5 text-xs text-slate-700 bg-slate-50 focus:outline-none focus:border-indigo-500 focus:bg-white font-mono"
                      placeholder="e.g. eac403a6-bf76-49b3-907d-5a4bb6f81f4d"
                    />
                  </div>
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">BSS Billing Account ID / Number</label>
                    <input
                      type="text"
                      value={custPortalAccountId}
                      onChange={(e) => setCustPortalAccountId(e.target.value)}
                      className="w-full h-10 border border-slate-200 rounded-lg px-3.5 text-xs text-slate-700 bg-slate-50 focus:outline-none focus:border-indigo-500 focus:bg-white font-mono"
                      placeholder="e.g. 393d645f-07ca-460c-93f1-939a7676bbe3"
                    />
                  </div>
                  <button
                    onClick={() => fetchPortalInvoices(custPortalAccountId)}
                    className="h-10 px-5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition flex items-center gap-1.5"
                  >
                    Sync Invoices
                  </button>
                </div>

                {/* Status Banner */}
                {portalMessage && (
                  <div className={`p-4 rounded-xl border text-xs font-semibold font-sans text-left ${portalMessage.type === "success"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-600"
                    : "bg-rose-50 border-rose-200 text-rose-600"
                    }`}>
                    {portalMessage.text}
                  </div>
                )}

                {/* Interactive Control Centre Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                  {/* 1. Placing eSIM orders */}
                  <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between min-h-[220px]">
                    <div className="space-y-4">
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Purchase eSIM Plan (POST /v1/orders)</span>
                        <h3 className="text-sm font-bold text-slate-800 mt-2 font-mono">Offer: {orderOfferId.slice(0, 18)}...</h3>
                      </div>
                      <div className="space-y-2.5">
                        <div>
                          <label className="text-[9px] text-slate-400 font-bold uppercase block mb-1">Target Offer ID</label>
                          <input
                            type="text"
                            value={orderOfferId}
                            onChange={(e) => setOrderOfferId(e.target.value)}
                            className="w-full h-8 border border-slate-200 rounded px-2 text-[10px] text-slate-700 bg-slate-50 font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[9px] text-slate-400 font-bold uppercase block mb-1">Target Product ID</label>
                          <input
                            type="text"
                            value={orderProductId}
                            onChange={(e) => setOrderProductId(e.target.value)}
                            className="w-full h-8 border border-slate-200 rounded px-2 text-[10px] text-slate-700 bg-slate-50 font-mono"
                          />
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={handlePlaceOrder}
                      disabled={portalLoading}
                      className="w-full py-2.5 mt-4 bg-sky-700 hover:bg-sky-800 text-white rounded-lg text-xs font-bold transition text-center disabled:bg-slate-400 flex items-center justify-center gap-1.5"
                    >
                      {portalLoading ? "Processing..." : "Place eSIM Order"}
                    </button>
                  </div>

                  {/* 2. Prepaid Balance Wallet */}
                  <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between min-h-[220px]">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Prepaid Balance Wallet</span>
                      {!walletSubscriber ? (
                        <p className="text-xs text-slate-500 mt-3 font-sans leading-relaxed">
                          Enter a subscriber ID to read its prepaid balance from rating-charging.
                        </p>
                      ) : walletQ.isLoading ? (
                        <p className="text-xs text-slate-500 mt-3 font-sans">Loading balance...</p>
                      ) : walletQ.isError ? (
                        <p className="text-xs text-rose-600 mt-3 font-sans leading-relaxed">
                          Could not load balance: {errMessage(walletQ.error, "request failed")}
                        </p>
                      ) : walletQ.data ? (
                        <>
                          <h3 className="text-4xl font-extrabold text-slate-800 mt-3">
                            {formatMoney(walletQ.data.balance_minor_units, walletQ.data.currency)}
                          </h3>
                          <p className="text-xs text-slate-500 mt-1.5 font-sans leading-relaxed">
                            Reserved {formatMoney(walletQ.data.reserved_minor_units, walletQ.data.currency)} &middot; {walletQ.data.status}
                          </p>
                        </>
                      ) : (
                        <p className="text-xs text-slate-500 mt-3 font-sans leading-relaxed">
                          No prepaid balance account exists for this subscriber.
                        </p>
                      )}
                      <p className="text-[10px] text-slate-400 mt-2 font-sans leading-relaxed">
                        Top-up is not available yet: rating-charging has no top-up endpoint.
                      </p>
                    </div>
                    <form
                      className="flex gap-2 mt-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        setWalletSubscriber(walletSubscriberInput.trim());
                      }}
                    >
                      <input
                        type="text"
                        value={walletSubscriberInput}
                        onChange={(e) => setWalletSubscriberInput(e.target.value)}
                        placeholder="Subscriber ID"
                        className="flex-1 h-9 border border-slate-200 rounded px-2 text-[11px] text-slate-700 bg-slate-50 font-mono"
                      />
                      <button
                        type="submit"
                        disabled={!walletSubscriberInput.trim()}
                        className="px-3 h-9 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition disabled:bg-slate-400"
                      >
                        Check balance
                      </button>
                    </form>
                  </div>

                  {/* 3. Run Billing Invoice Cycle */}
                  <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between min-h-[220px]">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Trigger Bill Run (TMF678)</span>
                      <h3 className="text-lg font-bold text-slate-800 mt-3">Account Invoice Cycle</h3>
                      <p className="text-xs text-slate-500 mt-1.5 font-sans leading-relaxed">
                        Invokes draft invoice generation on port 8092 and publishes to ledger.
                      </p>
                    </div>
                    <button
                      onClick={handleRunBilling}
                      disabled={portalLoading}
                      className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition text-center disabled:bg-slate-400 flex items-center justify-center"
                    >
                      {portalLoading ? "Running Cycle..." : "Execute Billing Cycle"}
                    </button>
                  </div>

                </div>

                {/* Invoices List Registry Table */}
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden mt-2">
                  <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Account Issued Invoices (Port 8092)</span>
                    <span className="text-xs bg-purple-50 text-purple-600 px-2 py-0.5 rounded font-mono font-semibold">Ledger Synced</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-slate-600">
                      <thead className="bg-slate-50/50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200">
                        <tr>
                          <th className="px-6 py-3">Invoice ID</th>
                          <th className="px-6 py-3">Bill Cycle</th>
                          <th className="px-6 py-3">Amount</th>
                          <th className="px-6 py-3">Status</th>
                          <th className="px-6 py-3">Issued Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-sans">
                        {portalLoading ? (
                          <tr>
                            <td colSpan={5} className="px-6 py-6">
                              <div className="flex flex-col gap-4">
                                {[1, 2, 3].map(i => (
                                  <div key={i} className="flex items-center justify-between animate-pulse">
                                    <div className="h-4 bg-slate-200 rounded w-1/5"></div>
                                    <div className="h-4 bg-slate-200 rounded w-1/6"></div>
                                    <div className="h-4 bg-slate-200 rounded w-1/6"></div>
                                    <div className="h-4 bg-slate-200 rounded w-1/6"></div>
                                    <div className="h-4 bg-slate-200 rounded w-1/6"></div>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        ) : portalInvoices.length > 0 ? (
                          portalInvoices.map((inv: any) => (
                            <tr key={inv.id}>
                              <td className="px-6 py-4 font-mono text-xs font-bold text-sky-700">{inv.id}</td>
                              <td className="px-6 py-4 text-xs font-semibold">{inv.bill_cycle_id || "CURRENT_CYCLE"}</td>
                              <td className="px-6 py-4 text-xs font-bold">${((inv.amount_minor_units || 4500) / 100).toFixed(2)} {inv.currency_code || "USD"}</td>
                              <td className="px-6 py-4">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono ${inv.status === "ISSUED"
                                  ? "bg-emerald-50 text-emerald-600"
                                  : inv.status === "DRAFT"
                                    ? "bg-amber-50 text-amber-600"
                                    : "bg-slate-50 text-slate-600"
                                  }`}>
                                  {inv.status}
                                </span>
                              </td>
                              <td className="px-6 py-4 text-xs font-mono text-slate-400">
                                {new Date(inv.created_at || Date.now()).toLocaleDateString()}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={5} className="px-6 py-10 text-center text-xs text-slate-400 italic">
                              No billing invoice cycles found for this account. Click "Execute Billing Cycle" above to generate one.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

              </div>
            )}

            {/* Trust Vault Tab */}
            {currentTab === "Trust" && (canAccess(TAB_DOMAIN.Trust) ? (
              <div className="self-stretch flex flex-col justify-start items-start gap-5 w-full font-sans transition-all duration-300">
                <div className="self-stretch inline-flex justify-start items-center">
                  <div className="w-full h-20 relative">
                    <div className="w-[704px] left-0 top-[20px] absolute inline-flex flex-col justify-start items-start">
                      <div className="justify-center text-slate-800 text-2xl font-extrabold font-['Plus_Jakarta_Sans'] leading-9">
                        Trust & procurement vault
                      </div>
                    </div>
                    <div className="w-[704px] max-w-[717.36px] pt-px left-0 top-[60px] absolute inline-flex flex-col justify-start items-start">
                      <div className="w-full justify-center text-slate-600 text-sm font-normal font-['Plus_Jakarta_Sans'] leading-5">
                        Procurement, security, and legal materials for this tenant.
                      </div>
                    </div>
                  </div>
                </div>

                <div className="self-stretch bg-white rounded-2xl outline outline-1 outline-offset-[-1px] outline-slate-200 shadow-sm mt-4 px-6 py-10 flex flex-col items-center justify-center gap-2 text-center">
                  <div className="text-slate-700 text-sm font-semibold font-['Plus_Jakarta_Sans']">No documents available</div>
                  <div className="max-w-xl text-slate-500 text-xs font-['Plus_Jakarta_Sans'] leading-5">
                    The trust vault is not connected to a document service yet, so there are no documents to list,
                    download or request here.
                  </div>
                </div>
              </div>
            ) : (
              <LockedPanel label="Trust Vault" />
            ))}

            {/* Documentation Tab */}
            {currentTab === "Documentation" && (
              <div className="self-stretch flex flex-col justify-start items-start gap-5 w-full font-sans transition-all duration-300">
                <div className="self-stretch pb-1.5 inline-flex justify-start items-center">
                  <div className="inline-flex flex-col justify-start items-start gap-1">
                    <div className="self-stretch flex flex-col justify-start items-start">
                      <div className="justify-center text-slate-800 text-2xl font-extrabold font-['Plus_Jakarta_Sans'] leading-9">Documentation</div>
                    </div>
                    <div className="w-full max-w-[717.36px] pt-px flex flex-col justify-start items-start">
                      <div className="justify-center text-slate-600 text-sm font-normal font-['Plus_Jakarta_Sans'] leading-5">Role-filtered guides and references for your enabled modules.</div>
                    </div>
                  </div>
                </div>

                <div className="w-96 px-3 py-2.5 bg-white rounded-lg outline outline-1 outline-offset-[-1px] outline-slate-300 flex flex-col justify-start items-start overflow-hidden">
                  <div className="self-stretch flex flex-col justify-start items-start overflow-hidden">
                    <input type="text" placeholder="Search documentation…" className="w-full bg-transparent text-slate-700 text-sm font-normal font-['Plus_Jakarta_Sans'] outline-none placeholder-neutral-500" />
                  </div>
                </div>

                <div className="self-stretch grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-[18px] w-full pt-1">
                  {docGuides.map((guide, i) => (
                    <div key={i} className="self-stretch px-5 py-5 bg-white rounded-2xl outline outline-1 outline-offset-[-1px] outline-slate-200 inline-flex flex-col justify-start items-start gap-1.5 hover:shadow-md transition cursor-pointer">
                      <div className="self-stretch flex flex-col justify-start items-start">
                        <div className="self-stretch justify-center text-slate-500 text-[9px] font-normal font-['IBM_Plex_Mono'] uppercase leading-3 tracking-wide">{guide.category}</div>
                      </div>
                      <div className="self-stretch flex flex-col justify-start items-start">
                        <div className="self-stretch justify-center text-sky-700 text-sm font-bold font-['Plus_Jakarta_Sans'] leading-5">{guide.title}</div>
                      </div>
                      <div className="self-stretch flex flex-col justify-start items-start">
                        <div className="self-stretch justify-center text-slate-600 text-xs font-normal font-['Plus_Jakarta_Sans'] leading-5">{guide.desc}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Billing Tab */}
            {currentTab === "Billing" && (canAccess(TAB_DOMAIN.Billing) ? (
              <div className="self-stretch flex flex-col justify-start items-start gap-5 w-full font-sans transition-all duration-300">
                <div className="self-stretch inline-flex justify-between items-center flex-wrap gap-3">
                  <div className="inline-flex flex-col justify-start items-start gap-1">
                    <div className="justify-center text-slate-800 text-2xl font-extrabold font-['Plus_Jakarta_Sans'] leading-9">
                      Billing &amp; commercials
                    </div>
                    <div className="justify-center text-slate-600 text-sm font-normal font-['Plus_Jakarta_Sans'] leading-5">
                      This tenant&apos;s own consumption and invoices, read from the platform rather than estimated.
                    </div>
                  </div>
                </div>

                {/* Every figure below is a count or sum of records a service
                    returned. This panel previously showed invented ones —
                    412,800 subscribers, 18.4M API calls, three $48,200 invoices
                    — which are exactly the numbers someone repeats in a
                    commercial conversation. */}
                <div className="w-full grid grid-cols-1 md:grid-cols-4 gap-4 mt-2">
                  <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col gap-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Customers</span>
                    <span className="text-xl font-bold text-slate-800 font-mono">
                      {commercialsQ.isLoading ? "…" : commercialsQ.data?.customers ?? "—"}
                    </span>
                    <span className="text-[10px] text-slate-400">customer-account</span>
                  </div>
                  <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col gap-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Rated usage records</span>
                    <span className="text-xl font-bold text-slate-800 font-mono">
                      {commercialsQ.isLoading ? "…" : commercialsQ.data?.ratedRecords ?? "—"}
                    </span>
                    <span className="text-[10px] text-slate-400">usage-ingestion-mediation</span>
                  </div>
                  <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col gap-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Invoices issued</span>
                    <span className="text-xl font-bold text-slate-800 font-mono">
                      {commercialsQ.isLoading ? "…" : commercialsQ.data?.issuedCount ?? "—"}
                    </span>
                    <span className="text-[10px] text-slate-400">billing-invoice</span>
                  </div>
                  <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col gap-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Issued value</span>
                    <span className="text-lg font-bold text-slate-800 font-mono break-words">
                      {commercialsQ.isLoading
                        ? "…"
                        : Object.keys(commercialsQ.data?.issuedByCurrency ?? {}).length === 0
                          ? "—"
                          : Object.entries(commercialsQ.data!.issuedByCurrency).map(([c, amt]) => formatMoney(amt, c)).join("  ·  ")}
                    </span>
                    <span className="text-[10px] text-slate-400">Per currency — not summed</span>
                  </div>
                </div>

                {/* Contract details (pathway, usage band, term, renewal) are not
                    shown: no service holds them, and they used to be invented here. */}
                <div className="self-stretch bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between">
                    <div className="text-slate-800 text-base font-bold font-['Plus_Jakarta_Sans']">Invoices</div>
                    <button
                      onClick={() => setCurrentTab("BillingManagement")}
                      className="px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-[11px] font-bold transition cursor-pointer"
                    >
                      Open Billing &amp; Invoice
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-slate-600">
                      <thead className="bg-white text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100">
                        <tr>
                          <th className="px-6 py-4">INVOICE</th>
                          <th className="px-6 py-4">DUE</th>
                          <th className="px-6 py-4">TOTAL</th>
                          <th className="px-6 py-4">STATUS</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-sans">
                        {commercialsQ.isLoading ? (
                          <tr><td colSpan={4} className="px-6 py-10 text-center text-xs text-slate-400">Loading invoices…</td></tr>
                        ) : commercialsQ.isError ? (
                          <tr><td colSpan={4} className="px-6 py-10 text-center text-xs text-rose-600">Could not load invoices.</td></tr>
                        ) : (commercialsQ.data?.invoices ?? []).length === 0 ? (
                          <tr><td colSpan={4} className="px-6 py-10 text-center text-xs text-slate-400">No invoices raised for this tenant.</td></tr>
                        ) : (
                          (commercialsQ.data?.invoices ?? []).slice(0, 8).map((inv) => (
                            <tr key={inv.id}>
                              <td className="px-6 py-4 font-mono text-xs text-slate-600">{inv.invoice_number}</td>
                              <td className="px-6 py-4 text-slate-600 text-xs">
                                {inv.due_date ? new Date(inv.due_date).toLocaleDateString() : "—"}
                              </td>
                              <td className="px-6 py-4 font-bold text-slate-800 font-mono">
                                {formatMoney(inv.total_minor_units, inv.currency_code)}
                              </td>
                              <td className="px-6 py-4">
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold font-mono bg-slate-100 text-slate-600">
                                  {inv.status}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : (
              <LockedPanel label="Billing & Commercials" />
            ))}

            {/* Admin Settings Tab */}
            {currentTab === "Settings" && (canAccess(TAB_DOMAIN.Settings) ? (
              <div className="self-stretch flex flex-col justify-start items-start gap-4 w-full font-sans transition-all duration-300">
                <div className="self-stretch inline-flex justify-between items-center">
                  <div className="inline-flex flex-col justify-start items-start gap-1">
                    <div className="self-stretch flex flex-col justify-start items-start">
                      <div className="justify-center text-slate-800 text-2xl font-extrabold font-['Plus_Jakarta_Sans'] leading-9">Admin & access</div>
                    </div>
                    <div className="w-full max-w-[717.36px] pt-px flex flex-col justify-start items-start">
                      <div className="justify-center text-slate-600 text-sm font-normal font-['Plus_Jakarta_Sans'] leading-5">Users, roles and audit. Permission rule: deny overrides allow.</div>
                    </div>
                  </div>
                  <button
                    onClick={() => setInviteModalOpen(true)}
                    className="min-h-10 px-4 py-3 bg-[#1d64b8] text-white hover:bg-[#154e93] transition rounded-lg font-bold text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>
                    Invite user
                  </button>
                </div>

                {/* Two-factor authentication — real enrolment and policy, wired to
                    identity-tenancy. The row that used to sit in the Single
                    sign-on card was a hardcoded div showing "on" for everyone. */}
                <div className="self-stretch pt-1">
                  <MfaSecurity canManageTenantPolicy />
                </div>

                <div className="self-stretch pt-1 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Tenant profile. Only what the session actually knows: the
                      card used to show "Acme Telecom Corporation" for every
                      tenant with a long ID, a fixed "EU-West" residency, and an
                      SSO card claiming "Okta connected" (no SSO federation exists). */}
                  <div className="px-5 pt-5 pb-7 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col">
                    <div className="pb-2.5">
                      <h3 className="text-slate-800 text-sm font-bold font-['Plus_Jakarta_Sans'] leading-5">Tenant profile</h3>
                    </div>
                    <div className="py-2.5 border-b border-slate-200 flex justify-between items-center">
                      <span className="text-slate-600 text-xs leading-5">Tenant</span>
                      <span className="text-slate-800 text-xs font-semibold leading-5" title={sessionData.tenantId || undefined}>{tenantName}</span>
                    </div>
                    <div className="py-2.5 flex justify-between items-center">
                      <span className="text-slate-600 text-xs leading-5">Brands</span>
                      <span className="text-slate-800 text-xs font-semibold leading-5">{brands.length}</span>
                    </div>
                  </div>

                  {/* Session security */}
                  <SessionSecurityCard />
                </div>

                <BrandsPanel />

                <RolesPanel tenantUsers={tenantUsers} usersLoading={usersLoading} usersError={usersError} onUsersChanged={fetchUsers} />

                {/* Audit Log — Connected to GET /v1/audit-trails */}
                <AuditLogPanel />

              </div>
            ) : (
              <LockedPanel label="Admin Settings" />
            ))}

            {/* Integration Tab */}
            {currentTab === "Integration" && (canAccess(TAB_DOMAIN.Integration) ? (
              <IntegrationTab />
            ) : (
              <LockedPanel label="Integrations" />
            ))}

            {/* Catalog Management Tab */}
            {currentTab === "CatalogManagement" && (canAccess(TAB_DOMAIN.CatalogManagement) ? (
              <CatalogManagement />
            ) : (
              <LockedPanel label="Catalog Management" />
            ))}

            {/* Customer & KYC Management Tab */}
            {currentTab === "CustomerManagement" && (canAccess(TAB_DOMAIN.CustomerManagement) ? (
              <CustomerManagement />
            ) : (
              <LockedPanel label="Customer & KYC Management" />
            ))}

            {currentTab === "CustomerMessages" && (canAccess(TAB_DOMAIN.CustomerMessages) ? (
              <CustomerMessages />
            ) : (
              <LockedPanel label="Customer Messages" />
            ))}

            {currentTab === "SupportTickets" && (canAccess(TAB_DOMAIN.SupportTickets) ? (
              <Tickets />
            ) : (
              <LockedPanel label="Support Tickets" />
            ))}

            {currentTab === "Incidents" && (canAccess(TAB_DOMAIN.Incidents) ? (
              <Incidents tenantName={tenantName} />
            ) : (
              <LockedPanel label="Incidents & On-call" />
            ))}

            {/* Order Management Tab */}
            {currentTab === "OrderManagement" && (canAccess(TAB_DOMAIN.OrderManagement) ? (
              <OrderManagement />
            ) : (
              <LockedPanel label="Order Management" />
            ))}

            {/* Billing & Invoice Tab — billing-invoice service */}
            {currentTab === "BillingManagement" && (canAccess(TAB_DOMAIN.BillingManagement) ? (
              <BillingManagement />
            ) : (
              <LockedPanel label="Billing & Invoice" />
            ))}

            {/* Payments Tab */}
            {currentTab === "PaymentsManagement" && (canAccess(TAB_DOMAIN.PaymentsManagement) ? (
              <PaymentsManagement />
            ) : (
              <LockedPanel label="Payments & Collections" />
            ))}

            {currentTab === "MonthlyBilling" && (canAccess(TAB_DOMAIN.MonthlyBilling) ? (
              <MonthlyBilling />
            ) : (
              <LockedPanel label="Monthly Billing" />
            ))}

            {currentTab === "RefundsWriteOffs" && (canAccess(TAB_DOMAIN.RefundsWriteOffs) ? (
              <RefundsAndWriteOffs />
            ) : (
              <LockedPanel label="Refunds & Write-offs" />
            ))}

            {currentTab === "MoneyPolicies" && (canAccess(TAB_DOMAIN.MoneyPolicies) ? (
              <MoneyPolicies />
            ) : (
              <LockedPanel label="Refund & Fee Policies" />
            ))}

            {/* Tax & Jurisdiction Tab */}
            {currentTab === "TaxJurisdiction" && (canAccess(TAB_DOMAIN.TaxJurisdiction) ? (
              <TaxJurisdiction />
            ) : (
              <LockedPanel label="Tax & Jurisdiction" />
            ))}

            {/* Finance Fabric & Ledger Tab */}
            {currentTab === "FinanceLedger" && (canAccess(TAB_DOMAIN.FinanceLedger) ? (
              <FinanceLedger />
            ) : (
              <LockedPanel label="Finance Fabric & Ledger" />
            ))}

            {/* Usage & Charging Tab — usage-ingestion-mediation + rating-charging */}
            {currentTab === "UsageCharging" && (canAccess(TAB_DOMAIN.UsageCharging) ? (
              <UsageCharging />
            ) : (
              <LockedPanel label="Usage & Charging" />
            ))}

            {/* Partner & Settlement Tab */}
            {currentTab === "PartnerSettlement" && (canAccess(TAB_DOMAIN.PartnerSettlement) ? (
              <PartnerSettlement />
            ) : (
              <LockedPanel label="Partner & Settlement" />
            ))}

            {/* Revenue Assurance Tab — leakage, distinct from Fraud & Risk (P1-9) */}
            {currentTab === "RevenueAssurance" && (canAccess(TAB_DOMAIN.RevenueAssurance) ? (
              <RevenueAssurance />
            ) : (
              <LockedPanel label="Revenue Assurance" />
            ))}

            {/* Fraud & Risk Tab — abuse, distinct from Revenue Assurance (P1-9) */}
            {currentTab === "FraudRisk" && (canAccess(TAB_DOMAIN.FraudRisk) ? (
              <FraudRisk />
            ) : (
              <LockedPanel label="Fraud & Risk" />
            ))}

            {currentTab === "BrandSetup" && (canAccess(TAB_DOMAIN.BrandSetup) ? (
              <BrandSetup onOpen={setCurrentTab} />
            ) : (
              <LockedPanel label="Brand Setup" />
            ))}

            {/* Dunning, Collections & Disputes Tab */}
            {currentTab === "MissedPayments" && (canAccess(TAB_DOMAIN.MissedPayments) ? (
              <MissedPayments />
            ) : (
              <LockedPanel label="Missed Payments" />
            ))}

            {currentTab === "DunningDisputes" && (canAccess(TAB_DOMAIN.DunningDisputes) ? (
              <DunningDisputes />
            ) : (
              <LockedPanel label="Dunning & Disputes" />
            ))}

            {/* Access Groups Tab — the group half of RBAC */}
            {currentTab === "AccessGroups" && (canAccess(TAB_DOMAIN.AccessGroups) ? (
              <AccessGroups />
            ) : (
              <LockedPanel label="Access Groups" />
            ))}

            {/* Customer Lifecycle & KYC Tab */}
            {currentTab === "CustomerLifecycleKyc" && (canAccess(TAB_DOMAIN.CustomerLifecycleKyc) ? (
              <CustomerLifecycleKyc />
            ) : (
              <LockedPanel label="Customer Lifecycle & KYC" />
            ))}

            {/* SIM Inventory Tab */}
            {currentTab === "SimInventory" && (canAccess(TAB_DOMAIN.SimInventory) ? (
              <SimInventory />
            ) : (
              <LockedPanel label="SIM Inventory" />
            ))}

            {/* Safe Connections: granted by name only, never by an admin role */}
            {currentTab === "SafeConnections" && meLoaded && (hasExplicitPermission(me, "customer:safe-connections:manage") ? (
              <SafeConnections />
            ) : (
              <LockedPanel label="Safe Connections, which is given by name to trained handlers only (administrators do not have it)" />
            ))}

            {/* Evidence Ledger Tab */}
            {currentTab === "EvidenceLedger" && (canAccess(TAB_DOMAIN.EvidenceLedger) ? (
              <EvidenceLedger />
            ) : (
              <LockedPanel label="Cryptographic Evidence Ledger" />
            ))}

            {/* Reporting & Regulatory Tab */}
            {currentTab === "RegulatoryExports" && (canAccess(TAB_DOMAIN.RegulatoryExports) ? (
              <RegulatoryExports />
            ) : (
              <LockedPanel label="Reporting & Regulatory" />            ))}


          </div>

        </main>

        {/* New User Invite Modal */}
        {isInviteModalOpen && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out]">
            <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-[600px] flex flex-col overflow-hidden">
              {/* Header */}
              <div className="flex justify-between items-center p-5 border-b border-slate-200">
                <h2 className="text-slate-800 text-lg font-bold font-['Plus_Jakarta_Sans']">New user</h2>
                <button
                  onClick={closeInviteModal}
                  aria-label="Close"
                  className="text-slate-400 hover:text-slate-600 transition cursor-pointer"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </button>
              </div>

              {/* Body */}
              <div className="p-6 flex flex-col gap-5 overflow-y-auto max-h-[75vh]">
                <div className="flex flex-col gap-1.5">
                  <label className="text-slate-700 text-sm font-semibold">Email</label>
                  <input
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-slate-800 text-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition shadow-sm"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-slate-700 text-sm font-semibold">Full name</label>
                  <input
                    type="text"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-slate-800 text-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition shadow-sm"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-slate-700 text-sm font-semibold">Temporary password</label>
                  <div className="flex gap-3">
                    <input
                      type="text"
                      id="temp-password"
                      value={invitePassword}
                      onChange={(e) => setInvitePassword(e.target.value)}
                      className="flex-1 bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-slate-800 text-sm outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition shadow-sm font-mono"
                    />
                    <button
                      onClick={() => setInvitePassword(generatePassword())}
                      className="px-4 py-2.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg text-sm font-semibold transition border border-slate-300 shadow-sm cursor-pointer"
                    >
                      Generate
                    </button>
                  </div>
                  <p className="text-slate-500 text-xs mt-0.5">At least 12 characters — shown once after creation, so save it.</p>
                </div>

                <div className="pt-2">
                  <h3 className="text-slate-500 text-[11px] font-bold tracking-wider uppercase mb-3">What can they access?</h3>
                  <PermissionPicker rules={inviteRules} onChange={setInviteRules} />
                  {inviteRules.length === 0 && (
                    <p className="text-slate-500 text-xs mt-2">
                      Nothing selected — this user will be able to sign in but won&apos;t see any dashboard
                      section yet. You can also assign them a role later.
                    </p>
                  )}
                </div>
              </div>

              {/* Footer */}
              <div className="p-5 border-t border-slate-200 bg-slate-50 flex justify-end gap-3">
                <button
                  onClick={closeInviteModal}
                  className="px-4 py-2 text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition font-semibold text-sm cursor-pointer shadow-sm"
                >
                  Cancel
                </button>
                <button
                  onClick={handleCreateUser}
                  disabled={isCreatingUser}
                  className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-sm font-bold transition shadow-sm cursor-pointer disabled:opacity-70 flex items-center gap-2"
                >
                  {isCreatingUser ? (
                    <>
                      <svg className="animate-spin h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
                      </svg>
                      Creating...
                    </>
                  ) : "Create user"}
                </button>
              </div>

            </div>
          </div>
        )}

        {/* Success Modal */}
        {createdUserDetails && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out]">
            <div className="bg-[#0f172a] border border-slate-700/60 rounded-xl shadow-2xl w-[500px] flex flex-col overflow-hidden">
              {/* Header */}
              <div className="flex justify-between items-center p-5 border-b border-slate-700/60">
                <h2 className="text-white text-lg font-bold">User created</h2>
                <button
                  onClick={() => setCreatedUserDetails(null)}
                  aria-label="Close"
                  className="text-slate-400 hover:text-white transition cursor-pointer"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </button>
              </div>

              {/* Body */}
              <div className="p-6 flex flex-col gap-5">
                <p className="text-slate-300 text-sm leading-relaxed">
                  This is the only time the temporary password is shown. Copy it now and share it with them securely.
                </p>

                <div className="bg-[#1e293b] border border-slate-700 rounded-xl p-5 font-mono text-[13px] text-slate-300 shadow-inner whitespace-pre-wrap">
                  {buildInvite({
                    label: "your account",
                    tenantId: createdUserDetails.tenantId,
                    email: createdUserDetails.email,
                    password: createdUserDetails.password,
                  })}
                </div>

                <button
                  onClick={() => {
                    navigator.clipboard.writeText(buildInvite({
                      label: "your account",
                      tenantId: createdUserDetails.tenantId,
                      email: createdUserDetails.email,
                      password: createdUserDetails.password,
                    }));
                    toast.success("Login details copied");
                  }}
                  className="w-full py-2.5 bg-white/5 hover:bg-white/10 text-white border border-slate-600 rounded-lg text-sm font-semibold transition cursor-pointer"
                >
                  Copy login details
                </button>
              </div>

              {/* Footer */}
              <div className="p-5 flex justify-end gap-3">
                <button
                  onClick={() => setCreatedUserDetails(null)}
                  className="px-6 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-900 rounded-lg text-sm font-bold transition shadow-sm cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

/**
 * Card id to the port of the service actually behind it.
 *
 * Several cards are views onto one service — rt-charging and rating-engine are
 * both rating-charging (8085). The health probe de-duplicates on this,
 * so those cards share one service's status instead of being counted separately.
 */
const SERVICE_ID_TO_PORT: Record<string, number> = {
  "prod-catalog": 8082,
  "rt-charging": 8085,
  "rating-engine": 8085,
  "billing-invoice": 8092,
  "payments-collections": 8096,
  "partner-settlement": 8086,
  "cust-lifecycle": 8081,
  "esim-sim-mgmt": 8083,
  "taxation-regulatory": 8089,
  "compliance-kyc": 8091,
  "evidence-ledger": 8093,
  "analytics-reporting": 8098,
  "mediation-usage": 8094,
  "api-gateway": 8097,
};
