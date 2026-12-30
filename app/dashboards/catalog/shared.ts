import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/admin/client";
import { formatMoney } from "@/lib/admin/money";

export interface Plan {
  id: string;
  product_name: string;
  product_type: string;
  charge_structure: string;
  currency_code: string;
  status: string;
  created_at: string;
  sellable: boolean;
  carrier_mapping_state?: string;
}

/** Price lives on price rules, never on the plan itself. */
export interface Price {
  id: string;
  product_id: string;
  amount_minor_units: number;
  currency_code: string;
  charge_structure?: string;
  billing_period?: string;
}

export interface Allowance {
  service: "DATA" | "HOTSPOT" | "CALLS" | "TEXTS";
  unlimited: boolean;
  amount?: number;
  unit?: string;
  after_limit?: string;
}

export const TYPES: Record<string, string> = {
  PREPAID: "Prepaid plan", POSTPAID: "Postpaid plan", HYBRID: "Hybrid plan", BUNDLE: "Bundle", ADDON: "Add-on", ESIM: "eSIM", IOT: "IoT plan",
  DEVICE_PROTECTION: "Device protection", VAS: "Extra service", WHOLESALE: "Wholesale", NETWORK_API: "Network API",
};

export const SERVICES: Record<Allowance["service"], string> = { DATA: "High-speed data", HOTSPOT: "Hotspot data", CALLS: "Calls", TEXTS: "Texts" };

/** "5 GB, then slowed" */
export function allowanceText(a: Allowance): string {
  if (a.unlimited) return "Unlimited";
  const after = a.after_limit === "SLOWED" ? ", then slowed" : a.after_limit === "STOPS" ? ", then stops" : "";
  return `${(a.amount ?? 0).toLocaleString("en-US")} ${a.unit === "MINUTES" || a.unit === "MESSAGES" ? a.unit.toLowerCase() : a.unit}${after}`;
}

const PERIODS: Record<string, string> = { MONTHLY: " a month", ANNUAL: " a year" };

export const priceText = (p: Price) =>
  formatMoney(p.amount_minor_units, p.currency_code) + (p.charge_structure === "ONE_TIME" ? " once" : p.charge_structure === "USAGE_BASED" ? " per use" : (PERIODS[p.billing_period ?? ""] ?? ""));

export function usePrices(planId: string, enabled = true) {
  return useQuery({
    queryKey: ["catalog", "price-rules", planId],
    queryFn: async () => (await api.get<{ price_rules?: Price[] }>("catalogue", `/v1/products/${planId}/price-rules`)).price_rules ?? [],
    enabled,
  });
}

/** What a monthly or one-time price is sent as. */
export const priceBody = (productId: string, amount: number, currency: string, country: string, monthly: boolean) => ({
  product_id: productId,
  amount_minor_units: amount,
  currency_code: currency,
  charge_structure: monthly ? "RECURRING" : "ONE_TIME",
  billing_period: monthly ? "MONTHLY" : "ONE_TIME",
  rounding_policy_id: "rp_half_up_2",
  country_code: country,
  jurisdiction_code: country,
});

const HOME: Record<string, string> = { USD: "US", GBP: "GB" };
/** The country a currency belongs to, where that is certain. */
export const homeOf = (currency: string) => HOME[currency] ?? "";
export const currencyOf = (country: string) => Object.keys(HOME).find((c) => HOME[c] === country) ?? "";
