import {
  COOKIE_NAME,
  DEMO_EMAIL,
  SESSION_TTL_MS,
  STAFF_ROLES,
} from "@shared/const";
import { TRPCError } from "@trpc/server";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { users } from "../drizzle/schema";
import { getSessionCookieOptions } from "./_core/cookies";
import { ENV } from "./_core/env";
import {
  hashPassword,
  passwordProblem,
  verifyPassword,
} from "./_core/password";
import { hitRateLimit } from "./_core/rateLimit";
import { createSessionToken } from "./_core/session";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import type { TrpcContext } from "./_core/context";
import {
  getDb,
  getUserByEmail,
  normalizeEmail,
  touchLastSignedIn,
  upsertLocalUser,
  writeAudit,
} from "./db";

const ownerOnly = protectedProcedure.use(({ ctx, next }) => {
  if (!["owner", "admin"].includes(ctx.user.role))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only the shop owner can manage staff accounts.",
    });
  return next();
});

function publicUser(user: NonNullable<TrpcContext["user"]>) {
  const { passwordHash: _hash, openId: _openId, ...rest } = user;
  return rest;
}

async function startSession(
  ctx: TrpcContext,
  user: NonNullable<TrpcContext["user"]>
) {
  const token = await createSessionToken(user);
  ctx.res.cookie(COOKIE_NAME, token, {
    ...getSessionCookieOptions(ctx.req),
    maxAge: SESSION_TTL_MS,
  });
  await touchLastSignedIn(user.id);
}

function clientKey(ctx: TrpcContext) {
  return ctx.req.ip || ctx.req.socket?.remoteAddress || "unknown";
}

const strongPassword = z
  .string()
  .max(200)
  .superRefine((value, refinement) => {
    const problem = passwordProblem(value);
    if (problem) refinement.addIssue({ code: "custom", message: problem });
  });

export const authRouter = router({
  me: publicProcedure.query(({ ctx }) =>
    ctx.user ? publicUser(ctx.user) : null
  ),
  options: publicProcedure.query(() => ({ demoLogin: ENV.demoLogin })),
  login: publicProcedure
    .input(
      z.object({
        email: z.string().trim().email().max(320),
        password: z.string().min(1).max(200),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (hitRateLimit(`login:${clientKey(ctx)}`, 10, 15 * 60 * 1000))
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many sign-in attempts. Wait 15 minutes and try again.",
        });
      const user = await getUserByEmail(input.email);
      const valid = await verifyPassword(input.password, user?.passwordHash);
      if (!user || !valid || !user.active || user.role === "viewer")
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Email or password is incorrect.",
        });
      await startSession(ctx, user);
      return publicUser(user);
    }),
  demoLogin: publicProcedure.mutation(async ({ ctx }) => {
    if (!ENV.demoLogin)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Demo login is turned off on this server.",
      });
    if (hitRateLimit(`demo:${clientKey(ctx)}`, 30, 15 * 60 * 1000))
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: "Too many sign-in attempts. Wait 15 minutes and try again.",
      });
    const user =
      (await getUserByEmail(DEMO_EMAIL)) ??
      (await upsertLocalUser({
        email: DEMO_EMAIL,
        name: "Demo visitor",
        role: "viewer",
        passwordHash: null,
      }));
    if (!user) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
    await startSession(ctx, user);
    return publicUser(user);
  }),
  logout: publicProcedure.mutation(({ ctx }) => {
    const cookieOptions = getSessionCookieOptions(ctx.req);
    ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
    return { success: true } as const;
  }),
  changePassword: protectedProcedure
    .input(
      z.object({
        currentPassword: z.string().min(1).max(200),
        newPassword: strongPassword,
      })
    )
    .mutation(async ({ ctx, input }) => {
      const valid = await verifyPassword(
        input.currentPassword,
        ctx.user.passwordHash
      );
      if (!valid)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Current password is incorrect.",
        });
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      await db
        .update(users)
        .set({ passwordHash: await hashPassword(input.newPassword) })
        .where(eq(users.id, ctx.user.id));
      await writeAudit(ctx.user.id, "password", "user", ctx.user.id);
      return { success: true };
    }),
});

export const staffRouter = router({
  list: ownerOnly.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const rows = await db
      .select()
      .from(users)
      .where(ne(users.role, "viewer"))
      .orderBy(users.createdAt);
    return rows.map(row => publicUser(row));
  }),
  create: ownerOnly
    .input(
      z.object({
        name: z.string().trim().min(2).max(120),
        email: z.string().trim().email().max(320),
        role: z.enum(STAFF_ROLES),
        password: strongPassword,
      })
    )
    .mutation(async ({ ctx, input }) => {
      const email = normalizeEmail(input.email);
      if (email === DEMO_EMAIL || (await getUserByEmail(email)))
        throw new TRPCError({
          code: "CONFLICT",
          message: "An account with this email already exists.",
        });
      const user = await upsertLocalUser({
        email,
        name: input.name,
        role: input.role,
        passwordHash: await hashPassword(input.password),
      });
      await writeAudit(ctx.user.id, "create", "user", user?.id, email);
      return user ? publicUser(user) : null;
    }),
  update: ownerOnly
    .input(
      z.object({
        id: z.number().int().positive(),
        role: z.enum(STAFF_ROLES).optional(),
        active: z.boolean().optional(),
        password: strongPassword.optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (input.id === ctx.user.id && (input.role || input.active === false))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "You cannot change your own role or turn off your own account.",
        });
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      const set: Partial<typeof users.$inferInsert> = {};
      if (input.role) set.role = input.role;
      if (input.active !== undefined) set.active = input.active;
      if (input.password) set.passwordHash = await hashPassword(input.password);
      if (!Object.keys(set).length) return { success: true };
      const result = await db
        .update(users)
        .set(set)
        .where(and(eq(users.id, input.id), ne(users.role, "viewer")));
      if (!result[0].affectedRows)
        throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
      await writeAudit(
        ctx.user.id,
        "update",
        "user",
        input.id,
        JSON.stringify({
          role: input.role,
          active: input.active,
          password: Boolean(input.password),
        })
      );
      return { success: true };
    }),
});
