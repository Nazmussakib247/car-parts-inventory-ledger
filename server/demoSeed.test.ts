import { describe, expect, it } from "vitest";
import {
  DEMO_EXTRA_PRODUCTS,
  DEMO_EXTRA_SALES,
  demoSaleDate,
  demoSaleTotals,
  demoStockAfterSales,
} from "./demoSeed";

describe("demo sample data", () => {
  it("never sells more than was bought", () => {
    for (const [sku, qty] of demoStockAfterSales())
      expect(qty, sku).toBeGreaterThanOrEqual(0);
  });

  it("leaves healthy, low and out-of-stock parts for the inventory chart", () => {
    const stock = demoStockAfterSales();
    const states = DEMO_EXTRA_PRODUCTS.map(p => {
      const qty = stock.get(p.sku) ?? 0;
      return qty <= 0 ? "out" : qty <= p.minStock ? "low" : "healthy";
    });
    expect(states).toContain("healthy");
    expect(states).toContain("low");
    expect(states).toContain("out");
  });

  it("spreads sales over the previous six days, never in the future", () => {
    const now = new Date(2026, 11, 31, 9, 0, 0);
    const days = new Set(DEMO_EXTRA_SALES.map(s => s.daysAgo));
    expect([...days].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    for (const sale of DEMO_EXTRA_SALES)
      expect(demoSaleDate(sale, now).getTime()).toBeLessThan(now.getTime());
  });

  it("pays partial sales in part and full sales in full", () => {
    for (const sale of DEMO_EXTRA_SALES) {
      const { total, paid } = demoSaleTotals(sale);
      expect(total).toBeGreaterThan(0);
      if (sale.paidInFull) expect(paid).toBe(total);
      else {
        expect(paid).toBeLessThan(total);
        expect(sale.customer).not.toBeNull();
      }
    }
  });

  it("uses unique invoice numbers", () => {
    const numbers = DEMO_EXTRA_SALES.map(s => s.invoiceNo);
    expect(new Set(numbers).size).toBe(numbers.length);
  });
});
