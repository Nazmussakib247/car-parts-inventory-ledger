import {
  NOT_ADMIN_ERR_MSG,
  READ_ONLY_ERR_MSG,
  UNAUTHED_ERR_MSG,
} from "@shared/const";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    // Never send database or stack details to the browser.
    if (error.code === "INTERNAL_SERVER_ERROR") {
      return {
        ...shape,
        message: "Something went wrong on the server. Please try again.",
        data: { ...shape.data, stack: undefined },
      };
    }
    return { ...shape, data: { ...shape.data, stack: undefined } };
  },
});

export const router = t.router;

// The demo ("viewer") account can open every screen, but every change is
// refused here, in one place, whatever procedure it goes through.
const readOnlyGuard = t.middleware(({ ctx, type, path, next }) => {
  if (
    ctx.user?.role === "viewer" &&
    type === "mutation" &&
    !path.startsWith("auth.")
  ) {
    throw new TRPCError({ code: "FORBIDDEN", message: READ_ONLY_ERR_MSG });
  }
  return next();
});

export const publicProcedure = t.procedure.use(readOnlyGuard);

const requireUser = t.middleware(async ({ ctx, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }
  return next({ ctx: { ...ctx, user: ctx.user } });
});

export const protectedProcedure = publicProcedure.use(requireUser);

export const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!["owner", "admin"].includes(ctx.user.role)) {
    throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
  }
  return next();
});
