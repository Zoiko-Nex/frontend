"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { ApiException } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { integrationApi, integrationKeys, type CreatedCallbackEndpoint } from "@/lib/admin/integration";
import { platformApi } from "@/lib/admin/platform/client";
import { Chip } from "../console";
import { environmentForUatMode, type ProviderLogin, type ProviderPreset } from "../providerPresets";

type ProgressState = "pending" | "running" | "ok" | "present" | "error";
export interface ProgressStep {
  label: string;
  state: ProgressState;
  detail?: string;
}
type Mark = (i: number, state: ProgressState, detail?: string) => void;

const PROGRESS_CHIP: Record<ProgressState, { tone: string; text: string }> = {
  pending: { tone: "c-grey", text: "waiting" },
  running: { tone: "c-grey", text: "working…" },
  ok: { tone: "c-green", text: "done" },
  present: { tone: "c-green", text: "already done" },
  error: { tone: "c-red", text: "failed" },
};

export function ProgressList({ steps }: { steps: ProgressStep[] }) {
  return (
    <ul role="status" style={{ listStyle: "none", padding: 0, margin: "12px 0 0", display: "flex", flexDirection: "column", gap: 8 }}>
      {steps.map((st) => (
        <li key={st.label} style={{ fontSize: 12 }}>
          <Chip tone={PROGRESS_CHIP[st.state].tone}>{PROGRESS_CHIP[st.state].text}</Chip>{" "}
          <span className="strong">{st.label}</span>
          {st.detail && <div style={{ opacity: 0.75, marginTop: 2, color: st.state === "error" ? "var(--danger)" : undefined }}>{st.detail}</div>}
        </li>
      ))}
    </ul>
  );
}

export const SETUP_LABELS = ["Load the carrier's rules", "Load the list of carrier actions", "Create the address for carrier updates"];

/**
 * The provider's standard setup, each an existing action run in order: carrier
 * rules (result codes and rate limits), the operation catalogue, and the
 * callback endpoint. Nothing already there is changed: loaded carrier rules
 * are left as they are (reloading resets hand corrections; that stays a
 * separate, confirmed action), the catalogue registers only what is missing,
 * and an existing endpoint is never rotated. A step that fails does not stop
 * the next. Returns the callback URL when one was created: it carries a secret
 * and is never readable again, so the caller must show it.
 */
export async function runProviderSetup(tenant: string, id: string, mark: Mark,
  { shipsReferenceData = true }: { shipsReferenceData?: boolean } = {}): Promise<CreatedCallbackEndpoint | null> {
  let created: CreatedCallbackEndpoint | null = null;

  mark(0, "running");
  if (!shipsReferenceData) {
    // Nothing to load: the platform reads this carrier's answers itself.
    mark(0, "present", "Not needed for this carrier.");
  } else try {
    const [codes, policies] = await Promise.all([integrationApi.listResultCodes(tenant, id), integrationApi.listRatePolicies(tenant, id)]);
    if (codes.length > 0 && policies.length > 0) {
      mark(0, "present", `${codes.length} result codes and ${policies.length} rate limits, left as they are.`);
    } else if (codes.length > 0 || policies.length > 0) {
      // Half loaded: applying would reset whatever was corrected by hand, so a person decides.
      mark(0, "error", `Only partly loaded (${codes.length} result codes, ${policies.length} rate limits). Open Carrier rules and choose Reload carrier rules.`);
    } else {
      const r = await integrationApi.applyReferenceData(tenant, id);
      mark(0, "ok", `${r.result_codes.created} result codes and ${r.rate_policies.set} rate limits.`);
    }
  } catch (e) {
    mark(0, "error", errMessage(e, "Could not load the carrier rules"));
  }

  mark(1, "running");
  try {
    const r = await integrationApi.seedOperations(tenant, id);
    // The backend sends a Go nil slice as null when nothing is new.
    const registered = r.result?.registered?.length ?? 0;
    const present = r.result?.already_present?.length ?? 0;
    if (r.status === "PARTIAL") mark(1, "error", `Partly loaded (${registered} new, ${present} already there): ${r.error ?? "some failed"}`);
    else if (registered === 0 && present > 0) mark(1, "present", `All ${present} actions were already there.`);
    else mark(1, "ok", `${registered} actions added${present ? `, ${present} already there` : ""}.`);
  } catch (e) {
    mark(1, "error", errMessage(e, "Could not load the carrier actions"));
  }

  mark(2, "running");
  try {
    let exists = true;
    try {
      await integrationApi.getCallbackEndpoint(tenant, id);
    } catch (e) {
      // Only the API's own "no endpoint yet" means create; anything else is an error.
      if (e instanceof ApiException && e.status === 404 && e.code === "NOT_FOUND") exists = false;
      else throw e;
    }
    if (exists) {
      mark(2, "present", "Left as it is.");
    } else {
      created = await integrationApi.createCallbackEndpoint(tenant, id, {});
      mark(2, "ok", "Send it to the carrier. Updates are refused until the carrier's own addresses are added under Callbacks.");
    }
  } catch (e) {
    mark(2, "error", errMessage(e, "Could not create the address"));
  }
  return created;
}

const PARTS = ["credentials", "result-codes", "rate-policies", "operations", "callback-endpoint", "readiness"];

/**
 * Connects a known provider from the login it issued: registers the
 * connector (unless one is given), stores the login, then runs the standard
 * setup. State lives here, not in the form, so the once-only callback URL
 * survives the form going away when the stored login appears. Running again
 * continues where it stopped: nothing that succeeded is repeated.
 */
export function useProviderConnect({ tenant, tenantName, preset, connector }: {
  tenant: string;
  tenantName?: string;
  preset: ProviderPreset;
  connector?: { connector_id: string; uat_mode: string };
}) {
  const qc = useQueryClient();
  const [connectorId, setConnectorId] = useState(connector?.connector_id ?? "");
  const [registrationKey] = useState(() => platformApi.uuid());
  const [saves, setSaves] = useState(0);
  const loginSaved = saves > 0;
  const [steps, setSteps] = useState<ProgressStep[] | null>(null);
  const [running, setRunning] = useState(false);
  const [created, setCreated] = useState<CreatedCallbackEndpoint | null>(null);

  /** Without a login, only the standard setup runs. */
  const run = async (login?: ProviderLogin) => {
    setRunning(true);
    const labels = [...(connector ? [] : ["Create the connection"]), ...(login || loginSaved ? ["Save the login"] : []), ...SETUP_LABELS];
    setSteps(labels.map((label) => ({ label, state: "pending" })));
    const mark: Mark = (at, state, detail) =>
      setSteps((prev) => (prev ?? []).map((s, n) => (n === at ? { ...s, state, detail } : s)));
    let i = 0;
    let id = connectorId;
    try {
      if (!connector) {
        if (id) mark(i, "ok");
        else {
          mark(i, "running");
          const { timeout_ms, ...fields } = preset.fields;
          const r = await integrationApi.registerConnector(tenant, registrationKey, {
            ...fields, timeout_ms: Number(timeout_ms), connector_name: `${preset.namePrefix} — ${tenantName ?? ""}`,
          });
          id = r.connector_id;
          setConnectorId(id);
          qc.invalidateQueries({ queryKey: integrationKeys.connectors(tenant) });
          mark(i, "ok");
        }
        i++;
      }
      if (loginSaved && !login) {
        mark(i++, "ok");
      } else if (login) {
        mark(i, "running");
        const environment = environmentForUatMode(connector?.uat_mode ?? preset.fields.uat_mode);
        await integrationApi.submitCredential(tenant, id, login.kind === "client"
          ? { environment, credential_type: preset.fields.auth_type, client_id: login.clientId, client_secret: login.clientSecret, token_url: preset.tokenUrl }
          : { environment, credential_type: preset.fields.auth_type, username: login.username, password: login.password, login_url: preset.loginUrl });
        setSaves((n) => n + 1);
        mark(i++, "ok", "Kept in the secure vault. It is first used when you make a call.");
      }
      const offset = i;
      const url = await runProviderSetup(tenant, id, (n, state, detail) => mark(offset + n, state, detail),
        { shipsReferenceData: preset.shipsReferenceData });
      if (url) setCreated(url);
    } catch (e) {
      // Only creating the connection or saving the login lands here; without them the rest cannot run.
      mark(i, "error", errMessage(e, "This step was refused"));
    }
    if (id) {
      qc.invalidateQueries({ queryKey: integrationKeys.connector(tenant, id) });
      for (const part of PARTS) qc.invalidateQueries({ queryKey: integrationKeys.part(tenant, id, part) });
    }
    setRunning(false);
  };

  const finished = !!steps && !running;
  return {
    run, running, steps, connectorId, loginSaved, saves, created,
    clearCreated: () => setCreated(null),
    failed: finished && steps.some((s) => s.state === "error"),
    succeeded: finished && steps.every((s) => s.state === "ok" || s.state === "present"),
  };
}
