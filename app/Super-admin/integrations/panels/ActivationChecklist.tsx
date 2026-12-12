"use client";

import { useQuery } from "@tanstack/react-query";

import { integrationApi, integrationKeys, type Connector } from "@/lib/admin/integration";
import { TOPOLOGY } from "./Setup";

export type SetupStep = "connector" | "credentials" | "rules" | "operations";

interface Check {
  label: string;
  done: boolean;
  /** A blocking check makes the backend refuse the request; the others only make it useless. */
  blocking: boolean;
  fix: SetupStep;
  fixLabel: string;
}

/**
 * The commercial topology fields integration-ecosystem's assertTopologyComplete
 * (usecase/onboarding) requires before a PRODUCTION request. The console's
 * TOPOLOGY list also shows contracting_entity and credential_scope; those are
 * recommended here, not blocking, because the backend does not refuse without
 * them.
 */
const REQUIRED_FOR_PRODUCTION = new Set<keyof Connector>([
  "tenancy_mode", "funds_flow_mode", "merchant_or_payee_role", "regulated_role",
  "data_processing_role", "revenue_presentation", "arrangement_version",
]);

/** Connector statuses a SANDBOX request may start from (backend: ErrUATNotFromLive). */
const SANDBOX_FROM = new Set(["DRAFT", "CONTRACTED", "SANDBOX"]);

/**
 * What an activation request for `env` needs, shown before the request is made
 * so a refusal is not the first the operator hears of it.
 *
 * The blocking checks follow integration-ecosystem's RequestActivation
 * (usecase/onboarding): for PRODUCTION a complete topology, and not a
 * ZOIKO_MANAGED arrangement whose revenue presentation is UNDER_REVIEW; for
 * SANDBOX a connector that is not already certified or live; an ACTIVE
 * credential for the environment qualification uses (a provider with no
 * sandbox qualifies with its production credential); and at least one test SIM
 * for UAT on production.
 *
 * The backend stays the authority. A check whose data could not be loaded is
 * left out rather than counted as failed, so a lookup error never stops an
 * operator from asking the backend itself.
 */
export function useActivationChecklist(tenant: string, connector: Connector, env: string) {
  const id = connector.connector_id;
  const uatOnProduction = connector.uat_mode === "PRODUCTION_TEST_SUBSCRIBERS";
  const creds = useQuery({ queryKey: integrationKeys.part(tenant, id, "credentials"), queryFn: () => integrationApi.listCredentials(tenant, id) });
  const subs = useQuery({
    queryKey: integrationKeys.part(tenant, id, "test-subscribers"),
    queryFn: () => integrationApi.listTestSubscribers(tenant, id),
    enabled: uatOnProduction,
  });
  const ops = useQuery({ queryKey: integrationKeys.part(tenant, id, "operations"), queryFn: () => integrationApi.listOperations(tenant, id) });

  const needsSubs = env === "SANDBOX" && uatOnProduction;
  const loading = creds.isLoading || ops.isLoading || (needsSubs && subs.isLoading);
  if (!env || loading) return { checks: [] as Check[], ready: !!env && !loading, loading, unchecked: false };

  const checks: Check[] = [];

  if (env === "SANDBOX" && !SANDBOX_FROM.has(connector.status)) {
    checks.push({
      label: `Connector not already certified or live (it is ${connector.status}, so UAT cannot be reopened)`,
      done: false, blocking: true, fix: "connector", fixLabel: "View connector",
    });
  }

  if (env === "PRODUCTION") {
    const missingRequired = TOPOLOGY.filter((f) => REQUIRED_FOR_PRODUCTION.has(f.key) && !connector[f.key]).length;
    checks.push({
      label: missingRequired
        ? `Commercial topology complete (${missingRequired} required field${missingRequired === 1 ? "" : "s"} missing)`
        : "Commercial topology complete",
      done: missingRequired === 0, blocking: true, fix: "connector", fixLabel: "Review connector",
    });
    if (connector.tenancy_mode === "ZOIKO_MANAGED") {
      checks.push({
        label: "Revenue presentation decided (UNDER_REVIEW is refused for a Zoiko-managed arrangement)",
        done: connector.revenue_presentation !== "UNDER_REVIEW", blocking: true, fix: "connector", fixLabel: "Review connector",
      });
    }
    const missingRecommended = TOPOLOGY.filter((f) => !REQUIRED_FOR_PRODUCTION.has(f.key) && !connector[f.key]);
    if (missingRecommended.length) {
      checks.push({
        label: `Also recommended: ${missingRecommended.map((f) => f.label.toLowerCase()).join(", ")}`,
        done: false, blocking: false, fix: "connector", fixLabel: "Review connector",
      });
    }
  }

  const credentialEnv = needsSubs ? "PRODUCTION" : env;
  if (!creds.error) {
    checks.push({
      label: credentialEnv === env
        ? `An active ${credentialEnv} credential`
        : "An active PRODUCTION credential (this provider has no sandbox, so UAT uses it)",
      done: (creds.data ?? []).some((c) => c.environment === credentialEnv && c.status === "ACTIVE"),
      blocking: true, fix: "credentials", fixLabel: "Add credential",
    });
  }

  if (needsSubs && !subs.error) {
    checks.push({
      label: "At least one registered test SIM",
      done: (subs.data ?? []).length > 0, blocking: true, fix: "rules", fixLabel: "Register test SIMs",
    });
  }

  if (!ops.error) {
    checks.push({
      label: "Operations registered, so there is something to call",
      done: (ops.data ?? []).length > 0, blocking: false, fix: "operations", fixLabel: "Register operations",
    });
  }

  const unchecked = !!creds.error || (needsSubs && !!subs.error);
  return { checks, ready: checks.every((c) => c.done || !c.blocking), loading, unchecked };
}

export function ActivationChecklist({ checks, onGoToStep }: { checks: Check[]; onGoToStep: (step: SetupStep) => void }) {
  if (checks.length === 0) return null;
  return (
    <ul aria-label="Before requesting activation" style={{ listStyle: "none", padding: 0, margin: "10px 0", display: "grid", gap: 6 }}>
      {checks.map((c) => (
        <li key={c.label} style={{ display: "grid", gridTemplateColumns: "18px 1fr auto", alignItems: "center", gap: 8, fontSize: 13 }}>
          <span aria-hidden style={{ textAlign: "center", color: c.done ? "var(--success, #15803d)" : c.blocking ? "var(--danger, #b91c1c)" : "var(--warning, #b45309)" }}>
            {c.done ? "✓" : c.blocking ? "✗" : "!"}
          </span>
          <span>
            {c.label}
            <span className="sr-only">{c.done ? " — done" : c.blocking ? " — required" : " — recommended"}</span>
          </span>
          {!c.done && (
            <button type="button" className="btn btn-ghost btn-sm" style={{ width: "auto" }} onClick={() => onGoToStep(c.fix)}>{c.fixLabel} →</button>
          )}
        </li>
      ))}
    </ul>
  );
}
