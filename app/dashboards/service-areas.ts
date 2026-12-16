/**
 * The business areas shown as cards on the Dashboard and Services screens.
 *
 * One list for both screens. They used to keep their own copies, with fixed
 * "ACTIVE" labels and version numbers that came from nowhere.
 *
 * `tabKey` is the screen the card opens. It is null when the platform has no
 * endpoints for that area yet; the card then says so instead of borrowing the
 * health of another service.
 */
export interface ServiceArea {
  id: string;
  name: string;
  description: string;
  icon: string;
  tabKey: string | null;
}

export interface ServiceGroup {
  id: string;
  title: string;
  areas: ServiceArea[];
}

const ICONS = "/image/dashboard";

export const SERVICE_GROUPS: ServiceGroup[] = [
  {
    id: "monetization",
    title: "Selling and billing",
    areas: [
      { id: "prod-catalog", name: "Product Catalog", description: "The plans, bundles and add-ons you sell.", icon: `${ICONS}/services.svg`, tabKey: "CatalogManagement" },
      { id: "rt-charging", name: "Real-Time Charging", description: "Prepaid balances and charging while a customer uses the service.", icon: `${ICONS}/charging-lightning.svg`, tabKey: "UsageCharging" },
      { id: "rating-engine", name: "Rating & Pricing", description: "Works out the price of each call, message and data session.", icon: `${ICONS}/bar-chart.svg`, tabKey: "UsageCharging" },
      { id: "billing-invoice", name: "Billing & Invoicing", description: "Bill cycles and customer invoices.", icon: `${ICONS}/document.svg`, tabKey: "BillingManagement" },
      { id: "payments-collections", name: "Payments & Collections", description: "Take payments and make refunds.", icon: `${ICONS}/credit-card.svg`, tabKey: "PaymentsManagement" },
      { id: "partner-settlement", name: "Partner & Settlement", description: "What you owe partners and what they owe you.", icon: `${ICONS}/user-profile.svg`, tabKey: "PartnerSettlement" },
    ],
  },
  {
    id: "customer",
    title: "Customers",
    areas: [
      { id: "cust-lifecycle", name: "Customers & Accounts", description: "Customer records and their accounts.", icon: `${ICONS}/user-profile.svg`, tabKey: "CustomerManagement" },
      { id: "compliance-kyc", name: "Identity Checks (KYC)", description: "Check who a customer is before you serve them.", icon: `${ICONS}/shield-check.svg`, tabKey: "CustomerLifecycleKyc" },
      { id: "notifications-campaigns", name: "Notifications & Campaigns", description: "Messages to customers by SMS, email and push.", icon: `${ICONS}/notifications-bell.svg`, tabKey: null },
    ],
  },
  {
    id: "connectivity",
    title: "SIMs and network",
    areas: [
      { id: "esim-sim-mgmt", name: "Orders, SIM & eSIM", description: "Place orders and follow each SIM or eSIM.", icon: `${ICONS}/mobile-sim.svg`, tabKey: "OrderManagement" },
      { id: "mediation-usage", name: "Usage Records", description: "Usage received from the network, cleaned and ready to price.", icon: `${ICONS}/bar-chart.svg`, tabKey: "UsageCharging" },
      { id: "number-inventory", name: "Number Inventory", description: "Phone number ranges and reservations.", icon: `${ICONS}/checkbox-list.svg`, tabKey: null },
      { id: "iot-connectivity", name: "IoT Connectivity", description: "Manage groups of connected devices.", icon: `${ICONS}/iot-cloud.svg`, tabKey: null },
    ],
  },
  {
    id: "compliance",
    title: "Tax, records and reports",
    areas: [
      { id: "taxation-regulatory", name: "Tax", description: "Tax rules by location and tax exemptions.", icon: `${ICONS}/shield-check.svg`, tabKey: "TaxJurisdiction" },
      { id: "evidence-ledger", name: "Evidence Ledger", description: "Permanent record of important events.", icon: `${ICONS}/document.svg`, tabKey: "EvidenceLedger" },
      { id: "analytics-reporting", name: "Regulatory Reports", description: "Reports you file with regulators.", icon: `${ICONS}/bar-chart.svg`, tabKey: "RegulatoryExports" },
      { id: "ai-gov-controls", name: "AI Governance", description: "Rules for what AI may do and who approves it.", icon: `${ICONS}/shield-check.svg`, tabKey: null },
    ],
  },
  {
    id: "platform",
    title: "Connections",
    areas: [
      { id: "api-gateway", name: "Integrations & Webhooks", description: "Connect your network provider and other systems.", icon: `${ICONS}/code-tags.svg`, tabKey: "Integration" },
    ],
  },
];
