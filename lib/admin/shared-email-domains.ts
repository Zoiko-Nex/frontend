// Email domains that many unrelated people share, so the part after "@" says
// nothing about which tenant workspace a user belongs to. The login screens
// skip the workspace guess for these (frontend #160).
export const SHARED_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  'gmail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'zoikonex.com',
]);
