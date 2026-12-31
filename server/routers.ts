import { randomBytes } from "node:crypto";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  accounts,
  brands,
  categories,
  customers,
  dueReminders,
  expenses,
  getCustomerDueAging,
  getDashboardAnalytics,
  getDashboardSummary,
  getDailyClosing,
  getDb,
  listDailyClosings,
  saveDailyClosing,
  ledgerEntries,
  listAccounts,
  listCustomers,
  listProducts,
  listSuppliers,
  payments,
  products,
  purchaseItems,
  purchases,
  reminderSettings,
  saleItems,
  sales,
  shopSettings,
  stockTransactions,
  suppliers,
  writeAudit,
} from "./db";
import { authRouter, staffRouter } from "./authRouter";
import { allocatePayment, normalizePhone, runningBalances } from "./ledgerMath";
import { systemRouter } from "./_core/systemRouter";
import {
  accountTypeForPaymentMethod,
  findCustomerByPhone,
  isDemoSeeded,
  shouldCreateQuickCustomer,
  shouldProvisionPaymentAccount,
} from "./quickSale";
import { calculateTaxTotals } from "./taxMath";
import { normalizeBarcode } from "./barcode";
import {
  DEMO_EXTRA_CUSTOMERS,
  DEMO_EXTRA_PRODUCTS,
  DEMO_EXTRA_SALES,
  DEMO_SEED_ENTITY_GROUPS,
  demoSaleDate,
  demoSaleTotals,
} from "./demoSeed";
import { protectedProcedure, router } from "./_core/trpc";

const roleProcedure = (allowed: readonly string[]) =>
  protectedProcedure.use(async ({ ctx, type, next }) => {
    // The read-only demo account may read every screen; changes are refused
    // for it in the base procedure.
    if (ctx.user.role === "viewer" && type === "query") return next();
    if (!allowed.includes(ctx.user.role))
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "You do not have permission for this operation.",
      });
    return next();
  });
const ownerManager = roleProcedure(["owner", "admin", "manager"]);
const inventoryRole = roleProcedure([
  "owner",
  "admin",
  "manager",
  "storekeeper",
]);
const salesRole = roleProcedure(["owner", "admin", "manager", "sales"]);
const financeRole = roleProcedure(["owner", "admin", "manager", "accountant"]);
const dateInput = z
  .object({ from: z.string().optional(), to: z.string().optional() })
  .optional();
const money = z.coerce.number().min(0);

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Document numbers: date + random part. The old `Date.now()` suffix repeated
// every ~28 hours and two sales in the same millisecond collided.
const docNumber = (prefix: string) => {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `${prefix}-${day}-${randomBytes(3).toString("hex").toUpperCase()}`;
};

/** The read-only demo account never sees full phone numbers or addresses. */
function maskForViewer<
  T extends { phone?: string | null; address?: string | null },
>(role: string, rows: T[]) {
  if (role !== "viewer") return rows;
  return rows.map(row => ({
    ...row,
    phone: row.phone
      ? `${row.phone.slice(0, 3)}••••${row.phone.slice(-2)}`
      : row.phone,
    address: row.address ? "Hidden in demo" : row.address,
  }));
}

/** Units of a product already returned against one sale or purchase. */
async function returnedQuantity(
  tx: Tx,
  referenceType: "sale" | "purchase",
  referenceId: number,
  productId: number
) {
  const [row] = await tx
    .select({
      qty: sql<string>`coalesce(sum(abs(${stockTransactions.quantity})), 0)`,
    })
    .from(stockTransactions)
    .where(
      and(
        eq(stockTransactions.referenceType, referenceType),
        eq(stockTransactions.referenceId, referenceId),
        eq(stockTransactions.productId, productId),
        eq(
          stockTransactions.transactionType,
          referenceType === "sale" ? "sales-return" : "purchase-return"
        )
      )
    );
  return Number(row?.qty ?? 0);
}

/**
 * Takes stock in one conditional UPDATE, so two counters selling the last
 * unit at the same moment cannot both succeed and push stock below zero.
 */
async function takeStock(tx: Tx, productId: number, quantity: number) {
  const [result] = await tx
    .update(products)
    .set({ stockQty: sql`${products.stockQty} - ${quantity}` })
    .where(and(eq(products.id, productId), gte(products.stockQty, quantity)));
  if (!result.affectedRows)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Not enough stock for this change.",
    });
}

/** Merges repeated lines of the same product so the stock check sees the total. */
function mergeLines<T extends { productId: number; quantity: number }>(
  items: T[],
  priceKey: "unitPrice" | "unitCost"
) {
  const merged = new Map<number, T>();
  for (const item of items) {
    const existing = merged.get(item.productId);
    if (!existing) {
      merged.set(item.productId, { ...item });
      continue;
    }
    if (
      Number((existing as Record<string, unknown>)[priceKey]) !==
      Number((item as Record<string, unknown>)[priceKey])
    )
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "The same product appears twice with different prices.",
      });
    existing.quantity += item.quantity;
  }
  return [...merged.values()];
}

export const appRouter = router({
  system: systemRouter,
  auth: authRouter,
  staff: staffRouter,
  dashboard: router({
    summary: protectedProcedure.query(() => getDashboardSummary()),
    analytics: protectedProcedure
      .input(
        z.object({ days: z.union([z.literal(7), z.literal(30)]).default(7) })
      )
      .query(({ input }) => getDashboardAnalytics(input.days)),
  }),
  settings: router({
    get: protectedProcedure.query(async () => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      const [settings] = await db.select().from(shopSettings).limit(1);
      return (
        settings ?? {
          id: 0,
          shopName: "Motive Ledger Auto Operations",
          address: "",
          phone: "",
          logoUrl: "",
          vatNumber: "",
          copyrightFooter: "Thank you for shopping with us.",
          defaultTaxRate: "0.00",
          taxMode: "exclusive" as const,
          currency: "BDT",
          invoiceLanguage: "bn" as const,
        }
      );
    }),
    update: ownerManager
      .input(
        z.object({
          shopName: z.string().min(2),
          address: z.string().optional(),
          phone: z.string().optional(),
          logoUrl: z.string().url().optional().or(z.literal("")),
          vatNumber: z.string().optional(),
          copyrightFooter: z.string().min(2).max(180),
          defaultTaxRate: z.coerce.number().min(0).max(100),
          taxMode: z.enum(["exclusive", "inclusive"]),
          currency: z.string().min(1).max(10),
          invoiceLanguage: z.enum(["bn", "en"]),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const values = {
          shopName: input.shopName.trim(),
          address: input.address || null,
          phone: input.phone || null,
          logoUrl: input.logoUrl || null,
          vatNumber: input.vatNumber || null,
          copyrightFooter: input.copyrightFooter.trim(),
          defaultTaxRate: input.defaultTaxRate.toFixed(2),
          taxMode: input.taxMode,
          currency: input.currency,
          invoiceLanguage: input.invoiceLanguage,
          updatedBy: ctx.user.id,
        };
        const [existing] = await db.select().from(shopSettings).limit(1);
        if (existing)
          await db
            .update(shopSettings)
            .set(values)
            .where(eq(shopSettings.id, existing.id));
        else await db.insert(shopSettings).values(values);
        await writeAudit(
          ctx.user.id,
          "update",
          "shop_settings",
          existing?.id,
          input.shopName
        );
        return { success: true };
      }),
  }),
  reminders: router({
    list: protectedProcedure
      .input(z.object({ customerId: z.number().optional() }).optional())
      .query(async ({ input }) => {
        const db = await getDb();
        if (!db) return [];
        return db
          .select()
          .from(dueReminders)
          .where(
            input?.customerId
              ? eq(dueReminders.customerId, input.customerId)
              : undefined
          )
          .orderBy(desc(dueReminders.createdAt));
      }),
    settings: protectedProcedure.query(async () => {
      const db = await getDb();
      if (!db) return [];
      return db
        .select()
        .from(reminderSettings)
        .orderBy(reminderSettings.channel);
    }),
    updateSettings: ownerManager
      .input(
        z.object({
          channel: z.enum(["whatsapp", "sms"]),
          providerName: z.string().optional(),
          apiBaseUrl: z.string().url().optional().or(z.literal("")),
          senderId: z.string().optional(),
          messageTemplate: z.string().min(5),
          enabled: z.enum(["yes", "no"]),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const values = {
          ...input,
          apiBaseUrl: input.apiBaseUrl || null,
          updatedBy: ctx.user.id,
        };
        const [existing] = await db
          .select()
          .from(reminderSettings)
          .where(eq(reminderSettings.channel, input.channel))
          .limit(1);
        if (existing)
          await db
            .update(reminderSettings)
            .set(values)
            .where(eq(reminderSettings.id, existing.id));
        else await db.insert(reminderSettings).values(values);
        return { success: true };
      }),
    queueManual: salesRole
      .input(
        z.object({
          customerId: z.number(),
          amount: money,
          message: z.string().min(5),
          optIn: z.boolean(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        if (!input.optIn)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Customer opt-in is required before creating a reminder",
          });
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const [customer] = await db
          .select()
          .from(customers)
          .where(eq(customers.id, input.customerId))
          .limit(1);
        if (!customer)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Customer not found",
          });
        const [created] = await db.insert(dueReminders).values({
          customerId: customer.id,
          channel: "manual",
          phone: customer.phone,
          amount: input.amount.toFixed(2),
          message: input.message,
          status: "manual",
          optIn: input.optIn,
          createdBy: ctx.user.id,
        });
        return {
          id: Number(created.insertId),
          message: "Manual reminder queued. Copy it into WhatsApp or SMS.",
        };
      }),
    markSent: ownerManager
      .input(
        z.object({
          id: z.number(),
          status: z.enum(["sent", "failed"]),
          providerResponse: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db
          .update(dueReminders)
          .set({
            status: input.status,
            providerResponse: input.providerResponse,
            sentAt: input.status === "sent" ? new Date() : null,
          })
          .where(eq(dueReminders.id, input.id));
        return { success: true };
      }),
  }),
  catalog: router({
    listCategories: protectedProcedure.query(async () => {
      const db = await getDb();
      return db ? db.select().from(categories).orderBy(categories.name) : [];
    }),
    listBrands: protectedProcedure.query(async () => {
      const db = await getDb();
      return db ? db.select().from(brands).orderBy(brands.name) : [];
    }),
    lookupBarcode: protectedProcedure
      .input(z.object({ barcode: z.string().min(3) }))
      .query(async ({ input }) => {
        const db = await getDb();
        if (!db) return null;
        const barcode = normalizeBarcode(input.barcode);
        const [product] = await db
          .select()
          .from(products)
          .where(eq(products.barcode, barcode))
          .limit(1);
        return product ?? null;
      }),
    createCategory: inventoryRole
      .input(
        z.object({
          name: z.string().min(2),
          description: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const [created] = await db
          .insert(categories)
          .values(input)
          .$returningId();
        return created;
      }),
    createBrand: inventoryRole
      .input(z.object({ name: z.string().min(2) }))
      .mutation(async ({ input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const [created] = await db.insert(brands).values(input).$returningId();
        return created;
      }),
    updateCategory: inventoryRole
      .input(
        z.object({
          id: z.number(),
          name: z.string().min(2),
          description: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db
          .update(categories)
          .set({ name: input.name, description: input.description })
          .where(eq(categories.id, input.id));
        return { success: true };
      }),
    deleteCategory: ownerManager
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db.delete(categories).where(eq(categories.id, input.id));
        return { success: true };
      }),
    updateBrand: inventoryRole
      .input(z.object({ id: z.number(), name: z.string().min(2) }))
      .mutation(async ({ input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db
          .update(brands)
          .set({ name: input.name })
          .where(eq(brands.id, input.id));
        return { success: true };
      }),
    deleteBrand: ownerManager
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db.delete(brands).where(eq(brands.id, input.id));
        return { success: true };
      }),
  }),
  products: router({
    list: protectedProcedure
      .input(z.object({ search: z.string().optional() }).optional())
      .query(({ input }) => listProducts(input?.search)),
    create: inventoryRole
      .input(
        z.object({
          sku: z.string().min(1),
          barcode: z.string().optional(),
          name: z.string().min(2),
          partNumber: z.string().optional(),
          categoryId: z.number().optional(),
          brandId: z.number().optional(),
          vehicleCompatibility: z.string().optional(),
          purchasePrice: money,
          sellingPrice: money,
          wholesalePrice: money.optional(),
          minStock: z.number().int().min(0),
          rackLocation: z.string().optional(),
          unit: z.string().default("Piece"),
          warranty: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Database unavailable",
          });
        const [created] = await db
          .insert(products)
          .values({
            ...input,
            purchasePrice: input.purchasePrice.toFixed(2),
            sellingPrice: input.sellingPrice.toFixed(2),
            wholesalePrice: input.wholesalePrice?.toFixed(2),
          })
          .$returningId();
        await writeAudit(
          ctx.user.id,
          "create",
          "product",
          created.id,
          input.name
        );
        return { id: created.id };
      }),
    update: inventoryRole
      .input(
        z.object({
          id: z.number(),
          name: z.string().min(2),
          sellingPrice: money,
          purchasePrice: money,
          minStock: z.number().int().min(0),
          rackLocation: z.string().optional(),
          status: z.enum(["active", "inactive"]),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db
          .update(products)
          .set({
            id: input.id,
            name: input.name,
            sellingPrice: input.sellingPrice.toFixed(2),
            purchasePrice: input.purchasePrice.toFixed(2),
            minStock: input.minStock,
            rackLocation: input.rackLocation,
            status: input.status,
          })
          .where(eq(products.id, input.id));
        await writeAudit(
          ctx.user.id,
          "update",
          "product",
          input.id,
          input.name
        );
        return { success: true };
      }),
    adjust: inventoryRole
      .input(
        z.object({
          productId: z.number(),
          quantity: z
            .number()
            .int()
            .refine(value => value !== 0, "Quantity cannot be zero"),
          reason: z.string().min(3),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db.transaction(async tx => {
          if (input.quantity < 0)
            await takeStock(tx, input.productId, -input.quantity);
          else {
            const [result] = await tx
              .update(products)
              .set({ stockQty: sql`${products.stockQty} + ${input.quantity}` })
              .where(eq(products.id, input.productId));
            if (!result.affectedRows)
              throw new TRPCError({
                code: "NOT_FOUND",
                message: "Product not found",
              });
          }
          await tx.insert(stockTransactions).values({
            productId: input.productId,
            transactionType:
              input.quantity >= 0 ? "adjustment-in" : "adjustment-out",
            quantity: input.quantity,
            reason: input.reason,
            createdBy: ctx.user.id,
          });
        });
        await writeAudit(
          ctx.user.id,
          "adjust",
          "stock",
          input.productId,
          input.reason
        );
        return { success: true };
      }),
  }),
  customers: router({
    history: protectedProcedure
      .input(z.object({ partyId: z.number() }))
      .query(async ({ input }) => {
        const db = await getDb();
        if (!db) return [];
        return db
          .select()
          .from(ledgerEntries)
          .where(
            and(
              eq(ledgerEntries.partyType, "customer"),
              eq(ledgerEntries.partyId, input.partyId)
            )
          )
          .orderBy(ledgerEntries.createdAt);
      }),
    list: protectedProcedure
      .input(z.object({ search: z.string().optional() }).optional())
      .query(async ({ ctx, input }) =>
        maskForViewer(ctx.user.role, await listCustomers(input?.search))
      ),
    create: salesRole
      .input(
        z.object({
          name: z.string().min(2),
          phone: z.string().optional(),
          email: z.string().email().optional().or(z.literal("")),
          address: z.string().optional(),
          customerType: z.string().default("Retail"),
          openingBalance: money,
          creditLimit: money,
          vehicleInfo: z.string().optional(),
          notes: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const [created] = await db
          .insert(customers)
          .values({
            ...input,
            openingBalance: input.openingBalance.toFixed(2),
            creditLimit: input.creditLimit.toFixed(2),
          })
          .$returningId();
        if (input.openingBalance > 0)
          await db.insert(ledgerEntries).values({
            partyType: "customer",
            partyId: created.id,
            referenceType: "opening",
            debit: input.openingBalance.toFixed(2),
            credit: "0",
            description: "Opening balance",
            createdBy: ctx.user.id,
          });
        return { id: created.id };
      }),
  }),
  suppliers: router({
    history: protectedProcedure
      .input(z.object({ partyId: z.number() }))
      .query(async ({ input }) => {
        const db = await getDb();
        if (!db) return [];
        return db
          .select()
          .from(ledgerEntries)
          .where(
            and(
              eq(ledgerEntries.partyType, "supplier"),
              eq(ledgerEntries.partyId, input.partyId)
            )
          )
          .orderBy(ledgerEntries.createdAt);
      }),
    list: protectedProcedure
      .input(z.object({ search: z.string().optional() }).optional())
      .query(async ({ ctx, input }) =>
        maskForViewer(ctx.user.role, await listSuppliers(input?.search))
      ),
    create: ownerManager
      .input(
        z.object({
          name: z.string().min(2),
          contactPerson: z.string().optional(),
          phone: z.string().optional(),
          email: z.string().email().optional().or(z.literal("")),
          address: z.string().optional(),
          openingBalance: money,
          paymentTerms: z.string().optional(),
          notes: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const [created] = await db
          .insert(suppliers)
          .values({ ...input, openingBalance: input.openingBalance.toFixed(2) })
          .$returningId();
        if (input.openingBalance > 0)
          await db.insert(ledgerEntries).values({
            partyType: "supplier",
            partyId: created.id,
            referenceType: "opening",
            debit: "0",
            credit: input.openingBalance.toFixed(2),
            description: "Opening payable",
            createdBy: ctx.user.id,
          });
        return { id: created.id };
      }),
  }),
  accounts: router({
    list: protectedProcedure.query(() => listAccounts()),
    create: financeRole
      .input(
        z.object({
          name: z.string().min(2),
          type: z.enum(["cash", "bank", "mobile", "card"]),
        })
      )
      .mutation(async ({ input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const [existing] = await db
          .select()
          .from(accounts)
          .where(eq(accounts.name, input.name.trim()))
          .limit(1);
        if (existing)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "An account with this name already exists",
          });
        const [created] = await db
          .insert(accounts)
          .values({ ...input, name: input.name.trim() })
          .$returningId();
        return { id: created.id };
      }),
  }),
  demo: router({
    seed: ownerManager
      .input(z.object({ includeTransactions: z.boolean().default(true) }))
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Database unavailable",
          });
        return db.transaction(async tx => {
          const [existingBill] = await tx
            .select()
            .from(purchases)
            .where(eq(purchases.billNo, "DEMO-BILL-001"))
            .limit(1);
          if (isDemoSeeded(existingBill?.billNo))
            return { seeded: false, message: "Demo data already exists" };
          const ensureCategory = async (name: string) => {
            const [found] = await tx
              .select()
              .from(categories)
              .where(eq(categories.name, name))
              .limit(1);
            if (found) return found;
            const [created] = await tx
              .insert(categories)
              .values({ name, description: "Demo catalog category" })
              .$returningId();
            return { id: created.id, name };
          };
          const ensureBrand = async (name: string) => {
            const [found] = await tx
              .select()
              .from(brands)
              .where(eq(brands.name, name))
              .limit(1);
            if (found) return found;
            const [created] = await tx
              .insert(brands)
              .values({ name })
              .$returningId();
            return { id: created.id, name };
          };
          const ensureAccount = async (
            name: string,
            type: "cash" | "bank" | "mobile" | "card"
          ) => {
            const [found] = await tx
              .select()
              .from(accounts)
              .where(eq(accounts.name, name))
              .limit(1);
            if (found) return found;
            const [created] = await tx
              .insert(accounts)
              .values({ name, type, balance: "0.00" })
              .$returningId();
            return { id: created.id, name, type, balance: "0.00" };
          };
          const category = await ensureCategory("Engine & Filters");
          const accessoryCategory = await ensureCategory("Accessories");
          const brand = await ensureBrand("Motiv Select");
          const account = await ensureAccount("Demo Cash", "cash");
          await ensureAccount("Demo bKash", "mobile");
          const [supplier] = await tx
            .insert(suppliers)
            .values({
              name: "Demo Auto Supply",
              phone: "01700000001",
              address: "Dhaka",
              openingBalance: "0.00",
              paymentTerms: "Cash on delivery",
              notes: "Demo supplier record",
            })
            .$returningId();
          const [customer] = await tx
            .insert(customers)
            .values({
              name: "Demo Customer",
              phone: "01700000002",
              address: "Dhaka",
              customerType: "Retail",
              openingBalance: "0.00",
              creditLimit: "20000.00",
              vehicleInfo: "Toyota Corolla 2018",
              notes: "Demo customer record",
            })
            .$returningId();
          const [oilFilter] = await tx
            .insert(products)
            .values({
              sku: "DEMO-OIL-001",
              barcode: "890000000001",
              name: "Premium Oil Filter",
              partNumber: "OF-001",
              categoryId: category.id,
              brandId: brand.id,
              vehicleCompatibility: "Toyota, Honda, Nissan",
              purchasePrice: "350.00",
              sellingPrice: "550.00",
              wholesalePrice: "500.00",
              minStock: 5,
              stockQty: 0,
              rackLocation: "A-01",
              unit: "Piece",
              warranty: "7 days",
            })
            .$returningId();
          const [ledKit] = await tx
            .insert(products)
            .values({
              sku: "DEMO-LED-001",
              barcode: "890000000002",
              name: "LED Headlight Kit",
              partNumber: "LED-H4",
              categoryId: accessoryCategory.id,
              brandId: brand.id,
              vehicleCompatibility: "Universal H4",
              purchasePrice: "1200.00",
              sellingPrice: "1800.00",
              wholesalePrice: "1650.00",
              minStock: 3,
              stockQty: 0,
              rackLocation: "B-02",
              unit: "Set",
              warranty: "30 days",
            })
            .$returningId();
          if (input.includeTransactions) {
            const [bill] = await tx
              .insert(purchases)
              .values({
                billNo: "DEMO-BILL-001",
                supplierId: supplier.id,
                total: "3100.00",
                discount: "0.00",
                paid: "3100.00",
                paymentMethod: "Cash",
                status: "paid",
                notes: "Demo purchase transaction",
                createdBy: ctx.user.id,
              })
              .$returningId();
            await tx.insert(purchaseItems).values([
              {
                purchaseId: bill.id,
                productId: oilFilter.id,
                quantity: 10,
                unitCost: "350.00",
                lineTotal: "3500.00",
              },
              {
                purchaseId: bill.id,
                productId: ledKit.id,
                quantity: 2,
                unitCost: "1200.00",
                lineTotal: "2400.00",
              },
            ]);
            await tx
              .update(purchases)
              .set({ total: "5900.00" })
              .where(eq(purchases.id, bill.id));
            await tx
              .update(products)
              .set({ stockQty: 10 })
              .where(eq(products.id, oilFilter.id));
            await tx
              .update(products)
              .set({ stockQty: 2 })
              .where(eq(products.id, ledKit.id));
            await tx.insert(stockTransactions).values([
              {
                productId: oilFilter.id,
                transactionType: "purchase",
                quantity: 10,
                referenceType: "purchase",
                referenceId: bill.id,
                createdBy: ctx.user.id,
              },
              {
                productId: ledKit.id,
                transactionType: "purchase",
                quantity: 2,
                referenceType: "purchase",
                referenceId: bill.id,
                createdBy: ctx.user.id,
              },
            ]);
            const [sale] = await tx
              .insert(sales)
              .values({
                invoiceNo: "DEMO-INV-001",
                customerId: customer.id,
                subtotal: "2350.00",
                discount: "0.00",
                total: "2350.00",
                paid: "1500.00",
                paymentMethod: "Cash",
                status: "partial",
                notes: "Demo sale transaction",
                createdBy: ctx.user.id,
              })
              .$returningId();
            await tx.insert(saleItems).values([
              {
                saleId: sale.id,
                productId: oilFilter.id,
                quantity: 1,
                unitPrice: "550.00",
                unitCost: "350.00",
                lineTotal: "550.00",
              },
              {
                saleId: sale.id,
                productId: ledKit.id,
                quantity: 1,
                unitPrice: "1800.00",
                unitCost: "1200.00",
                lineTotal: "1800.00",
              },
            ]);
            await tx
              .update(products)
              .set({ stockQty: sql`${products.stockQty} - 1` })
              .where(eq(products.id, oilFilter.id));
            await tx
              .update(products)
              .set({ stockQty: sql`${products.stockQty} - 1` })
              .where(eq(products.id, ledKit.id));
            await tx.insert(stockTransactions).values([
              {
                productId: oilFilter.id,
                transactionType: "sale",
                quantity: -1,
                referenceType: "sale",
                referenceId: sale.id,
                createdBy: ctx.user.id,
              },
              {
                productId: ledKit.id,
                transactionType: "sale",
                quantity: -1,
                referenceType: "sale",
                referenceId: sale.id,
                createdBy: ctx.user.id,
              },
            ]);
            await tx.insert(ledgerEntries).values({
              partyType: "customer",
              partyId: customer.id,
              referenceType: "sale",
              referenceId: sale.id,
              debit: "850.00",
              credit: "0.00",
              description: "DEMO-INV-001 balance",
              createdBy: ctx.user.id,
            });
            await tx
              .update(accounts)
              .set({ balance: sql`${accounts.balance} + 1500` })
              .where(eq(accounts.id, account.id));
            await tx.insert(payments).values({
              partyType: "customer",
              partyId: customer.id,
              accountId: account.id,
              amount: "1500.00",
              method: "Cash",
              reference: "DEMO-INV-001",
              notes: "Demo collection",
              createdBy: ctx.user.id,
            });

            // A wider catalog and a week of sales, so the demo charts and
            // tables are not almost empty.
            const productIds = new Map<string, number>();
            for (const item of DEMO_EXTRA_PRODUCTS) {
              const cat = await ensureCategory(item.category);
              const [created] = await tx
                .insert(products)
                .values({
                  sku: item.sku,
                  barcode: item.barcode,
                  name: item.name,
                  partNumber: item.partNumber,
                  categoryId: cat.id,
                  brandId: brand.id,
                  vehicleCompatibility: item.compatibility,
                  purchasePrice: item.purchasePrice.toFixed(2),
                  sellingPrice: item.sellingPrice.toFixed(2),
                  wholesalePrice: (item.sellingPrice * 0.92).toFixed(2),
                  minStock: item.minStock,
                  stockQty: item.purchased,
                  rackLocation: item.rack,
                  unit: item.unit,
                  warranty: item.warranty,
                })
                .$returningId();
              productIds.set(item.sku, created.id);
            }
            const restocked = DEMO_EXTRA_PRODUCTS.filter(p => p.purchased > 0);
            const billTotal = restocked.reduce(
              (sum, p) => sum + p.purchased * p.purchasePrice,
              0
            );
            const billPaid = 40000;
            const billDate = new Date();
            billDate.setDate(billDate.getDate() - 7);
            const [bill2] = await tx
              .insert(purchases)
              .values({
                billNo: "DEMO-BILL-002",
                supplierId: supplier.id,
                total: billTotal.toFixed(2),
                discount: "0.00",
                paid: billPaid.toFixed(2),
                paymentMethod: "Cash",
                status: "partial",
                notes: "Demo restock",
                createdBy: ctx.user.id,
                createdAt: billDate,
              })
              .$returningId();
            await tx.insert(purchaseItems).values(
              restocked.map(p => ({
                purchaseId: bill2.id,
                productId: productIds.get(p.sku)!,
                quantity: p.purchased,
                unitCost: p.purchasePrice.toFixed(2),
                lineTotal: (p.purchased * p.purchasePrice).toFixed(2),
              }))
            );
            await tx.insert(stockTransactions).values(
              restocked.map(p => ({
                productId: productIds.get(p.sku)!,
                transactionType: "purchase" as const,
                quantity: p.purchased,
                referenceType: "purchase",
                referenceId: bill2.id,
                createdBy: ctx.user.id,
                createdAt: billDate,
              }))
            );
            await tx.insert(ledgerEntries).values({
              partyType: "supplier",
              partyId: supplier.id,
              referenceType: "purchase",
              referenceId: bill2.id,
              debit: "0",
              credit: (billTotal - billPaid).toFixed(2),
              description: "DEMO-BILL-002 balance",
              createdBy: ctx.user.id,
              createdAt: billDate,
            });
            await tx.insert(payments).values({
              partyType: "supplier",
              partyId: supplier.id,
              accountId: account.id,
              amount: billPaid.toFixed(2),
              method: "Cash",
              reference: "DEMO-BILL-002",
              notes: "Demo supplier payment",
              createdBy: ctx.user.id,
              createdAt: billDate,
            });
            let cashIn = -billPaid;
            const customerIds: number[] = [];
            for (const person of DEMO_EXTRA_CUSTOMERS) {
              const [created] = await tx
                .insert(customers)
                .values({
                  ...person,
                  address: "Khulna",
                  openingBalance: "0.00",
                  creditLimit: "50000.00",
                  notes: "Demo customer record",
                })
                .$returningId();
              customerIds.push(created.id);
            }
            for (const sample of DEMO_EXTRA_SALES) {
              const { total, paid } = demoSaleTotals(sample);
              const when = demoSaleDate(sample);
              const customerId =
                sample.customer === null ? null : customerIds[sample.customer];
              const [sale2] = await tx
                .insert(sales)
                .values({
                  invoiceNo: sample.invoiceNo,
                  customerId,
                  subtotal: total.toFixed(2),
                  discount: "0.00",
                  total: total.toFixed(2),
                  paid: paid.toFixed(2),
                  paymentMethod: "Cash",
                  status: paid >= total ? "paid" : "partial",
                  notes: "Demo sale transaction",
                  createdBy: ctx.user.id,
                  createdAt: when,
                })
                .$returningId();
              for (const line of sample.lines) {
                const item = DEMO_EXTRA_PRODUCTS.find(p => p.sku === line.sku)!;
                const productId = productIds.get(line.sku)!;
                await tx.insert(saleItems).values({
                  saleId: sale2.id,
                  productId,
                  quantity: line.quantity,
                  unitPrice: item.sellingPrice.toFixed(2),
                  unitCost: item.purchasePrice.toFixed(2),
                  lineTotal: (item.sellingPrice * line.quantity).toFixed(2),
                });
                await tx
                  .update(products)
                  .set({
                    stockQty: sql`${products.stockQty} - ${line.quantity}`,
                  })
                  .where(eq(products.id, productId));
                await tx.insert(stockTransactions).values({
                  productId,
                  transactionType: "sale",
                  quantity: -line.quantity,
                  referenceType: "sale",
                  referenceId: sale2.id,
                  createdBy: ctx.user.id,
                  createdAt: when,
                });
              }
              if (customerId !== null && paid < total)
                await tx.insert(ledgerEntries).values({
                  partyType: "customer",
                  partyId: customerId,
                  referenceType: "sale",
                  referenceId: sale2.id,
                  debit: (total - paid).toFixed(2),
                  credit: "0.00",
                  description: `${sample.invoiceNo} balance`,
                  createdBy: ctx.user.id,
                  createdAt: when,
                });
              await tx.insert(payments).values({
                partyType: "customer",
                partyId: customerId,
                accountId: account.id,
                amount: paid.toFixed(2),
                method: "Cash",
                reference: sample.invoiceNo,
                notes: "Demo collection",
                createdBy: ctx.user.id,
                createdAt: when,
              });
              cashIn += paid;
            }
            await tx
              .update(accounts)
              .set({ balance: sql`${accounts.balance} + ${cashIn}` })
              .where(eq(accounts.id, account.id));
          }
          await writeAudit(
            ctx.user.id,
            "seed",
            "demo",
            undefined,
            `Demo data loaded: ${DEMO_SEED_ENTITY_GROUPS.join(", ")}`
          );
          return {
            seeded: true,
            message:
              "Demo products, parties, accounts, transactions, stock, and ledger data loaded",
          };
        });
      }),
  }),
  sales: router({
    list: protectedProcedure.input(dateInput).query(async ({ input }) => {
      const db = await getDb();
      if (!db) return [];
      const conditions = [];
      if (input?.from)
        conditions.push(gte(sales.createdAt, new Date(input.from)));
      if (input?.to)
        conditions.push(lte(sales.createdAt, new Date(`${input.to}T23:59:59`)));
      return db
        .select()
        .from(sales)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(sales.createdAt));
    }),
    detail: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        const db = await getDb();
        if (!db) return null;
        const [sale] = await db
          .select()
          .from(sales)
          .where(eq(sales.id, input.id))
          .limit(1);
        if (!sale) return null;
        const customer = sale.customerId
          ? (
              await db
                .select()
                .from(customers)
                .where(eq(customers.id, sale.customerId))
                .limit(1)
            )[0]
          : null;
        const lines = await db
          .select({ item: saleItems, product: products })
          .from(saleItems)
          .innerJoin(products, eq(saleItems.productId, products.id))
          .where(eq(saleItems.saleId, sale.id));
        const [shop] = await db.select().from(shopSettings).limit(1);
        return {
          sale,
          customer,
          items: lines.map(line => ({
            name: line.product.name,
            quantity: line.item.quantity,
            unitPrice: Number(line.item.unitPrice),
            lineTotal: Number(line.item.lineTotal),
          })),
          shop: shop ?? null,
        };
      }),
    create: salesRole
      .input(
        z
          .object({
            customerId: z.number().nullable(),
            customerName: z.string().trim().min(2).optional(),
            customerPhone: z.string().trim().min(5).optional(),
            items: z
              .array(
                z.object({
                  productId: z.number(),
                  quantity: z.number().int().positive(),
                  unitPrice: money,
                })
              )
              .min(1),
            discount: money,
            taxRate: z.coerce.number().min(0).max(100).optional(),
            taxMode: z.enum(["exclusive", "inclusive"]).optional(),
            paid: money,
            paymentMethod: z.string().optional(),
            notes: z.string().optional(),
          })
          .superRefine((value, refinement) => {
            if (value.paid > 0 && !value.paymentMethod)
              refinement.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["paymentMethod"],
                message:
                  "Payment method is required when paid amount is greater than zero",
              });
          })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const result = await db.transaction(async tx => {
          let resolvedCustomerId = input.customerId;
          if (
            shouldCreateQuickCustomer(resolvedCustomerId, input.customerName)
          ) {
            const phone = normalizePhone(input.customerPhone);
            const candidates = phone ? await tx.select().from(customers) : [];
            const existingId = findCustomerByPhone(candidates, phone);
            const existing = existingId
              ? candidates.find(candidate => candidate.id === existingId)
              : undefined;
            if (existing) resolvedCustomerId = existing.id;
            else {
              const [createdCustomer] = await tx
                .insert(customers)
                .values({
                  name: input.customerName!.trim(),
                  phone: phone || null,
                  customerType: "Retail",
                  openingBalance: "0.00",
                  creditLimit: "0.00",
                  status: "active",
                })
                .$returningId();
              resolvedCustomerId = createdCustomer.id;
            }
          }
          const selected = [];
          for (const item of mergeLines(input.items, "unitPrice")) {
            const [product] = await tx
              .select()
              .from(products)
              .where(eq(products.id, item.productId))
              .limit(1)
              .for("update");
            if (!product || product.status !== "active")
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "Product is unavailable",
              });
            if (product.stockQty < item.quantity)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `${product.name} has only ${product.stockQty} in stock`,
              });
            selected.push({
              ...item,
              unitCost: Number(product.purchasePrice),
              lineTotal: item.quantity * item.unitPrice,
            });
          }
          const subtotal = selected.reduce(
            (sum, item) => sum + item.lineTotal,
            0
          );
          if (input.discount > subtotal)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Discount cannot be more than the subtotal",
            });
          const [shopSettingsRow] = await tx
            .select()
            .from(shopSettings)
            .limit(1);
          const taxRate =
            input.taxRate ?? Number(shopSettingsRow?.defaultTaxRate ?? 0);
          const taxMode =
            input.taxMode ?? shopSettingsRow?.taxMode ?? "exclusive";
          const { taxAmount, total } = calculateTaxTotals({
            subtotal,
            discount: input.discount,
            taxRate,
            taxMode,
          });
          const payment = allocatePayment(total, input.paid);
          if (payment.paid !== input.paid)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Paid amount cannot exceed invoice total",
            });
          const status =
            payment.paid >= total
              ? "paid"
              : payment.paid > 0
                ? "partial"
                : "completed";
          const invoiceNo = docNumber("INV");
          const [sale] = await tx
            .insert(sales)
            .values({
              invoiceNo,
              customerId: resolvedCustomerId,
              subtotal: subtotal.toFixed(2),
              discount: input.discount.toFixed(2),
              taxRate: taxRate.toFixed(2),
              taxAmount: taxAmount.toFixed(2),
              taxMode,
              total: total.toFixed(2),
              paid: input.paid.toFixed(2),
              paymentMethod: input.paymentMethod,
              status,
              notes: input.notes,
              createdBy: ctx.user.id,
            })
            .$returningId();
          for (const item of selected) {
            await tx.insert(saleItems).values({
              saleId: sale.id,
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: item.unitPrice.toFixed(2),
              unitCost: item.unitCost.toFixed(2),
              lineTotal: item.lineTotal.toFixed(2),
            });
            await takeStock(tx, item.productId, item.quantity);
            await tx.insert(stockTransactions).values({
              productId: item.productId,
              transactionType: "sale",
              quantity: -item.quantity,
              referenceType: "sale",
              referenceId: sale.id,
              createdBy: ctx.user.id,
            });
          }
          if (resolvedCustomerId && total > input.paid)
            await tx.insert(ledgerEntries).values({
              partyType: "customer",
              partyId: resolvedCustomerId,
              referenceType: "sale",
              referenceId: sale.id,
              debit: (total - input.paid).toFixed(2),
              credit: "0",
              description: invoiceNo,
              createdBy: ctx.user.id,
            });
          if (input.paid > 0 && input.paymentMethod) {
            const accountType = accountTypeForPaymentMethod(
              input.paymentMethod
            );
            const [account] = await tx
              .select()
              .from(accounts)
              .where(eq(accounts.type, accountType))
              .limit(1);
            let accountId = account?.id;
            if (
              shouldProvisionPaymentAccount(
                accountId,
                input.paid,
                input.paymentMethod
              )
            ) {
              const [createdAccount] = await tx
                .insert(accounts)
                .values({
                  name: `${input.paymentMethod} account`,
                  type: accountType,
                  balance: "0.00",
                })
                .$returningId();
              accountId = createdAccount.id;
            }
            await tx
              .update(accounts)
              .set({ balance: sql`${accounts.balance} + ${input.paid}` })
              .where(eq(accounts.id, accountId));
            await tx.insert(payments).values({
              partyType: "customer",
              partyId: resolvedCustomerId,
              accountId,
              amount: input.paid.toFixed(2),
              method: input.paymentMethod,
              reference: invoiceNo,
              createdBy: ctx.user.id,
            });
          }
          return { id: sale.id, invoiceNo, total };
        });
        await writeAudit(
          ctx.user.id,
          "create",
          "sale",
          result.id,
          result.invoiceNo
        );
        return result;
      }),
    returnItems: ownerManager
      .input(
        z.object({
          id: z.number(),
          items: z
            .array(
              z.object({
                productId: z.number(),
                quantity: z.number().int().positive(),
              })
            )
            .min(1),
          reason: z.string().min(3),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db.transaction(async tx => {
          const [sale] = await tx
            .select()
            .from(sales)
            .where(eq(sales.id, input.id))
            .limit(1);
          if (!sale || sale.status === "cancelled")
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Invoice is unavailable for return",
            });
          for (const requested of input.items) {
            const [line] = await tx
              .select()
              .from(saleItems)
              .where(
                and(
                  eq(saleItems.saleId, input.id),
                  eq(saleItems.productId, requested.productId)
                )
              )
              .limit(1);
            const alreadyReturned = line
              ? await returnedQuantity(
                  tx,
                  "sale",
                  input.id,
                  requested.productId
                )
              : 0;
            if (!line || requested.quantity + alreadyReturned > line.quantity)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: line
                  ? `Only ${line.quantity - alreadyReturned} of this item can still be returned`
                  : "Return quantity exceeds sold quantity",
              });
            await tx
              .update(products)
              .set({
                stockQty: sql`${products.stockQty} + ${requested.quantity}`,
              })
              .where(eq(products.id, requested.productId));
            await tx.insert(stockTransactions).values({
              productId: requested.productId,
              transactionType: "sales-return",
              quantity: requested.quantity,
              referenceType: "sale",
              referenceId: input.id,
              reason: input.reason,
              createdBy: ctx.user.id,
            });
            if (sale.customerId)
              await tx.insert(ledgerEntries).values({
                partyType: "customer",
                partyId: sale.customerId,
                referenceType: "sales-return",
                referenceId: input.id,
                debit: "0",
                credit: (requested.quantity * Number(line.unitPrice)).toFixed(
                  2
                ),
                description: input.reason,
                createdBy: ctx.user.id,
              });
          }
          await tx
            .update(sales)
            .set({ status: "returned", notes: input.reason })
            .where(eq(sales.id, input.id));
        });
        await writeAudit(ctx.user.id, "return", "sale", input.id, input.reason);
        return { success: true };
      }),
    cancel: ownerManager
      .input(z.object({ id: z.number(), reason: z.string().min(3) }))
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db.transaction(async tx => {
          const [sale] = await tx
            .select()
            .from(sales)
            .where(eq(sales.id, input.id))
            .limit(1);
          if (!sale || sale.status === "cancelled")
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Invoice is unavailable for cancellation",
            });
          if (sale.status === "returned")
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "This invoice already has a return. Return the remaining items instead of cancelling.",
            });
          const items = await tx
            .select()
            .from(saleItems)
            .where(eq(saleItems.saleId, input.id));
          // Before, cancelling left the customer owing the full due.
          if (sale.customerId && Number(sale.total) > 0)
            await tx.insert(ledgerEntries).values({
              partyType: "customer",
              partyId: sale.customerId,
              referenceType: "sale-cancel",
              referenceId: sale.id,
              debit: "0",
              credit: Number(sale.total).toFixed(2),
              description: `Cancelled ${sale.invoiceNo}: ${input.reason}`,
              createdBy: ctx.user.id,
            });
          for (const item of items) {
            await tx
              .update(products)
              .set({ stockQty: sql`${products.stockQty} + ${item.quantity}` })
              .where(eq(products.id, item.productId));
            await tx.insert(stockTransactions).values({
              productId: item.productId,
              transactionType: "sale-cancel",
              quantity: item.quantity,
              referenceType: "sale",
              referenceId: input.id,
              reason: input.reason,
              createdBy: ctx.user.id,
            });
          }
          await tx
            .update(sales)
            .set({ status: "cancelled", notes: input.reason })
            .where(eq(sales.id, input.id));
        });
        await writeAudit(ctx.user.id, "cancel", "sale", input.id, input.reason);
        return { success: true };
      }),
  }),
  purchases: router({
    list: protectedProcedure.input(dateInput).query(async ({ input }) => {
      const db = await getDb();
      if (!db) return [];
      const conditions = [];
      if (input?.from)
        conditions.push(gte(purchases.createdAt, new Date(input.from)));
      if (input?.to)
        conditions.push(
          lte(purchases.createdAt, new Date(`${input.to}T23:59:59`))
        );
      return db
        .select()
        .from(purchases)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(purchases.createdAt));
    }),
    create: ownerManager
      .input(
        z.object({
          supplierId: z.number(),
          items: z
            .array(
              z.object({
                productId: z.number(),
                quantity: z.number().int().positive(),
                unitCost: money,
              })
            )
            .min(1),
          discount: money,
          paid: money,
          paymentMethod: z.string().optional(),
          notes: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const result = await db.transaction(async tx => {
          const totalBefore = input.items.reduce(
            (sum, item) => sum + item.quantity * item.unitCost,
            0
          );
          const total = Math.max(0, totalBefore - input.discount);
          const payment = allocatePayment(total, input.paid);
          if (payment.paid !== input.paid)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Paid amount cannot exceed bill total",
            });
          const billNo = docNumber("PUR");
          const status =
            input.paid >= total
              ? "paid"
              : input.paid > 0
                ? "partial"
                : "received";
          const [purchase] = await tx
            .insert(purchases)
            .values({
              billNo,
              supplierId: input.supplierId,
              total: total.toFixed(2),
              discount: input.discount.toFixed(2),
              paid: input.paid.toFixed(2),
              paymentMethod: input.paymentMethod,
              status,
              notes: input.notes,
              createdBy: ctx.user.id,
            })
            .$returningId();
          for (const item of input.items) {
            const lineTotal = item.quantity * item.unitCost;
            await tx.insert(purchaseItems).values({
              purchaseId: purchase.id,
              productId: item.productId,
              quantity: item.quantity,
              unitCost: item.unitCost.toFixed(2),
              lineTotal: lineTotal.toFixed(2),
            });
            await tx
              .update(products)
              .set({
                stockQty: sql`${products.stockQty} + ${item.quantity}`,
                purchasePrice: item.unitCost.toFixed(2),
              })
              .where(eq(products.id, item.productId));
            await tx.insert(stockTransactions).values({
              productId: item.productId,
              transactionType: "purchase",
              quantity: item.quantity,
              referenceType: "purchase",
              referenceId: purchase.id,
              createdBy: ctx.user.id,
            });
          }
          if (total > input.paid)
            await tx.insert(ledgerEntries).values({
              partyType: "supplier",
              partyId: input.supplierId,
              referenceType: "purchase",
              referenceId: purchase.id,
              debit: "0",
              credit: (total - input.paid).toFixed(2),
              description: billNo,
              createdBy: ctx.user.id,
            });
          if (input.paid > 0 && input.paymentMethod) {
            const accountType = accountTypeForPaymentMethod(
              input.paymentMethod
            );
            const [account] = await tx
              .select()
              .from(accounts)
              .where(eq(accounts.type, accountType))
              .limit(1);
            if (account) {
              await tx
                .update(accounts)
                .set({ balance: sql`${accounts.balance} - ${input.paid}` })
                .where(eq(accounts.id, account.id));
              await tx.insert(payments).values({
                partyType: "supplier",
                partyId: input.supplierId,
                accountId: account.id,
                amount: input.paid.toFixed(2),
                method: input.paymentMethod,
                reference: billNo,
                createdBy: ctx.user.id,
              });
            }
          }
          return { id: purchase.id, billNo, total };
        });
        await writeAudit(
          ctx.user.id,
          "create",
          "purchase",
          result.id,
          result.billNo
        );
        return result;
      }),
    returnItems: ownerManager
      .input(
        z.object({
          id: z.number(),
          items: z
            .array(
              z.object({
                productId: z.number(),
                quantity: z.number().int().positive(),
              })
            )
            .min(1),
          reason: z.string().min(3),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db.transaction(async tx => {
          const [purchase] = await tx
            .select()
            .from(purchases)
            .where(eq(purchases.id, input.id))
            .limit(1);
          if (!purchase || purchase.status === "cancelled")
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Purchase is unavailable for return",
            });
          for (const requested of input.items) {
            const [line] = await tx
              .select()
              .from(purchaseItems)
              .where(
                and(
                  eq(purchaseItems.purchaseId, input.id),
                  eq(purchaseItems.productId, requested.productId)
                )
              )
              .limit(1);
            const alreadyReturned = line
              ? await returnedQuantity(
                  tx,
                  "purchase",
                  input.id,
                  requested.productId
                )
              : 0;
            if (!line || requested.quantity + alreadyReturned > line.quantity)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: line
                  ? `Only ${line.quantity - alreadyReturned} of this item can still be returned`
                  : "Return quantity exceeds received quantity",
              });
            await takeStock(tx, requested.productId, requested.quantity);
            await tx.insert(stockTransactions).values({
              productId: requested.productId,
              transactionType: "purchase-return",
              quantity: -requested.quantity,
              referenceType: "purchase",
              referenceId: input.id,
              reason: input.reason,
              createdBy: ctx.user.id,
            });
            await tx.insert(ledgerEntries).values({
              partyType: "supplier",
              partyId: purchase.supplierId,
              referenceType: "purchase-return",
              referenceId: input.id,
              debit: (requested.quantity * Number(line.unitCost)).toFixed(2),
              credit: "0",
              description: input.reason,
              createdBy: ctx.user.id,
            });
          }
          await tx
            .update(purchases)
            .set({ status: "returned", notes: `Return: ${input.reason}` })
            .where(eq(purchases.id, input.id));
        });
        await writeAudit(
          ctx.user.id,
          "return",
          "purchase",
          input.id,
          input.reason
        );
        return { success: true };
      }),
    cancel: ownerManager
      .input(z.object({ id: z.number(), reason: z.string().min(3) }))
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db.transaction(async tx => {
          const [purchase] = await tx
            .select()
            .from(purchases)
            .where(eq(purchases.id, input.id))
            .limit(1);
          if (!purchase || purchase.status === "cancelled")
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Purchase is unavailable for cancellation",
            });
          if (purchase.status === "returned")
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "This purchase already has a return. Return the remaining items instead of cancelling.",
            });
          const items = await tx
            .select()
            .from(purchaseItems)
            .where(eq(purchaseItems.purchaseId, input.id));
          if (Number(purchase.total) > 0)
            await tx.insert(ledgerEntries).values({
              partyType: "supplier",
              partyId: purchase.supplierId,
              referenceType: "purchase-cancel",
              referenceId: purchase.id,
              debit: Number(purchase.total).toFixed(2),
              credit: "0",
              description: `Cancelled ${purchase.billNo}: ${input.reason}`,
              createdBy: ctx.user.id,
            });
          for (const item of items) {
            // Refuses when the received stock has already been sold.
            await takeStock(tx, item.productId, item.quantity);
            await tx.insert(stockTransactions).values({
              productId: item.productId,
              transactionType: "purchase-cancel",
              quantity: -item.quantity,
              referenceType: "purchase",
              referenceId: input.id,
              reason: input.reason,
              createdBy: ctx.user.id,
            });
          }
          await tx
            .update(purchases)
            .set({ status: "cancelled", notes: input.reason })
            .where(eq(purchases.id, input.id));
        });
        await writeAudit(
          ctx.user.id,
          "cancel",
          "purchase",
          input.id,
          input.reason
        );
        return { success: true };
      }),
  }),
  finance: router({
    expenses: protectedProcedure
      .input(
        z
          .object({ from: z.string().optional(), to: z.string().optional() })
          .optional()
      )
      .query(async ({ input }) => {
        const db = await getDb();
        if (!db) return [];
        const conditions = [];
        if (input?.from)
          conditions.push(gte(expenses.createdAt, new Date(input.from)));
        if (input?.to)
          conditions.push(
            lte(expenses.createdAt, new Date(`${input.to}T23:59:59`))
          );
        return db
          .select()
          .from(expenses)
          .where(conditions.length ? and(...conditions) : undefined)
          .orderBy(desc(expenses.createdAt));
      }),
    addExpense: financeRole
      .input(
        z.object({
          category: z.string().min(2),
          description: z.string().optional(),
          amount: money,
          accountId: z.number(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const result = await db.transaction(async tx => {
          const [created] = await tx
            .insert(expenses)
            .values({
              ...input,
              amount: input.amount.toFixed(2),
              createdBy: ctx.user.id,
            })
            .$returningId();
          await tx
            .update(accounts)
            .set({ balance: sql`${accounts.balance} - ${input.amount}` })
            .where(eq(accounts.id, input.accountId));
          await tx.insert(payments).values({
            partyType: "expense",
            accountId: input.accountId,
            amount: input.amount.toFixed(2),
            method: "Expense",
            reference: `EXP-${created.id}`,
            notes: input.description,
            createdBy: ctx.user.id,
          });
          return created;
        });
        await writeAudit(
          ctx.user.id,
          "create",
          "expense",
          result.id,
          input.category
        );
        return result;
      }),
  }),
  reports: router({
    dailyClosing: protectedProcedure
      .input(
        z
          .object({
            date: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
          })
          .optional()
      )
      .query(({ input }) => getDailyClosing(input?.date)),
    customerDueAging: protectedProcedure.query(() => getCustomerDueAging()),
    dailyClosingHistory: financeRole.query(() => listDailyClosings()),
    saveDailyClosing: financeRole
      .input(
        z.object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          grossSales: money,
          refunds: money,
          netSales: money,
          collections: money,
          totalOut: money,
          expectedNet: z.number(),
          countedCash: money,
          variance: z.number(),
          notes: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const row = await saveDailyClosing(input, ctx.user.id);
        if (!row) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await writeAudit(
          ctx.user.id,
          "close",
          "daily-closing",
          row.id,
          input.date
        );
        return row;
      }),
    sales: protectedProcedure.input(dateInput).query(async ({ input }) => {
      const db = await getDb();
      if (!db) return { rows: [], total: "0", paid: "0" };
      const conditions = [];
      if (input?.from)
        conditions.push(gte(sales.createdAt, new Date(input.from)));
      if (input?.to)
        conditions.push(lte(sales.createdAt, new Date(`${input.to}T23:59:59`)));
      const rows = await db
        .select()
        .from(sales)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(sales.createdAt));
      const totals = rows.reduce(
        (acc, row) => ({
          total: acc.total + Number(row.total),
          paid: acc.paid + Number(row.paid),
        }),
        { total: 0, paid: 0 }
      );
      return {
        rows,
        total: totals.total.toFixed(2),
        paid: totals.paid.toFixed(2),
      };
    }),
    purchases: protectedProcedure.input(dateInput).query(async ({ input }) => {
      const db = await getDb();
      if (!db) return { rows: [], total: "0", paid: "0" };
      const conditions = [];
      if (input?.from)
        conditions.push(gte(purchases.createdAt, new Date(input.from)));
      if (input?.to)
        conditions.push(
          lte(purchases.createdAt, new Date(`${input.to}T23:59:59`))
        );
      const rows = await db
        .select()
        .from(purchases)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(purchases.createdAt));
      const totals = rows.reduce(
        (acc, row) => ({
          total: acc.total + Number(row.total),
          paid: acc.paid + Number(row.paid),
        }),
        { total: 0, paid: 0 }
      );
      return {
        rows,
        total: totals.total.toFixed(2),
        paid: totals.paid.toFixed(2),
      };
    }),
    expenses: protectedProcedure.input(dateInput).query(async ({ input }) => {
      const db = await getDb();
      if (!db) return { rows: [], total: "0" };
      const conditions = [];
      if (input?.from)
        conditions.push(gte(expenses.createdAt, new Date(input.from)));
      if (input?.to)
        conditions.push(
          lte(expenses.createdAt, new Date(`${input.to}T23:59:59`))
        );
      const rows = await db
        .select()
        .from(expenses)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(expenses.createdAt));
      return {
        rows,
        total: rows
          .reduce((sum, row) => sum + Number(row.amount), 0)
          .toFixed(2),
      };
    }),
    inventory: protectedProcedure.query(async () => {
      const db = await getDb();
      if (!db) return [];
      return db.select().from(products).orderBy(products.name);
    }),
    stockMovement: protectedProcedure
      .input(
        z.object({
          productId: z.number(),
          from: z.string().optional(),
          to: z.string().optional(),
        })
      )
      .query(async ({ input }) => {
        const db = await getDb();
        if (!db) return [];
        const conditions = [eq(stockTransactions.productId, input.productId)];
        if (input.from)
          conditions.push(
            gte(stockTransactions.createdAt, new Date(input.from))
          );
        if (input.to)
          conditions.push(
            lte(stockTransactions.createdAt, new Date(`${input.to}T23:59:59`))
          );
        return db
          .select()
          .from(stockTransactions)
          .where(and(...conditions))
          .orderBy(desc(stockTransactions.createdAt));
      }),
    ledger: protectedProcedure
      .input(
        z.object({
          partyType: z.enum(["customer", "supplier"]),
          partyId: z.number(),
          from: z.string().optional(),
          to: z.string().optional(),
        })
      )
      .query(async ({ input }) => {
        const db = await getDb();
        if (!db) return [];
        const conditions = [
          eq(ledgerEntries.partyType, input.partyType),
          eq(ledgerEntries.partyId, input.partyId),
        ];
        if (input.from)
          conditions.push(gte(ledgerEntries.createdAt, new Date(input.from)));
        if (input.to)
          conditions.push(
            lte(ledgerEntries.createdAt, new Date(`${input.to}T23:59:59`))
          );
        const rows = await db
          .select()
          .from(ledgerEntries)
          .where(and(...conditions))
          .orderBy(ledgerEntries.createdAt);
        const balances = runningBalances(
          rows.map(row => ({
            debit: Number(row.debit),
            credit: Number(row.credit),
          }))
        );
        return rows.map((row, index) => ({
          ...row,
          balance: balances[index] ?? 0,
        }));
      }),
    due: protectedProcedure.input(dateInput).query(async ({ input }) => {
      const db = await getDb();
      if (!db) return { customers: [], suppliers: [] };
      const customerConditions = [eq(ledgerEntries.partyType, "customer")];
      const supplierConditions = [eq(ledgerEntries.partyType, "supplier")];
      if (input?.from) {
        customerConditions.push(
          gte(ledgerEntries.createdAt, new Date(input.from))
        );
        supplierConditions.push(
          gte(ledgerEntries.createdAt, new Date(input.from))
        );
      }
      if (input?.to) {
        customerConditions.push(
          lte(ledgerEntries.createdAt, new Date(`${input.to}T23:59:59`))
        );
        supplierConditions.push(
          lte(ledgerEntries.createdAt, new Date(`${input.to}T23:59:59`))
        );
      }
      const customerRows = await db
        .select({
          partyId: ledgerEntries.partyId,
          due: sql<string>`COALESCE(SUM(${ledgerEntries.debit} - ${ledgerEntries.credit}), 0)`,
        })
        .from(ledgerEntries)
        .where(and(...customerConditions))
        .groupBy(ledgerEntries.partyId);
      const supplierRows = await db
        .select({
          partyId: ledgerEntries.partyId,
          due: sql<string>`COALESCE(SUM(${ledgerEntries.credit} - ${ledgerEntries.debit}), 0)`,
        })
        .from(ledgerEntries)
        .where(and(...supplierConditions))
        .groupBy(ledgerEntries.partyId);
      return { customers: customerRows, suppliers: supplierRows };
    }),
    cashBook: protectedProcedure.input(dateInput).query(async ({ input }) => {
      const db = await getDb();
      if (!db) return { rows: [], totalIn: "0", totalOut: "0" };
      const conditions = [];
      if (input?.from)
        conditions.push(gte(payments.createdAt, new Date(input.from)));
      if (input?.to)
        conditions.push(
          lte(payments.createdAt, new Date(`${input.to}T23:59:59`))
        );
      const rows = await db
        .select()
        .from(payments)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(payments.createdAt));
      const totalIn = rows
        .filter(row => row.partyType === "customer")
        .reduce((sum, row) => sum + Number(row.amount), 0);
      const totalOut = rows
        .filter(row => row.partyType !== "customer")
        .reduce((sum, row) => sum + Number(row.amount), 0);
      return {
        rows,
        totalIn: totalIn.toFixed(2),
        totalOut: totalOut.toFixed(2),
      };
    }),
    profit: protectedProcedure.input(dateInput).query(async ({ input }) => {
      const db = await getDb();
      if (!db) return { rows: [], revenue: "0", cost: "0", grossProfit: "0" };
      const conditions = [];
      if (input?.from)
        conditions.push(gte(sales.createdAt, new Date(input.from)));
      if (input?.to)
        conditions.push(lte(sales.createdAt, new Date(`${input.to}T23:59:59`)));
      const rows = await db
        .select({
          invoiceNo: sales.invoiceNo,
          createdAt: sales.createdAt,
          revenue: sql<string>`SUM(${saleItems.lineTotal})`,
          cost: sql<string>`SUM(${saleItems.unitCost} * ${saleItems.quantity})`,
          grossProfit: sql<string>`SUM((${saleItems.unitPrice} - ${saleItems.unitCost}) * ${saleItems.quantity})`,
        })
        .from(saleItems)
        .innerJoin(sales, eq(saleItems.saleId, sales.id))
        .where(conditions.length ? and(...conditions) : undefined)
        .groupBy(sales.id, sales.invoiceNo, sales.createdAt)
        .orderBy(desc(sales.createdAt));
      const totals = rows.reduce(
        (acc, row) => ({
          revenue: acc.revenue + Number(row.revenue),
          cost: acc.cost + Number(row.cost),
          grossProfit: acc.grossProfit + Number(row.grossProfit),
        }),
        { revenue: 0, cost: 0, grossProfit: 0 }
      );
      return {
        rows,
        revenue: totals.revenue.toFixed(2),
        cost: totals.cost.toFixed(2),
        grossProfit: totals.grossProfit.toFixed(2),
      };
    }),
  }),
});

export type AppRouter = typeof appRouter;
