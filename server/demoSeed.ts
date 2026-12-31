export const DEMO_SEED_ENTITY_GROUPS = [
  "products",
  "supplier",
  "customer",
  "accounts",
  "stock",
  "ledger",
  "purchase",
  "sale",
  "payment",
] as const;

export function demoSeedHasRequiredGroups(groups: readonly string[]) {
  return DEMO_SEED_ENTITY_GROUPS.every(group => groups.includes(group));
}

/**
 * Extra sample data for the demo, so the overview charts and tables have
 * something to show: more parts, a few regular customers and a week of sales.
 * Stock levels are chosen so the inventory chart has healthy, low and
 * out-of-stock parts.
 */
export type DemoExtraProduct = {
  sku: string;
  barcode: string;
  name: string;
  partNumber: string;
  category: string;
  compatibility: string;
  purchasePrice: number;
  sellingPrice: number;
  minStock: number;
  purchased: number;
  rack: string;
  unit: string;
  warranty: string;
};

export const DEMO_EXTRA_PRODUCTS: DemoExtraProduct[] = [
  {
    sku: "DEMO-BRK-001",
    barcode: "890000000003",
    name: "Front Brake Pad Set",
    partNumber: "BP-F220",
    category: "Brakes & Suspension",
    compatibility: "Toyota Axio, Allion",
    purchasePrice: 900,
    sellingPrice: 1400,
    minStock: 4,
    purchased: 24,
    rack: "C-01",
    unit: "Set",
    warranty: "15 days",
  },
  {
    sku: "DEMO-SPK-001",
    barcode: "890000000004",
    name: "Iridium Spark Plug",
    partNumber: "SP-IR16",
    category: "Engine & Filters",
    compatibility: "Toyota, Honda",
    purchasePrice: 280,
    sellingPrice: 450,
    minStock: 10,
    purchased: 60,
    rack: "A-03",
    unit: "Piece",
    warranty: "No warranty",
  },
  {
    sku: "DEMO-BAT-001",
    barcode: "890000000005",
    name: "12V 65Ah Car Battery",
    partNumber: "BT-65AH",
    category: "Electrical",
    compatibility: "Most sedans",
    purchasePrice: 6500,
    sellingPrice: 8200,
    minStock: 2,
    purchased: 5,
    rack: "D-01",
    unit: "Piece",
    warranty: "12 months",
  },
  {
    sku: "DEMO-WIP-001",
    barcode: "890000000006",
    name: "Wiper Blade Pair",
    partNumber: "WB-2218",
    category: "Accessories",
    compatibility: "Universal hook",
    purchasePrice: 350,
    sellingPrice: 600,
    minStock: 6,
    purchased: 10,
    rack: "B-04",
    unit: "Pair",
    warranty: "No warranty",
  },
  {
    sku: "DEMO-AIR-001",
    barcode: "890000000007",
    name: "Engine Air Filter",
    partNumber: "AF-1780",
    category: "Engine & Filters",
    compatibility: "Toyota Corolla, Premio",
    purchasePrice: 400,
    sellingPrice: 650,
    minStock: 5,
    purchased: 20,
    rack: "A-02",
    unit: "Piece",
    warranty: "No warranty",
  },
  {
    sku: "DEMO-CLT-001",
    barcode: "890000000008",
    name: "Radiator Coolant 1L",
    partNumber: "CL-G12",
    category: "Engine & Filters",
    compatibility: "All cars",
    purchasePrice: 300,
    sellingPrice: 480,
    minStock: 8,
    purchased: 0,
    rack: "A-05",
    unit: "Bottle",
    warranty: "No warranty",
  },
  {
    sku: "DEMO-TMB-001",
    barcode: "890000000009",
    name: "Timing Belt Kit",
    partNumber: "TB-K101",
    category: "Engine & Filters",
    compatibility: "Honda Civic 2016+",
    purchasePrice: 1100,
    sellingPrice: 1700,
    minStock: 2,
    purchased: 0,
    rack: "C-03",
    unit: "Kit",
    warranty: "3 months",
  },
  {
    sku: "DEMO-HRN-001",
    barcode: "890000000010",
    name: "Dual Tone Horn",
    partNumber: "HN-12V",
    category: "Electrical",
    compatibility: "Universal 12V",
    purchasePrice: 450,
    sellingPrice: 750,
    minStock: 4,
    purchased: 12,
    rack: "D-03",
    unit: "Pair",
    warranty: "6 months",
  },
];

export const DEMO_EXTRA_CUSTOMERS = [
  {
    name: "Rahim Motors",
    phone: "01700000011",
    customerType: "Wholesale",
    vehicleInfo: "Garage, mixed fleet",
  },
  {
    name: "Karim Uddin",
    phone: "01700000012",
    customerType: "Retail",
    vehicleInfo: "Honda Civic 2017",
  },
  {
    name: "Nadia Rahman",
    phone: "01700000013",
    customerType: "Retail",
    vehicleInfo: "Toyota Axio 2015",
  },
];

export type DemoExtraSale = {
  invoiceNo: string;
  daysAgo: number;
  hour: number;
  /** Index into DEMO_EXTRA_CUSTOMERS, or null for a walk-in sale. */
  customer: number | null;
  lines: { sku: string; quantity: number }[];
  paidInFull: boolean;
};

export const DEMO_EXTRA_SALES: DemoExtraSale[] = [
  {
    invoiceNo: "DEMO-INV-002",
    daysAgo: 6,
    hour: 11,
    customer: 0,
    lines: [
      { sku: "DEMO-BRK-001", quantity: 2 },
      { sku: "DEMO-SPK-001", quantity: 4 },
    ],
    paidInFull: true,
  },
  {
    invoiceNo: "DEMO-INV-003",
    daysAgo: 6,
    hour: 16,
    customer: null,
    lines: [{ sku: "DEMO-AIR-001", quantity: 1 }],
    paidInFull: true,
  },
  {
    invoiceNo: "DEMO-INV-004",
    daysAgo: 5,
    hour: 12,
    customer: 1,
    lines: [{ sku: "DEMO-BAT-001", quantity: 1 }],
    paidInFull: false,
  },
  {
    invoiceNo: "DEMO-INV-005",
    daysAgo: 5,
    hour: 17,
    customer: null,
    lines: [{ sku: "DEMO-WIP-001", quantity: 1 }],
    paidInFull: true,
  },
  {
    invoiceNo: "DEMO-INV-006",
    daysAgo: 4,
    hour: 13,
    customer: 2,
    lines: [
      { sku: "DEMO-SPK-001", quantity: 8 },
      { sku: "DEMO-AIR-001", quantity: 2 },
    ],
    paidInFull: true,
  },
  {
    invoiceNo: "DEMO-INV-007",
    daysAgo: 3,
    hour: 10,
    customer: 0,
    lines: [
      { sku: "DEMO-BRK-001", quantity: 4 },
      { sku: "DEMO-HRN-001", quantity: 2 },
    ],
    paidInFull: false,
  },
  {
    invoiceNo: "DEMO-INV-008",
    daysAgo: 3,
    hour: 18,
    customer: null,
    lines: [{ sku: "DEMO-WIP-001", quantity: 2 }],
    paidInFull: true,
  },
  {
    invoiceNo: "DEMO-INV-009",
    daysAgo: 2,
    hour: 12,
    customer: 1,
    lines: [{ sku: "DEMO-BAT-001", quantity: 2 }],
    paidInFull: true,
  },
  {
    invoiceNo: "DEMO-INV-010",
    daysAgo: 2,
    hour: 15,
    customer: null,
    lines: [{ sku: "DEMO-SPK-001", quantity: 4 }],
    paidInFull: true,
  },
  {
    invoiceNo: "DEMO-INV-011",
    daysAgo: 1,
    hour: 11,
    customer: 2,
    lines: [
      { sku: "DEMO-AIR-001", quantity: 3 },
      { sku: "DEMO-WIP-001", quantity: 3 },
    ],
    paidInFull: false,
  },
  {
    invoiceNo: "DEMO-INV-012",
    daysAgo: 1,
    hour: 17,
    customer: 0,
    lines: [
      { sku: "DEMO-HRN-001", quantity: 1 },
      { sku: "DEMO-BRK-001", quantity: 2 },
    ],
    paidInFull: true,
  },
];

/** Total of a sample sale and how much of it was paid (60% when partly paid). */
export function demoSaleTotals(sale: DemoExtraSale) {
  const total = sale.lines.reduce((sum, line) => {
    const product = DEMO_EXTRA_PRODUCTS.find(p => p.sku === line.sku);
    if (!product) throw new Error(`Unknown demo product ${line.sku}`);
    return sum + product.sellingPrice * line.quantity;
  }, 0);
  const paid = sale.paidInFull ? total : Math.round((total * 0.6) / 10) * 10;
  return { total, paid };
}

/** Stock left for each sample product once every sample sale is posted. */
export function demoStockAfterSales() {
  const stock = new Map(DEMO_EXTRA_PRODUCTS.map(p => [p.sku, p.purchased]));
  for (const sale of DEMO_EXTRA_SALES)
    for (const line of sale.lines)
      stock.set(line.sku, (stock.get(line.sku) ?? 0) - line.quantity);
  return stock;
}

/** Sale time for a sample sale, `daysAgo` days before `now` at `hour`. */
export function demoSaleDate(sale: DemoExtraSale, now = new Date()) {
  const date = new Date(now);
  date.setDate(date.getDate() - sale.daysAgo);
  date.setHours(sale.hour, 0, 0, 0);
  return date;
}
