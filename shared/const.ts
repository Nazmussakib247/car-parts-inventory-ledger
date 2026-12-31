export const COOKIE_NAME = "app_session_id";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;
export const UNAUTHED_ERR_MSG = "Please sign in (10001)";
export const NOT_ADMIN_ERR_MSG = "You do not have required permission (10002)";
export const READ_ONLY_ERR_MSG =
  "The demo account is read-only. Sign in with a staff account to make changes.";
export const DEMO_EMAIL = "demo@carparts-ledger.dev";

export const STAFF_ROLES = [
  "owner",
  "manager",
  "sales",
  "storekeeper",
  "accountant",
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
