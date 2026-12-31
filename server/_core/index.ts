import "dotenv/config";
import express from "express";
import helmet from "helmet";
import { createServer } from "node:http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { assertProductionConfig, ENV } from "./env";
import {
  catalogIsEmpty,
  ensureDemoAccount,
  ensureOwnerAccount,
  runMigrations,
} from "./bootstrap";
import { serveStatic, setupVite } from "./vite";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  if (ENV.trustProxy) app.set("trust proxy", 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ENV.isProduction
            ? ["'self'"]
            : ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: ENV.isProduction ? ["'self'"] : ["'self'", "ws:"],
          fontSrc: ["'self'", "data:"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: null,
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(express.json({ limit: "200kb" }));
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.use(
    "/api/trpc",
    createExpressMiddleware({ router: appRouter, createContext })
  );
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  return app;
}

async function seedDemoCatalog() {
  const owner = await ensureOwnerAccount();
  const demo = await ensureDemoAccount();
  if (!ENV.demoLogin || !owner || !demo || !(await catalogIsEmpty())) return;
  const caller = appRouter.createCaller({
    user: owner,
    req: {} as never,
    res: {} as never,
  });
  const result = await caller.demo.seed({ includeTransactions: true });
  console.log(`[demo] ${result.message}`);
}

async function startServer() {
  assertProductionConfig();
  if (ENV.databaseUrl) {
    await runMigrations();
    await seedDemoCatalog();
  } else {
    console.warn("[db] DATABASE_URL is not set. Screens will show no data.");
  }
  const app = createApp();
  const server = createServer(app);
  if (process.env.NODE_ENV === "development") await setupVite(app, server);
  else serveStatic(app);
  const port = Number(process.env.PORT || 3000);
  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

if (process.env.VITEST !== "true") {
  startServer().catch(error => {
    console.error(error);
    process.exit(1);
  });
}
