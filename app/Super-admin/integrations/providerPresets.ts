import { useQuery } from "@tanstack/react-query";

import { integrationApi, integrationKeys, type CatalogProvider } from "@/lib/admin/integration";

/**
 * Technical settings for providers whose integration contract is known, so an
 * operator registering one picks the provider instead of typing exact values.
 * They come from the integration service (GET /v1/providers/catalog), the same
 * list the backend applies when a connector is registered, so the console and
 * the API cannot disagree. The commercial topology is never part of a preset:
 * it is a legal declaration made per connection (RegisterConnector.tsx).
 */
export interface ProviderPreset {
  id: string;
  label: string;
  /** Suggested connector name; the tenant's name is appended. */
  namePrefix: string;
  /** The service ships this provider's result codes and rate limits. */
  shipsReferenceData: boolean;
  /** Login endpoint of a JWT_PASSWORD_GRANT credential; pre-filled, still editable. */
  loginUrl?: string;
  /** Token endpoint of an OAUTH2_CLIENT_CREDENTIALS credential; pre-filled, still editable. */
  tokenUrl?: string;
  fields: {
    provider_name: string;
    connector_type: string;
    auth_type: string;
    base_url: string;
    api_version: string;
    timeout_ms: string;
    uat_mode: string;
  };
}

function toPreset(p: CatalogProvider): ProviderPreset {
  return {
    id: p.provider_name,
    label: p.label,
    namePrefix: p.name_prefix,
    shipsReferenceData: p.ships_reference_data,
    loginUrl: p.login_url || undefined,
    tokenUrl: p.token_url || undefined,
    fields: {
      provider_name: p.provider_name,
      connector_type: p.connector_type,
      auth_type: p.auth_type,
      base_url: p.base_url,
      api_version: p.api_version,
      timeout_ms: String(p.timeout_ms),
      uat_mode: p.uat_mode,
    },
  };
}

/** The providers the integration service knows. Empty while loading or on error. */
export function useProviderPresets(): { presets: ProviderPreset[]; loading: boolean; error: unknown } {
  const q = useQuery({ queryKey: integrationKeys.providerCatalog(), queryFn: integrationApi.providerCatalog, staleTime: Infinity });
  return { presets: (q.data ?? []).map(toPreset), loading: q.isLoading, error: q.error };
}

/** The preset whose provider_name matches a connector's, as the backend matches it (trimmed, lower-case). */
export function presetFor(presets: readonly ProviderPreset[], providerName: string): ProviderPreset | undefined {
  const name = providerName.trim().toLowerCase();
  return presets.find((p) => p.fields.provider_name === name);
}

/** The preset for one connector's provider. */
export function usePresetForProvider(providerName: string): ProviderPreset | undefined {
  return presetFor(useProviderPresets().presets, providerName);
}

/** The kind of login a preset needs: a username and password, or a client id and secret. */
export type ProviderLogin =
  | { kind: "password"; username: string; password: string }
  | { kind: "client"; clientId: string; clientSecret: string };

export function loginKind(preset: ProviderPreset): ProviderLogin["kind"] {
  return preset.fields.auth_type === "OAUTH2_CLIENT_CREDENTIALS" ? "client" : "password";
}

/**
 * The credential environment a connector's UAT mode implies: a provider with no
 * sandbox runs UAT on its production credential. Only a preselection: the
 * operator sees it in the form and can change it before storing.
 */
const ENVIRONMENT_FOR_UAT_MODE: Record<string, string> = {
  PRODUCTION_TEST_SUBSCRIBERS: "PRODUCTION",
  PROVIDER_SANDBOX: "SANDBOX",
};

export function environmentForUatMode(uatMode: string): string {
  return ENVIRONMENT_FOR_UAT_MODE[uatMode] ?? "";
}
