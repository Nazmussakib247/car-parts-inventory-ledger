/**
 * End-to-end API tests against a real MySQL database.
 * Run with: TEST_DATABASE_URL=mysql://root:root@127.0.0.1:3306/carparts_test pnpm test:db
 * The database is wiped at the start of the run.
 */
import { createConnection } from "mysql2/promise";
import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const OWNER_EMAIL = "owner@shop.example";
const OWNER_PASSWORD = "correct-horse-battery";

type Caller = Awaited<ReturnType<typeof setup>>["callerFor"];
let ctx: Awaited<ReturnType<typeof setup>>;

async function setup() {
  const parsed = new URL(url!);
  const dbName = parsed.pathname.slice(1);
  parsed.pathname = "/";
  const conn = await createConnection(parsed.toString());
  await conn.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
  await conn.query(`CREATE DATABASE \`${dbName}\``);
  await conn.end();
  process.env.DATABASE_URL = url;
  process.env.ADMIN_EMAIL = OWNER_EMAIL;
  process.env.ADMIN_PASSWORD = OWNER_PASSWORD;
  process.env.DEMO_LOGIN = "true";
  process.env.JWT_SECRET = "test-secret-test-secret-test-secret-1234";
  const bootstrap = await import("../_core/bootstrap");
  const { appRouter } = await import("../routers");
  const { readSessionUser } = await import("../_core/session");
  await bootstrap.runMigrations();
  const owner = (await bootstrap.ensureOwnerAccount())!;
  await bootstrap.ensureDemoAccount();

  const cookies: Record<string, string> = {};
  const makeCtx = (user: unknown) => ({
    user: user as never,
    req: {
      protocol: "https",
      headers: {},
      ip: `10.0.0.${Math.floor(Math.random() * 200)}`,
    } as never,
    res: {
      cookie: (name: string, value: string) => {
        cookies[name] = value;
      },
      clearCookie: () => undefined,
    } as never,
  });
  const callerFor = (user: unknown) => appRouter.createCaller(makeCtx(user));
  return { owner, appRouter, callerFor, cookies, readSessionUser, makeCtx };
}

async function seedProduct(
  caller: ReturnType<Caller>,
  sku: string,
  stock: number
) {
  await caller.products.create({
    sku,
    name: `Part ${sku}`,
    purchasePrice: 100,
    sellingPrice: 150,
    minStock: 1,
    unit: "Piece",
  } as never);
  const [product] = await caller.products.list({ search: sku });
  if (stock > 0)
    await caller.products.adjust({
      productId: product.id,
      quantity: stock,
      reason: "Opening stock",
    });
  return product.id;
}

describe.skipIf(!url)("API against MySQL", () => {
  beforeAll(async () => {
    ctx = await setup();
  }, 60_000);

  it("signs the owner in with the password from the environment", async () => {
    const anon = ctx.callerFor(null);
    const user = await anon.auth.login({
      email: OWNER_EMAIL.toUpperCase(),
      password: OWNER_PASSWORD,
    });
    expect(user).toMatchObject({ email: OWNER_EMAIL, role: "owner" });
    expect(user).not.toHaveProperty("passwordHash");
    const session = await ctx.readSessionUser({
      headers: { cookie: `app_session_id=${ctx.cookies.app_session_id}` },
    } as never);
    expect(session?.id).toBe(ctx.owner.id);
  });

  it("refuses a wrong password and a forged session", async () => {
    await expect(
      ctx
        .callerFor(null)
        .auth.login({ email: OWNER_EMAIL, password: "wrong-password-123" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const forged = await ctx.readSessionUser({
      headers: { cookie: "app_session_id=eyJhbGciOiJub25lIn0.eyJ1aWQiOjF9." },
    } as never);
    expect(forged).toBeNull();
  });

  it("lets the owner create staff with strong passwords only", async () => {
    const owner = ctx.callerFor(ctx.owner);
    await expect(
      owner.staff.create({
        name: "Rafi",
        email: "rafi@shop.example",
        role: "sales",
        password: "short",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const staff = await owner.staff.create({
      name: "Rafi",
      email: "rafi@shop.example",
      role: "sales",
      password: "counter-staff-2026",
    });
    expect(staff).toMatchObject({ role: "sales", active: true });
    const sales = ctx.callerFor({ ...staff!, passwordHash: null, openId: "x" });
    await expect(sales.staff.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await owner.staff.update({ id: staff!.id, active: false });
    await expect(
      ctx
        .callerFor(null)
        .auth.login({
          email: "rafi@shop.example",
          password: "counter-staff-2026",
        })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("gives the demo account read access and refuses every change", async () => {
    const demoUser = await ctx.callerFor(null).auth.demoLogin();
    expect(demoUser.role).toBe("viewer");
    const demo = ctx.callerFor({
      ...demoUser,
      passwordHash: null,
      openId: "local:demo",
    });
    await expect(demo.products.list()).resolves.toBeInstanceOf(Array);
    await expect(demo.dashboard.summary()).resolves.toBeTruthy();
    await expect(
      demo.catalog.createCategory({ name: "Should fail" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      demo.demo.seed({ includeTransactions: true })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("rejects duplicate payment-account names", async () => {
    const owner = ctx.callerFor(ctx.owner);
    await owner.accounts.create({ name: "Front desk cash", type: "cash" });
    await expect(
      owner.accounts.create({ name: "Front desk cash", type: "cash" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("never sells more than is in stock, even when two sales race", async () => {
    const owner = ctx.callerFor(ctx.owner);
    const productId = await seedProduct(owner, "RACE-1", 1);
    const sale = () =>
      owner.sales.create({
        customerId: null,
        items: [{ productId, quantity: 1, unitPrice: 150 }],
        discount: 0,
        paid: 150,
        paymentMethod: "Cash",
      });
    const results = await Promise.allSettled([sale(), sale(), sale()]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const [product] = await owner.products.list({ search: "RACE-1" });
    expect(product.stockQty).toBe(0);
  });

  it("counts repeated lines of one product together", async () => {
    const owner = ctx.callerFor(ctx.owner);
    const productId = await seedProduct(owner, "DUP-1", 3);
    await expect(
      owner.sales.create({
        customerId: null,
        items: [
          { productId, quantity: 2, unitPrice: 150 },
          { productId, quantity: 2, unitPrice: 150 },
        ],
        discount: 0,
        paid: 0,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const [product] = await owner.products.list({ search: "DUP-1" });
    expect(product.stockQty).toBe(3);
  });

  it("refuses a discount larger than the subtotal and gives unique invoice numbers", async () => {
    const owner = ctx.callerFor(ctx.owner);
    const productId = await seedProduct(owner, "INV-1", 10);
    await expect(
      owner.sales.create({
        customerId: null,
        items: [{ productId, quantity: 1, unitPrice: 150 }],
        discount: 500,
        paid: 0,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const made = await Promise.all(
      [1, 2, 3, 4].map(() =>
        owner.sales.create({
          customerId: null,
          items: [{ productId, quantity: 1, unitPrice: 150 }],
          discount: 0,
          paid: 0,
        })
      )
    );
    expect(new Set(made.map(m => m.invoiceNo)).size).toBe(4);
    expect(made[0].invoiceNo).toMatch(/^INV-\d{8}-[0-9A-F]{6}$/);
  });

  it("does not let one invoice be returned twice", async () => {
    const owner = ctx.callerFor(ctx.owner);
    const productId = await seedProduct(owner, "RET-1", 5);
    const sale = await owner.sales.create({
      customerId: null,
      customerName: "Walk-in Karim",
      customerPhone: "01811111111",
      items: [{ productId, quantity: 2, unitPrice: 150 }],
      discount: 0,
      paid: 0,
    });
    await owner.sales.returnItems({
      id: sale.id,
      items: [{ productId, quantity: 2 }],
      reason: "Wrong part",
    });
    await expect(
      owner.sales.returnItems({
        id: sale.id,
        items: [{ productId, quantity: 1 }],
        reason: "Again",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      owner.sales.cancel({ id: sale.id, reason: "After return" })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const [product] = await owner.products.list({ search: "RET-1" });
    expect(product.stockQty).toBe(5);
  });

  it("clears the customer's due when an invoice is cancelled", async () => {
    const owner = ctx.callerFor(ctx.owner);
    const productId = await seedProduct(owner, "CAN-1", 5);
    const sale = await owner.sales.create({
      customerId: null,
      customerName: "Due Customer",
      customerPhone: "01822222222",
      items: [{ productId, quantity: 1, unitPrice: 1000 }],
      discount: 0,
      paid: 0,
    });
    const customers = await owner.customers.list({ search: "Due Customer" });
    const history = async () =>
      (await owner.customers.history({ partyId: customers[0].id })) as {
        debit: string;
        credit: string;
      }[];
    const before = await history();
    const dueBefore = before.reduce(
      (s, r) => s + Number(r.debit) - Number(r.credit),
      0
    );
    expect(dueBefore).toBe(1000);
    await owner.sales.cancel({ id: sale.id, reason: "Customer changed mind" });
    const after = await history();
    expect(
      after.reduce((s, r) => s + Number(r.debit) - Number(r.credit), 0)
    ).toBe(0);
  });
});
