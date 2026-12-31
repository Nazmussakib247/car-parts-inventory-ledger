import path from "node:path";
import { DEMO_EMAIL } from "@shared/const";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { products } from "../../drizzle/schema";
import * as db from "../db";
import { ENV } from "./env";
import { hashPassword, passwordProblem } from "./password";

export async function runMigrations() {
  const database = await db.getDb();
  if (!database) return;
  await migrate(database, {
    migrationsFolder: path.resolve(process.cwd(), "drizzle"),
  });
}

/**
 * The owner account comes only from ADMIN_EMAIL / ADMIN_PASSWORD.
 * There is no built-in default password. An existing owner's password is
 * changed from the environment only when RESET_ADMIN_PASSWORD=true.
 */
export async function ensureOwnerAccount() {
  if (!ENV.adminEmail || !ENV.adminPassword) {
    console.warn(
      "[auth] ADMIN_EMAIL / ADMIN_PASSWORD are not set, so no owner account was created."
    );
    return null;
  }
  const problem = passwordProblem(ENV.adminPassword);
  if (problem) throw new Error(`ADMIN_PASSWORD is not accepted: ${problem}`);
  const existing = await db.getUserByEmail(ENV.adminEmail);
  const resetPassword = process.env.RESET_ADMIN_PASSWORD === "true";
  if (
    existing &&
    existing.role === "owner" &&
    existing.passwordHash &&
    !resetPassword
  )
    return existing;
  return db.upsertLocalUser({
    email: ENV.adminEmail,
    name: existing?.name || ENV.adminName,
    role: "owner",
    passwordHash:
      existing?.passwordHash && !resetPassword
        ? existing.passwordHash
        : await hashPassword(ENV.adminPassword),
  });
}

export async function ensureDemoAccount() {
  if (!ENV.demoLogin) return null;
  return (
    (await db.getUserByEmail(DEMO_EMAIL)) ??
    db.upsertLocalUser({
      email: DEMO_EMAIL,
      name: "Demo visitor",
      role: "viewer",
      passwordHash: null,
    })
  );
}

export async function catalogIsEmpty() {
  const database = await db.getDb();
  if (!database) return false;
  const [row] = await database
    .select({ count: sql<number>`count(*)` })
    .from(products);
  return Number(row?.count ?? 0) === 0;
}
