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
 * What an activation request for `env` needs, shown before the request is made
 * so a refusal is not the first the operator hears of it.
 *
 * The blocking checks mirror integration-ecosystem's RequestActivation
 * (usecase/onboarding): an ACTIVE credential for the environment the
 * qualification uses (a provider with no sandbox qualifies with its production
 * credential), at least one test SIM for UAT on production, and a complete
 * commercial topology for PRODUCTION. The backend stays the authority; this
 * only says in advance what it will say.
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

  const loading = creds.isLoading || ops.isLoading || (uatOnProduction && subs.isLoading);
  const error = creds.error || ops.error || (uatOnProduction ? subs.error : null);
  if (!env || loading || error) return { checks: [] as Check[], ready: false, loading, error };

  const credentialEnv = env === "SANDBOX" && uatOnProduction ? "PRODUCTION" : env;
  const checks: Check[] = [
    {
      label: credentialEnv === env
        ? `An active ${credentialEnv} credential`
        : `An active PRODUCTION credential (this provider has no sandbox, so UAT uses it)`,
      done: (creds.data ?? []).some((c) => c.environment === credentialEnv && c.status === "ACTIVE"),
      blocking: true,
      fix: "credentials",
      fixLabel: "Add credential",
    },
  ];
  if (env === "SANDBOX" && uatOnProduction) {
    checks.push({
      label: "At least one registered test SIM",
      done: (subs.data ?? []).length > 0,
      blocking: true,
      fix: "rules",
      fixLabel: "Register test SIMs",
    });
  }
  if (env === "PRODUCTION") {
    const missing = TOPOLOGY.filter((f) => !connector[f.key]).length;
    checks.push({
      label: missing ? `Commercial topology complete (${missing} field${missing === 1 ? "" : "s"} missing)` : "Commercial topology complete",
      done: missing === 0,
      blocking: true,
      fix: "connector",
      fixLabel: "Review connector",
    });
  }
  checks.push({
    label: "Operations registered, so there is something to call",
    done: (ops.data ?? []).length > 0,
    blocking: false,
    fix: "operations",
    fixLabel: "Register operations",
  });

  return { checks, ready: checks.every((c) => c.done || !c.blocking), loading, error };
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
