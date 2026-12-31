export const ENV = {
  cookieSecret: process.env.JWT_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  isProduction: process.env.NODE_ENV === "production",
  adminEmail: (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD ?? "",
  adminName: process.env.ADMIN_NAME ?? "Shop owner",
  demoLogin: process.env.DEMO_LOGIN === "true",
  trustProxy: process.env.TRUST_PROXY === "true",
};

// Passwords that appeared in docs or examples. They are refused for any account.
export const EXAMPLE_PASSWORDS = [
  "change-this-password",
  "changeme",
  "password",
  "admin123",
  "12345678",
];

export function assertProductionConfig() {
  if (!ENV.isProduction) return;
  if (ENV.cookieSecret.length < 32)
    throw new Error("JWT_SECRET must be at least 32 characters in production");
  if (!ENV.databaseUrl) throw new Error("DATABASE_URL is required");
}
