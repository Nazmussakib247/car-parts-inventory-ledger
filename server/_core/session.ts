import { COOKIE_NAME, SESSION_TTL_MS } from "@shared/const";
import { parse as parseCookieHeader } from "cookie";
import type { Request } from "express";
import { SignJWT, jwtVerify } from "jose";
import type { User } from "../../drizzle/schema";
import * as db from "../db";
import { ENV } from "./env";

// In development a random secret is used when JWT_SECRET is missing, so
// sessions simply end when the dev server restarts.
const devSecret = crypto.randomUUID() + crypto.randomUUID();
const secretKey = () => new TextEncoder().encode(ENV.cookieSecret || devSecret);

export async function createSessionToken(user: Pick<User, "id" | "role">) {
  return new SignJWT({ uid: user.id, role: user.role })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime(Math.floor((Date.now() + SESSION_TTL_MS) / 1000))
    .sign(secretKey());
}

export async function readSessionUser(req: Request): Promise<User | null> {
  const token = parseCookieHeader(req.headers.cookie ?? "")[COOKIE_NAME];
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      algorithms: ["HS256"],
    });
    if (typeof payload.uid !== "number") return null;
    const user = await db.getUserById(payload.uid);
    if (!user || !user.active) return null;
    return user;
  } catch {
    return null;
  }
}
