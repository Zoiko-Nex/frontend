/**
 * integration-ecosystem from the super-admin console: every record shape and
 * every call, in one place.
 *
 * Each screen used to declare its own partial `Connector` and call the API with
 * its own guess at field names, and they drifted: the activation screen read
 * `role` where the API sends `approval_role`, the credential form sent
 * `value`/`header_name` where the API needs `username`/`password`/`login_url`,
 * and the mapping form posted fields the API does not accept. Types here mirror
 * the Go DTOs field for field; change them only alongside the backend.
 *
 * Every call takes the tenant it acts for. Connectors live in a tenant (one per
 * parent brand), and a platform admin reads them with an `X-Tenant-ID`
 * override — without it the platform tenant's own, empty, data comes back and
 * looks like "no connectors". Every mutation sends an `Idempotency-Key`, but
 * today integration-ecosystem de-duplicates on it only for `POST …/invoke`; the
 * other mutations ignore it, so screens disable their buttons while a request is
 * in flight. `invoke` takes the key from its caller, which keeps one key per
 * logical submission so retrying a call whose answer was lost replays it
 * instead of sending a second provider write.
 */

import { platformApi } from "./platform/client";

const SVC = "integration";

// ─── Records ──────────────────────────────────────────────────────────────────

export interface Connector {
  connector_id: string;
  connector_name: string;
  connector_type: string;
  provider_name: string;
  status: string;
  auth_type: string;
  base_url?: string;
  api_version?: string;
  timeout_ms: number;
  /** Only while SUSPENDED: the state resuming returns to. */
  suspended_from?: string;
  rate_limit_per_minute?: number;
  scope_type: string;
  uat_mode: string;
  certified_at?: string;
  certified_by?: string;

  // ── §4.1 commercial topology: declared, never defaulted ──
  tenancy_mode?: string;
  contracting_entity?: string;
  credential_scope?: string;
  funds_flow_mode?: string;
  merchant_or_payee_role?: string;
  regulated_role?: string;
  data_processing_role?: string;
  revenue_presentation?: string;
  arrangement_version?: string;

  created_at: string;
  updated_at: string;
}

/** The allowed values for connector fields, served by the backend. */
export interface ConnectorVocabulary {
  connector_types: string[];
  auth_types: string[];
  tenancy_modes: string[];
  credential_scopes: string[];
  revenue_presentations: string[];
  merchant_or_payee_roles: string[];
  data_processing_roles: string[];
  uat_modes: string[];
  approval_roles: string[];
  environments: string[];
  subscriber_identifier_types: string[];
}

/** One provider's fixed settings, from GET /v1/providers/catalog. */
export interface CatalogProvider {
  provider_name: string;
  label: string;
  name_prefix: string;
  source: string;
  connector_type: string;
  auth_type: string;
  base_url: string;
  api_version: string;
  timeout_ms: number;
  uat_mode: string;
  login_url?: string;
  token_url?: string;
  ships_reference_data: boolean;
}

export interface Credential {
  credential_id: string;
  connector_id: string;
  environment: string;
  credential_type: string;
  fingerprint: string;
  status: string;
  submitted_by: string;
  created_at: string;
  hint?: string;
  expires_at?: string;
  last_used_at?: string;
}

export interface Operation {
  operation_id: string;
  operation_name: string;
  http_method: string;
  path_template: string;
  is_retryable: boolean;
  certification_status: string;
  certified_at?: string;
  certified_by?: string;
  description?: string;
}

export interface Approval {
  approval_id: string;
  approval_role: string;
  approver_identity: string;
  decision: "APPROVED" | "REJECTED";
  note?: string;
  decided_at: string;
  /** Set when a super-admin signed this role alone; the reason they gave. */
  override_reason?: string;
}

export interface Activation {
  activation_id: string;
  connector_id: string;
  environment: string;
  maker_identity: string;
  maker_at: string;
  adapter_version?: string;
  qualification_status: string;
  qualification_suite?: string;
  qualification_digest?: string;
  qualification_at?: string;
  qualification_override_reason?: string;
  approvals_complete: boolean;
  checker_identity?: string;
  checked_at?: string;
  checker_override_reason?: string;
  state: string;
  reject_reason?: string;
  approvals?: Approval[];
  created_at: string;
}

export interface ReadinessGate {
  id: string;
  name: string;
  status: "BLOCKED" | "PARTIAL" | "READY_TO_ASSESS" | string;
  blockers?: string[];
  done?: string[];
}

export interface Readiness {
  connector_id: string;
  connector_status: string;
  operations_registered: number;
  operations_certified: number;
  note?: string;
  readiness: {
    idd: string;
    idd_version: string;
    provider: string;
    gates: ReadinessGate[];
    operations_catalogued: number;
    verified_result_codes: number;
    captured_fixtures: number;
    activatable: boolean;
    why_not?: string;
  };
}

export interface ResultCode {
  code: string;
  message_match?: string;
  code_family: string;
  severity: string;
  outcome_class: string;
  provider_resubmittable?: boolean;
  requires_escalation: boolean;
  message: string;
  action_to_fix?: string;
  source_document: string;
  source_version?: string;
  version: number;
}

export interface RatePolicy {
  rate_policy_id: string;
  policy_name: string;
  scope: "CONNECTOR" | "SUBSCRIBER" | string;
  applies_to: string[];
  max_requests: number;
  window_seconds: number;
  min_interval_seconds: number;
  source_reference: string;
  version: number;
  updated_at: string;
  updated_by: string;
}

/** Names the mapping a connector's plan and billing codes are kept in. The connector id follows it: the backend allows a name once across all tenants. */
export const PROVIDER_CODES_MAPPING = "provider-plan-codes";
export interface MappingDefinition { mapping_id: string; mapping_name: string; version: string; is_registered: boolean; is_active: boolean; created_by?: string; registered_by?: string; registration_override_reason?: string }
export interface NewMappingEntry { entry_kind: "PLAN" | "BILLING_CODE"; canonical_value: string; provider_value: string; notes?: string }
export interface MappingEntry { entry_id: string; entry_kind: string; canonical_value: string; provider_value: string; notes?: string; is_active: boolean }
export interface ProviderCodes { mappingId?: string; mapping?: MappingDefinition; plans: MappingEntry[]; billingCodes: MappingEntry[] }

export interface TestSubscriber {
  test_subscriber_id: string;
  identifier_type: "MSISDN" | "ICCID";
  identifier_last4: string;
  label: string;
  expires_at?: string;
  created_at: string;
  created_by: string;
}

export interface BrandAuthorization {
  brand_authorization_id: string;
  authorized_brand: string;
  authorization_reference: string;
  authorized_on: string;
  expires_on?: string;
  created_at: string;
  created_by: string;
}

/** POST …/operations/seed: PARTIAL when some operations failed to register. */
/** POST /v1/connectors/{id}/reference-data/apply, 200 answer. */
export interface ReferenceDataApplied {
  status: "APPLIED";
  source_document: string;
  source_version: string;
  result_codes: { created: number; updated: number; unchanged: number };
  rate_policies: { set: number; unchanged: number };
}

export interface SeedResult {
  status: "SEEDED" | "PARTIAL";
  result?: { connector_id: string; registered: string[] | null; already_present: string[] | null; failed?: Record<string, string> };
  note?: string;
  error?: string;
}

export interface CallbackEndpoint {
  callback_endpoint_id: string;
  allowed_source_cidrs: string[];
  enforce_source_allowlist: boolean;
  port_out_unavailable_code: string;
  /** Identical notifications without a transaction or batch id within this window are redeliveries. */
  redelivery_window_seconds: number;
  url_path_template: string;
  created_at: string;
  created_by: string;
  updated_at: string;
}

export interface CreatedCallbackEndpoint {
  endpoint: CallbackEndpoint;
  url_path: string;
  url?: string;
  note: string;
}

export interface ProviderCallback {
  callback_id: string;
  request_type: string;
  provider_transaction_id?: string;
  batch_id?: string;
  result_code?: string;
  result_class?: string;
  outcome?: string;
  /** Whether this notification carried the operation's final word (holds and PENDING do not). */
  outcome_final: boolean;
  matched_invocation_id?: string;
  status: string;
  answered_code?: string;
  received_at: string;
  delivery_count: number;
}

/** A partial update: an absent field keeps its value; an empty list of sources accepts from nowhere. */
export interface CallbackEndpointSettings {
  allowed_source_cidrs?: string[];
  enforce_source_allowlist?: boolean;
  port_out_unavailable_code?: string;
  redelivery_window_seconds?: number;
}

export interface Invocation {
  invocation_id: string;
  operation_name: string;
  http_method: string;
  response_status?: number;
  attempts: number;
  duration_ms: number;
  outcome: string;
  error_summary?: string;
  provider_result_code?: string;
  provider_result_class?: string;
  provider_warning_codes?: string[];
  provider_transaction_id?: string;
  is_uat: boolean;
  created_at: string;
}

export interface InvokeResult {
  invocation_id: string;
  provider: string;
  status: number;
  outcome: string;
  attempts: number;
  duration_ms: number;
  outcome_class?: string;
  provider_code?: string;
  provider_message?: string;
  action_to_fix?: string;
  requires_escalation?: boolean;
  warning_codes?: string[];
  provider_transaction_id?: string;
  uat?: boolean;
  response?: unknown;
  response_text?: string;
}

// ─── Query keys ───────────────────────────────────────────────────────────────

export const integrationKeys = {
  all: (tenant: string) => ["integration", tenant] as const,
  vocabulary: () => ["integration", "vocabulary"] as const,
  providerCatalog: () => ["integration", "provider-catalog"] as const,
  connectors: (tenant: string) => ["integration", tenant, "connectors"] as const,
  connector: (tenant: string, id: string) => ["integration", tenant, "connector", id] as const,
  part: (tenant: string, id: string, part: string) => ["integration", tenant, "connector", id, part] as const,
};

// ─── Calls ────────────────────────────────────────────────────────────────────

const as = (tenant: string) => ({ asTenant: tenant });
const mutate = (tenant: string) => ({ asTenant: tenant, idempotencyKey: platformApi.uuid() });
const c = (id: string) => `/v1/connectors/${encodeURIComponent(id)}`;

export const integrationApi = {
  vocabulary: () => platformApi.get<ConnectorVocabulary>(SVC, "/v1/connector-vocabulary"),
  providerCatalog: async () =>
    (await platformApi.get<{ providers: CatalogProvider[] }>(SVC, "/v1/providers/catalog")).providers ?? [],

  listConnectors: async (tenant: string) =>
    (await platformApi.get<{ connectors: Connector[] }>(SVC, "/v1/connectors", as(tenant))).connectors ?? [],
  getConnector: (tenant: string, id: string) => platformApi.get<Connector>(SVC, c(id), as(tenant)),
  /** One key per registration form, so a retry after a lost answer replays instead of creating a second DRAFT. */
  registerConnector: (tenant: string, idempotencyKey: string, body: Record<string, unknown>) =>
    platformApi.post<{ connector_id: string }>(SVC, "/v1/connectors", body, { asTenant: tenant, idempotencyKey }),
  /** Commercial details, before go-live only. A blank field keeps its stored value. */
  declareCommercialDetails: (tenant: string, id: string, details: Record<string, string>) =>
    platformApi.patch<Connector>(SVC, `${c(id)}/commercial-details`, details, mutate(tenant)),
  suspendConnector: (tenant: string, id: string, reason: string) =>
    platformApi.post(SVC, `${c(id)}/suspend`, { reason }, mutate(tenant)),
  /** Ends a suspension: the connector returns to the state it was suspended from. */
  resumeConnector: (tenant: string, id: string) =>
    platformApi.post<{ status: string }>(SVC, `${c(id)}/resume`, {}, mutate(tenant)),
  /** How long one provider call may take, 1000 to 50000 ms. */
  setConnectorTimeout: (tenant: string, id: string, timeoutMs: number) =>
    platformApi.patch<Connector>(SVC, `${c(id)}/timeout`, { timeout_ms: timeoutMs }, mutate(tenant)),

  listCredentials: async (tenant: string, id: string) =>
    (await platformApi.get<{ credentials: Credential[] }>(SVC, `${c(id)}/credentials`, as(tenant))).credentials ?? [],
  submitCredential: (tenant: string, id: string, body: Record<string, unknown>) =>
    platformApi.post<Credential>(SVC, `${c(id)}/credentials`, body, mutate(tenant)),
  /** Revoke a credential; `compromised` starts the INT-LCM-005 one-hour clock. */
  revokeCredential: (tenant: string, credentialId: string, note: string, compromised: boolean) =>
    platformApi.delWithBody(SVC, `/v1/credentials/${encodeURIComponent(credentialId)}${compromised ? "?compromised=true" : ""}`,
      { note }, mutate(tenant)),

  listOperations: async (tenant: string, id: string) =>
    (await platformApi.get<{ operations: Operation[] }>(SVC, `${c(id)}/operations`, as(tenant))).operations ?? [],
  seedOperations: (tenant: string, id: string) =>
    platformApi.post<SeedResult>(SVC, `${c(id)}/operations/seed`, {}, mutate(tenant)),
  /** SANDBOX_PASSED needs proof: a successful call on record, or a note saying how it was tested. */
  certifyOperation: (tenant: string, operationId: string, status: "SANDBOX_PASSED" | "CERTIFIED" | "REVOKED", evidenceNote?: string) =>
    platformApi.post(SVC, `/v1/operations/${encodeURIComponent(operationId)}/certify`, { status, ...(evidenceNote ? { evidence_note: evidenceNote } : {}) }, mutate(tenant)),

  readiness: (tenant: string, id: string) =>
    platformApi.get<Readiness>(SVC, `${c(id)}/certification-readiness`, as(tenant)),

  listResultCodes: async (tenant: string, id: string) =>
    (await platformApi.get<{ result_codes: ResultCode[] }>(SVC, `${c(id)}/result-codes`, as(tenant))).result_codes ?? [],
  importResultCodes: (tenant: string, id: string, document: unknown) =>
    platformApi.post<{ created: number; updated: number; unchanged: number }>(SVC, `${c(id)}/result-codes/import`,
      document, mutate(tenant)),

  /** Applies the result codes and rate limits the service ships for the connector's provider. */
  applyReferenceData: (tenant: string, id: string) =>
    platformApi.post<ReferenceDataApplied>(SVC, `${c(id)}/reference-data/apply`, {}, mutate(tenant)),

  listRatePolicies: async (tenant: string, id: string) =>
    (await platformApi.get<{ rate_policies: RatePolicy[] }>(SVC, `${c(id)}/rate-policies`, as(tenant))).rate_policies ?? [],
  setRatePolicies: (tenant: string, id: string, document: unknown) =>
    platformApi.put<{ rate_policies: RatePolicy[] }>(SVC, `${c(id)}/rate-policies`, document, mutate(tenant)),
  removeRatePolicy: (tenant: string, id: string, policyId: string) =>
    platformApi.del(SVC, `${c(id)}/rate-policies/${encodeURIComponent(policyId)}`, mutate(tenant)),

  listTestSubscribers: async (tenant: string, id: string) =>
    (await platformApi.get<{ test_subscribers: TestSubscriber[] }>(SVC, `${c(id)}/test-subscribers`, as(tenant))).test_subscribers ?? [],
  addTestSubscriber: (tenant: string, id: string, body: { identifier_type: string; identifier: string; label: string; expires_at?: string }) =>
    platformApi.post<TestSubscriber>(SVC, `${c(id)}/test-subscribers`, body, mutate(tenant)),
  removeTestSubscriber: (tenant: string, id: string, subscriberId: string) =>
    platformApi.del(SVC, `${c(id)}/test-subscribers/${encodeURIComponent(subscriberId)}`, mutate(tenant)),

  listBrandAuthorizations: async (tenant: string, id: string) =>
    (await platformApi.get<{ brand_authorizations: BrandAuthorization[] }>(SVC, `${c(id)}/brand-authorizations`, as(tenant))).brand_authorizations ?? [],
  addBrandAuthorization: (tenant: string, id: string, body: { authorized_brand: string; authorization_reference: string; authorized_on: string; expires_on?: string }) =>
    platformApi.post<BrandAuthorization>(SVC, `${c(id)}/brand-authorizations`, body, mutate(tenant)),
  revokeBrandAuthorization: (tenant: string, id: string, authorizationId: string) =>
    platformApi.del(SVC, `${c(id)}/brand-authorizations/${encodeURIComponent(authorizationId)}`, mutate(tenant)),

  /** Plans and billing codes the provider gave this connector, from its own mapping registry. */
  listProviderCodes: async (tenant: string, id: string): Promise<ProviderCodes> => {
    const defs = ((await platformApi.get<{ mappings: MappingDefinition[] | null }>(SVC, `${c(id)}/mappings`, as(tenant))).mappings ?? []).filter((d) => d.is_active);
    const entries = (await Promise.all(defs.map(async (d) =>
      (await platformApi.get<{ entries: MappingEntry[] | null }>(SVC, `/v1/mappings/${encodeURIComponent(d.mapping_id)}/entries`, as(tenant))).entries ?? []))).flat().filter((e) => e.is_active)
      .sort((x, y) => x.provider_value.localeCompare(y.provider_value));
    const mapping = defs.find((d) => d.mapping_name.startsWith(PROVIDER_CODES_MAPPING));
    return {
      mappingId: mapping?.mapping_id,
      mapping,
      plans: entries.filter((e) => e.entry_kind === "PLAN"),
      billingCodes: entries.filter((e) => e.entry_kind === "BILLING_CODE"),
    };
  },
  /** Adds to the connector's code list, creating it on first use. It stays unregistered: orders do not use it until a second person attests it. */
  addProviderCodes: async (tenant: string, id: string, mappingId: string | undefined, entries: NewMappingEntry[]) => {
    const target = mappingId ?? (await platformApi.post<MappingDefinition>(SVC, `${c(id)}/mappings`, { mapping_name: `${PROVIDER_CODES_MAPPING}:${id}`, version: "1" }, mutate(tenant))).mapping_id;
    return platformApi.post<{ entries: MappingEntry[] }>(SVC, `/v1/mappings/${encodeURIComponent(target)}/entries`, { entries }, mutate(tenant));
  },

  /** Approves the code list so orders can use it. A super-admin approving codes they added gives a reason. */
  registerMapping: (tenant: string, mappingId: string, overrideReason?: string) =>
    platformApi.post<{ status: string }>(SVC, `/v1/mappings/${encodeURIComponent(mappingId)}/register`,
      overrideReason ? { override_reason: overrideReason } : {}, mutate(tenant)),

  getCallbackEndpoint: (tenant: string, id: string) =>
    platformApi.get<CallbackEndpoint>(SVC, `${c(id)}/callback-endpoints`, as(tenant)),
  /** Without `rotate`, creating while an endpoint is active is refused (409), so a retried request cannot kill the URL MVNOC holds. */
  createCallbackEndpoint: (tenant: string, id: string, body: CallbackEndpointSettings & { rotate?: boolean }) =>
    platformApi.post<CreatedCallbackEndpoint>(SVC, `${c(id)}/callback-endpoints`, body, mutate(tenant)),
  updateCallbackEndpoint: (tenant: string, id: string, endpointId: string, body: CallbackEndpointSettings) =>
    platformApi.put<CallbackEndpoint>(SVC, `${c(id)}/callback-endpoints/${encodeURIComponent(endpointId)}`, body, mutate(tenant)),
  listCallbacks: async (tenant: string, id: string) =>
    (await platformApi.get<{ callbacks: ProviderCallback[] }>(SVC, `${c(id)}/callbacks?limit=50`, as(tenant))).callbacks ?? [],

  listActivations: (tenant: string, id: string) =>
    platformApi.get<{ activations: Activation[]; required_approvals: string[] }>(SVC, `${c(id)}/activation-requests`, as(tenant)),
  requestActivation: (tenant: string, id: string, environment: string, adapterVersion?: string) =>
    platformApi.post<{ activation: Activation; required_approvals: string[] }>(SVC, `${c(id)}/activation-requests`,
      { environment, adapter_version: adapterVersion }, mutate(tenant)),
  recordQualification: (tenant: string, activationId: string, body: { suite: string; digest: string; passed: boolean; override_reason?: string }) =>
    platformApi.post<Activation>(SVC, `/v1/activations/${encodeURIComponent(activationId)}/qualification`, body, mutate(tenant)),
  approve: (tenant: string, activationId: string, body: { role: string; decision: "APPROVED" | "REJECTED"; note?: string; override_reason?: string }) =>
    platformApi.post<Activation>(SVC, `/v1/activations/${encodeURIComponent(activationId)}/approvals`, body, mutate(tenant)),
  /** override_reason: a super-admin acting alone (backend refuses it from anyone else). */
  activate: (tenant: string, activationId: string, overrideReason?: string) =>
    platformApi.post<Activation>(SVC, `/v1/activations/${encodeURIComponent(activationId)}/activate`,
      overrideReason ? { override_reason: overrideReason } : {}, mutate(tenant)),
  withdraw: (tenant: string, activationId: string, reason: string) =>
    platformApi.post<Activation>(SVC, `/v1/activations/${encodeURIComponent(activationId)}/withdraw`, { reason }, mutate(tenant)),

  listInvocations: async (tenant: string, id: string) =>
    (await platformApi.get<{ invocations: Invocation[] }>(SVC, `/v1/invocations?connector_id=${encodeURIComponent(id)}&limit=50`, as(tenant))).invocations ?? [],
  /**
   * Calls a provider operation. A provider refusal (422), a pending answer
   * (202) and an unknown outcome (502) all come back as an InvokeResult: they
   * are answers to show the operator — with the provider's code and remedy —
   * not exceptions. Only failures with no invocation behind them throw.
   */
  invoke: async (tenant: string, id: string, operation: string, payload: unknown, idempotencyKey: string, pathParams?: Record<string, string>): Promise<InvokeResult> => {
    try {
      const body = pathParams && Object.keys(pathParams).length > 0 ? { operation, payload, path_params: pathParams } : { operation, payload };
      return await platformApi.post<InvokeResult>(SVC, `${c(id)}/invoke`, body, { asTenant: tenant, idempotencyKey });
    } catch (e) {
      const body = (e as { body?: unknown }).body as Partial<InvokeResult> | undefined;
      if (body && typeof body === "object" && typeof body.invocation_id === "string") return body as InvokeResult;
      throw e;
    }
  },
};
