/**
 * Technical settings for providers whose integration contract is known, so an
 * operator registering one picks the provider instead of typing eight exact
 * values. Each preset fills only transport settings that the provider's
 * interface document fixes. The commercial topology is never part of a preset:
 * it is a legal declaration made per connection (RegisterConnector.tsx).
 *
 * Add a provider here only when its values come from an agreed interface
 * document, and cite it in `source`.
 */
export interface ProviderPreset {
  id: string;
  label: string;
  /** Where the values come from, for maintainers. Not shown to operators. */
  source: string;
  /** Suggested connector name; the tenant's name is appended. */
  namePrefix: string;
  /**
   * The integration service ships this provider's result codes and rate limits
   * (backend `reference-data/<provider_name>/`), applied with
   * POST …/reference-data/apply. Set it only when that directory exists.
   */
  shipsReferenceData?: boolean;
  /**
   * The provider's login endpoint for a JWT_PASSWORD_GRANT credential. The
   * credential form pre-fills it; the operator still sees and can change it.
   */
  loginUrl?: string;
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

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: "nexus",
    label: "MVNOC Nexus (T-Mobile US)",
    source: "ZN-INT-IDD-001 header, §3 (login) and §9 (timeout); no provider sandbox, so UAT runs on registered test SIMs (§15)",
    namePrefix: "Nexus",
    shipsReferenceData: true,
    loginUrl: "https://api.nexus.mvnoc.ai/auth/login",
    fields: {
      provider_name: "nexus",
      connector_type: "MVNE_PLATFORM",
      auth_type: "JWT_PASSWORD_GRANT",
      base_url: "https://api.nexus.mvnoc.ai",
      api_version: "v1",
      timeout_ms: "30000",
      uat_mode: "PRODUCTION_TEST_SUBSCRIBERS",
    },
  },
];

export function findPreset(id: string): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((p) => p.id === id);
}

/**
 * The preset whose provider_name matches a registered connector's. Matches the
 * backend, which lower-cases and trims provider_name.
 */
export function presetForProvider(providerName: string): ProviderPreset | undefined {
  const name = providerName.trim().toLowerCase();
  return PROVIDER_PRESETS.find((p) => p.fields.provider_name === name);
}

/**
 * True when the integration service ships reference data for this connector's
 * provider. Matches the backend, which lower-cases and trims provider_name.
 */
export function shipsReferenceData(providerName: string): boolean {
  return !!presetForProvider(providerName)?.shipsReferenceData;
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
