import { trpc } from "@/lib/trpc";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Check,
  CircleDollarSign,
  Database,
  Download,
  FileDown,
  Filter,
  Package,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  Truck,
  WalletCards,
  X,
  RotateCcw,
  ReceiptText,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { navigate as navigateTo } from "wouter/use-browser-location";
import { toast } from "sonner";
import DashboardLayout from "@/components/DashboardLayout";
import { TeamPanel } from "@/components/TeamPanel";
import { createReportWorkbook } from "@shared/exportWorkbook";
import {
  BanglaInvoicePrint,
  ThermalReceipt,
  type PrintSale,
} from "@/components/PrintTemplates";
import { barcodeLookupMessage } from "@shared/barcode";
import { inventoryStatusLabel } from "@shared/inventoryStatus";

const money = (value: unknown) =>
  `৳${Number(value || 0).toLocaleString("en-BD", { maximumFractionDigits: 0 })}`;
const dateLabel = (value: unknown) =>
  value
    ? new Date(value as string).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "—";
const today = new Date().toISOString().slice(0, 10);

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** Counts from the previous value up to `target`, easing out. */
function useCountUp(target: number, duration = 900) {
  const [value, setValue] = useState(prefersReducedMotion() ? target : 0);
  useEffect(() => {
    if (prefersReducedMotion()) {
      setValue(target);
      return;
    }
    let frame = 0;
    let start: number | null = null;
    let from = 0;
    setValue(current => {
      from = current;
      return current;
    });
    const step = (time: number) => {
      if (start === null) start = time;
      const progress = Math.min((time - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(from + (target - from) * eased);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return value;
}

function CountUpMoney({ value }: { value: unknown }) {
  const shown = useCountUp(Number(value || 0));
  return <>{money(Math.round(shown))}</>;
}

function Skeleton({
  className = "",
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div aria-hidden="true" className={`skeleton ${className}`} style={style} />
  );
}

function SkeletonRows({
  columns,
  rows = 4,
}: {
  columns: number;
  rows?: number;
}) {
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <tr key={row} aria-hidden="true">
          {Array.from({ length: columns }, (_, col) => (
            <td key={col} className="px-6 py-4">
              <Skeleton className={col === 0 ? "h-4 w-40" : "h-4 w-20"} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/** Change from yesterday to today, as a percentage, or null without a base. */
function dayOverDay(series: { value: number }[]) {
  if (series.length < 2) return null;
  const today = series[series.length - 1].value;
  const yesterday = series[series.length - 2].value;
  if (!yesterday) return null;
  return Math.round(((today - yesterday) / yesterday) * 100);
}

function TrendBadge({ change }: { change: number | null }) {
  if (change === null) return null;
  const up = change >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${up ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"}`}
      title="Compared with yesterday"
    >
      {up ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
      {Math.abs(change)}%
    </span>
  );
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2 || !values.some(Boolean)) return null;
  const max = Math.max(...values) || 1;
  const points = values
    .map((v, i) => `${(i / (values.length - 1)) * 100},${30 - (v / max) * 26}`)
    .join(" ");
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      className="spark h-8 w-20"
    >
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

type TipPayload = {
  name?: string | number;
  value?: unknown;
  color?: string;
  payload?: { fill?: string; color?: string };
};

function ChartTooltip({
  active,
  payload,
  label,
  labelFormatter,
  valueFormatter = v => money(v),
}: {
  active?: boolean;
  payload?: TipPayload[];
  label?: unknown;
  labelFormatter?: (label: unknown) => string;
  valueFormatter?: (value: unknown) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tip rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-xl">
      {label !== undefined && labelFormatter && (
        <p className="mb-1.5 font-semibold text-[#10243f]">
          {labelFormatter(label)}
        </p>
      )}
      {payload.map(item => (
        <p
          key={String(item.name)}
          className="flex items-center justify-between gap-4 text-slate-500"
        >
          <span className="flex items-center gap-1.5">
            <span
              className="h-2 w-2 rounded-full"
              style={{
                background:
                  item.payload?.color ?? item.color ?? item.payload?.fill,
              }}
            />
            {item.name}
          </span>
          <span className="font-semibold text-[#10243f]">
            {valueFormatter(item.value)}
          </span>
        </p>
      ))}
    </div>
  );
}

function ChartSkeleton() {
  return (
    <div
      className="flex h-full items-end gap-3 px-2 pb-6"
      role="status"
      aria-label="Loading chart"
    >
      {[45, 70, 35, 85, 55, 65, 40].map((h, i) => (
        <Skeleton key={i} className="flex-1" style={{ height: `${h}%` }} />
      ))}
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  copy,
  action,
}: {
  eyebrow: string;
  title: string;
  copy: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-[#ef8354]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#ef8354] pulse-dot" />
          {eyebrow}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-[#10243f]">
          {title}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
          {copy}
        </p>
      </div>
      {action}
    </div>
  );
}
function Button({
  children,
  onClick,
  variant = "primary",
  type = "button",
  disabled = false,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: "primary" | "ghost" | "soft";
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition active:scale-[.98] ${variant === "primary" ? "bg-[#ef8354] text-white shadow-lg shadow-orange-200 hover:-translate-y-0.5" : variant === "soft" ? "bg-orange-50 text-[#d85f32] hover:bg-orange-100" : "border border-slate-200 bg-white text-[#10243f] hover:border-slate-300 hover:bg-slate-50"}`}
    >
      {children}
    </button>
  );
}
function Card({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-slate-200/80 bg-white shadow-[0_8px_30px_rgba(15,35,60,.04)] ${className}`}
    >
      {children}
    </div>
  );
}
function Empty({ title, copy }: { title: string; copy: string }) {
  return (
    <div className="pop-in rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-12 text-center">
      <svg
        aria-hidden="true"
        viewBox="0 0 120 80"
        className="mx-auto h-20 w-28"
        fill="none"
      >
        <ellipse cx="60" cy="72" rx="42" ry="5" fill="#ef8354" opacity=".12" />
        <rect
          x="26"
          y="26"
          width="68"
          height="40"
          rx="6"
          fill="#fff2ec"
          stroke="#ef8354"
          strokeWidth="2"
        />
        <path d="M26 36h68" stroke="#ef8354" strokeWidth="2" opacity=".5" />
        <path
          d="M48 26l6-14h12l6 14"
          stroke="#ef8354"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle cx="60" cy="50" r="6" stroke="#ef8354" strokeWidth="2" />
        <path
          d="M60 46v8M56 50h8"
          stroke="#ef8354"
          strokeWidth="2"
          strokeLinecap="round"
          opacity=".7"
        />
      </svg>
      <h3 className="mt-4 text-sm font-semibold text-[#10243f]">{title}</h3>
      <p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-slate-500">
        {copy}
      </p>
    </div>
  );
}
function ExportActions({ onExcel }: { onExcel: () => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="ghost" onClick={() => window.print()}>
        <Printer size={15} />
        Print / PDF
      </Button>
      <Button variant="ghost" onClick={onExcel}>
        <Download size={15} />
        Excel
      </Button>
    </div>
  );
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function InventoryDonut({
  healthy,
  lowStock,
  outOfStock,
}: {
  healthy: number;
  lowStock: number;
  outOfStock: number;
}) {
  const parts = [
    { name: "Healthy", value: healthy, color: "#34d399" },
    { name: "Low stock", value: lowStock, color: "#f59e0b" },
    { name: "Out of stock", value: outOfStock, color: "#f43f5e" },
  ];
  const total = healthy + lowStock + outOfStock;
  const shownTotal = useCountUp(total, 700);
  if (!total)
    return (
      <div className="grid h-full place-items-center text-sm text-slate-400">
        No products in the catalog yet.
      </div>
    );
  return (
    <div
      className="flex h-full flex-col"
      role="img"
      aria-label={`Inventory status chart: ${healthy} healthy, ${lowStock} low stock, ${outOfStock} out of stock products.`}
    >
      <div className="relative min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={[{ value: 1 }]}
              dataKey="value"
              innerRadius="68%"
              outerRadius="92%"
              fill="#eef2f7"
              stroke="none"
              isAnimationActive={false}
            />
            <Pie
              data={parts
                .filter(part => part.value > 0)
                .map(part => ({ ...part, fill: part.color }))}
              dataKey="value"
              nameKey="name"
              innerRadius="68%"
              outerRadius="92%"
              startAngle={90}
              endAngle={-270}
              paddingAngle={parts.filter(p => p.value > 0).length > 1 ? 3 : 0}
              cornerRadius={6}
              stroke="none"
              animationDuration={1000}
              animationEasing="ease-out"
            >
              {parts
                .filter(part => part.value > 0)
                .map(part => (
                  <Cell key={part.name} fill={part.color} />
                ))}
            </Pie>
            <Tooltip
              content={<ChartTooltip valueFormatter={v => `${v} products`} />}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="text-center">
            <p className="text-3xl font-semibold tracking-tight text-[#10243f]">
              {Math.round(shownTotal)}
            </p>
            <p className="text-[11px] uppercase tracking-[0.14em] text-slate-400">
              products
            </p>
          </div>
        </div>
      </div>
      <ul className="mt-3 grid grid-cols-3 gap-2 text-center">
        {parts.map(part => (
          <li key={part.name} className="rounded-xl bg-slate-50 px-2 py-2">
            <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: part.color }}
              />
              {part.name}
            </p>
            <p className="mt-0.5 text-sm font-semibold text-[#10243f]">
              {part.value}
              <span className="ml-1 text-[11px] font-normal text-slate-400">
                {Math.round((part.value / total) * 100)}%
              </span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CollectionRate({
  days,
}: {
  days: { sales: number | string; collections: number | string }[];
}) {
  const sales = days.reduce((sum, d) => sum + Number(d.sales), 0);
  const collected = days.reduce((sum, d) => sum + Number(d.collections), 0);
  const rate = sales ? Math.min(100, Math.round((collected / sales) * 100)) : 0;
  const shown = useCountUp(rate, 900);
  if (!sales) return null;
  return (
    <div className="border-t border-slate-100 px-6 py-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Collection rate · last 7 days
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {money(collected)} collected of {money(sales)} invoiced
          </p>
        </div>
        <p className="text-2xl font-semibold text-[#10243f]">
          {Math.round(shown)}%
        </p>
      </div>
      <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className="bar-grow h-full rounded-full bg-gradient-to-r from-[#ef8354] to-emerald-400"
          style={{ width: `${rate}%` }}
        />
      </div>
    </div>
  );
}

function Overview() {
  const [, navigate] = useLocation();
  const { data: me } = trpc.auth.me.useQuery();
  const canSeedDemo = ["owner", "admin", "manager"].includes(me?.role ?? "");
  const [analyticsDays, setAnalyticsDays] = useState<7 | 30>(7);
  const { data, isLoading, error } = trpc.dashboard.summary.useQuery();
  const {
    data: analytics,
    isLoading: analyticsLoading,
    error: analyticsError,
  } = trpc.dashboard.analytics.useQuery({ days: analyticsDays });
  const seedDemo = trpc.demo.seed.useMutation({
    onSuccess: result => toast.success(result.message),
    onError: e => toast.error(e.message),
  });
  if (error)
    return (
      <Card className="p-8">
        <p className="text-sm font-semibold text-rose-600">
          Dashboard data unavailable
        </p>
        <p className="mt-2 text-sm text-slate-500">
          Refresh the workspace or verify the database connection before
          continuing.
        </p>
      </Card>
    );
  const stats = [
    {
      key: "sales" as const,
      label: "Today’s sales",
      value: money(data?.sales),
      raw: data?.sales,
      change: "Revenue posted",
      icon: ShoppingCart,
      tone: "orange",
    },
    {
      key: "collections" as const,
      label: "Collections",
      value: money(data?.collections),
      raw: data?.collections,
      change: "Cash & digital",
      icon: TrendingUp,
      tone: "green",
    },
    {
      key: null,
      label: "Customer due",
      value: money(data?.customerDue),
      raw: data?.customerDue,
      change: "Outstanding",
      icon: ArrowDownRight,
      tone: "rose",
    },
    {
      key: null,
      label: "Stock value",
      value: money(data?.stockValue),
      raw: data?.stockValue,
      change: "At purchase cost",
      icon: Boxes,
      tone: "blue",
    },
  ];
  // The 7-day series always ends today, so it gives today vs yesterday.
  const { data: week } = trpc.dashboard.analytics.useQuery({ days: 7 });
  const series = (key: "sales" | "collections") =>
    (week?.dailySales ?? []).map(day => Number(day[key]));
  return (
    <>
      <SectionHeading
        eyebrow={greeting()}
        title="Business overview"
        copy="Today's sales, money owed and stock that needs attention."
        action={
          <div className="flex flex-wrap gap-2">
            {canSeedDemo && (
              <Button
                variant="ghost"
                onClick={() => seedDemo.mutate({ includeTransactions: true })}
                disabled={seedDemo.isPending}
              >
                <Database size={16} />
                {seedDemo.isPending
                  ? "Loading sample data…"
                  : "Load sample data"}
              </Button>
            )}
            {me?.role !== "viewer" && (
              <Button onClick={() => navigate("/sales")}>
                <Plus size={16} />
                New sale
              </Button>
            )}
          </div>
        }
      />
      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {stats.map(stat => (
          <Card
            key={stat.label}
            className="lift relative overflow-hidden p-4 sm:p-5"
          >
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full opacity-60 blur-2xl ${stat.tone === "orange" ? "bg-orange-100" : stat.tone === "green" ? "bg-emerald-100" : stat.tone === "rose" ? "bg-rose-100" : "bg-blue-100"}`}
            />
            <div className="relative flex items-start justify-between">
              <div
                className={`stat-icon grid h-10 w-10 place-items-center rounded-xl ${stat.tone === "orange" ? "bg-orange-50 text-[#ef8354]" : stat.tone === "green" ? "bg-emerald-50 text-emerald-600" : stat.tone === "rose" ? "bg-rose-50 text-rose-600" : "bg-blue-50 text-blue-600"}`}
              >
                <stat.icon size={19} />
              </div>
              {stat.key && (
                <Sparkline
                  values={series(stat.key)}
                  color={stat.key === "sales" ? "#ef8354" : "#10b981"}
                />
              )}
            </div>
            <p className="relative mt-4 text-xs font-medium text-slate-500 sm:mt-6">
              {stat.label}
            </p>
            <p className="mt-1 text-xl font-semibold tracking-tight text-[#10243f] sm:text-2xl">
              {isLoading ? (
                <Skeleton className="mt-1 h-7 w-24" />
              ) : (
                <CountUpMoney value={stat.raw} />
              )}
            </p>
            <div className="relative mt-2 flex flex-wrap items-center gap-2">
              {stat.key && (
                <TrendBadge
                  change={dayOverDay(
                    series(stat.key).map(value => ({ value }))
                  )}
                />
              )}
              <p className="text-xs text-slate-400">
                {stat.key &&
                dayOverDay(series(stat.key).map(value => ({ value }))) !== null
                  ? "vs yesterday"
                  : stat.change}
              </p>
            </div>
          </Card>
        ))}
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[1.4fr_.8fr]">
        <Card className="p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[#10243f]">
                Daily sales analytics
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Last {analyticsDays} days · revenue and collections
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Sales analytics date range"
                value={analyticsDays}
                onChange={event =>
                  setAnalyticsDays(Number(event.target.value) as 7 | 30)
                }
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600"
              >
                <option value={7}>7 days</option>
                <option value={30}>30 days</option>
              </select>
              <BarChart3 size={18} className="text-[#ef8354]" />
            </div>
          </div>
          <div className="mt-5 h-[290px]">
            {analyticsLoading ? (
              <ChartSkeleton />
            ) : analyticsError ? (
              <div className="grid h-full place-items-center text-sm text-rose-500">
                Sales analytics unavailable.
              </div>
            ) : !analytics?.dailySales.some(day => day.sales > 0) ? (
              <div className="grid h-full place-items-center text-sm text-slate-400">
                No sales in the last {analyticsDays} days.
              </div>
            ) : (
              <div
                className="h-full"
                role="img"
                aria-label={`Daily sales chart for the last ${analyticsDays} days. Total sales ${money(analytics.dailySales.reduce((sum, day) => sum + day.sales, 0))}; total collections ${money(analytics.dailySales.reduce((sum, day) => sum + day.collections, 0))}.`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.dailySales}
                    margin={{ top: 8, right: 8, left: 6, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient
                        id="salesFill"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor="#f59a6f" />
                        <stop offset="100%" stopColor="#e8743f" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e2e8f0"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={value =>
                        new Date(value).toLocaleDateString("en-BD", {
                          weekday: "short",
                        })
                      }
                      tick={{ fontSize: 11, fill: "#94a3b8" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#94a3b8" }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                      tickFormatter={value =>
                        Number(value) >= 1000
                          ? `৳${Number(value) / 1000}k`
                          : `৳${value}`
                      }
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(239,131,84,.08)", radius: 8 }}
                      content={
                        <ChartTooltip
                          labelFormatter={value => dateLabel(value)}
                        />
                      }
                    />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                    <Bar
                      dataKey="sales"
                      name="Sales"
                      fill="url(#salesFill)"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={34}
                      animationDuration={900}
                      animationEasing="ease-out"
                    />
                    <Bar
                      dataKey="collections"
                      name="Collections"
                      fill="#34d399"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={34}
                      animationBegin={150}
                      animationDuration={900}
                      animationEasing="ease-out"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Card>
        <Card className="p-6">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm font-semibold text-[#10243f]">
                Inventory status
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Catalog health at a glance
              </p>
            </div>
            <Boxes size={18} className="text-blue-500" />
          </div>
          <div className="mt-4 h-[290px]">
            {analyticsLoading ? (
              <div
                className="grid h-full place-items-center"
                role="status"
                aria-label="Loading chart"
              >
                <Skeleton className="h-44 w-44 rounded-full" />
              </div>
            ) : analyticsError ? (
              <div className="grid h-full place-items-center text-sm text-rose-500">
                Inventory analytics unavailable.
              </div>
            ) : (
              <InventoryDonut
                healthy={analytics?.inventoryStatus.healthy || 0}
                lowStock={analytics?.inventoryStatus.lowStock || 0}
                outOfStock={analytics?.inventoryStatus.outOfStock || 0}
              />
            )}
          </div>
        </Card>
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
            <div>
              <p className="text-sm font-semibold text-[#10243f]">
                Operational pulse
              </p>
              <p className="mt-1 text-xs text-slate-400">
                A snapshot of cash, payables and profitability
              </p>
            </div>
            <BarChart3 size={19} className="text-slate-300" />
          </div>
          <div className="stagger stat-grid grid gap-4 p-6 sm:grid-cols-3">
            <div className="rounded-2xl bg-[#10243f] p-5 text-white">
              <p className="text-xs text-slate-400">Gross profit</p>
              <p className="mt-3 text-2xl font-semibold">
                {money(data?.grossProfit)}
              </p>
              <div className="mt-4 flex items-center gap-1 text-xs text-emerald-300">
                <ArrowUpRight size={13} /> From today's posted sales
              </div>
            </div>
            <div className="rounded-2xl bg-slate-50 p-5">
              <p className="text-xs text-slate-500">Supplier payable</p>
              <p className="mt-3 text-2xl font-semibold text-[#10243f]">
                {money(data?.supplierPayable)}
              </p>
              <p className="mt-4 text-xs text-slate-400">
                Keep vendor relationships healthy
              </p>
            </div>
            <div className="rounded-2xl bg-orange-50 p-5">
              <p className="text-xs text-[#d85f32]">Cash balance</p>
              <p className="mt-3 text-2xl font-semibold text-[#10243f]">
                {money(data?.cashBalance)}
              </p>
              <p className="mt-4 text-xs text-[#d85f32]/70">
                Reconcile at day close
              </p>
            </div>
          </div>
          <CollectionRate days={week?.dailySales ?? []} />
        </Card>
        <Card>
          <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
            <div>
              <p className="text-sm font-semibold text-[#10243f]">
                Stock watch
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Items needing your attention
              </p>
            </div>
            <span className="rounded-full bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-500">
              {data?.lowStock?.length || 0} alerts
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {data?.lowStock?.length ? (
              data.lowStock.map(item => (
                <div
                  key={item.id}
                  className="flex items-center justify-between px-6 py-4"
                >
                  <div>
                    <p className="text-sm font-medium text-[#10243f]">
                      {item.name}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">{item.sku}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-rose-500">
                      {item.stockQty} left
                    </p>
                    <p className="mt-1 text-[10px] text-slate-400">
                      Min {item.minStock}
                    </p>
                  </div>
                </div>
              ))
            ) : (
              <div className="px-6 py-12 text-center text-sm text-slate-400">
                All stock levels look healthy.
              </div>
            )}
          </div>
        </Card>
      </div>
      <Card className="mt-6 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
          <div>
            <p className="text-sm font-semibold text-[#10243f]">
              Top-selling products
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Most moved items in the catalog
            </p>
          </div>
          <TrendingUp size={18} className="text-[#ef8354]" />
        </div>
        <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-5">
          {data?.topProducts?.map((item, index) => (
            <div
              key={item.productId}
              className="lift rounded-xl bg-slate-50 p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#ef8354]">
                  0{index + 1}
                </span>
                <span className="text-[10px] text-slate-400">units</span>
              </div>
              <p className="mt-4 text-lg font-semibold text-[#10243f]">
                {item.quantity}
              </p>
              <p className="mt-1 truncate text-[11px] text-slate-500">
                {item.name}
              </p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="bar-grow h-full rounded-full bg-[#ef8354]"
                  style={{
                    width: `${Math.round((Number(item.quantity) / Math.max(1, Number(data.topProducts[0]?.quantity))) * 100)}%`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
        {!data?.topProducts?.length && (
          <div className="px-6 pb-6 text-xs text-slate-400">
            Sales activity will surface here once invoices are posted.
          </div>
        )}
      </Card>
      <div className="mt-6 rounded-2xl border border-[#dbe7f4] bg-[#edf5ff] p-5">
        <div className="flex gap-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-[#ef8354] shadow-sm">
            <Sparkles size={18} />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#10243f]">
              Your operating rhythm
            </p>
            <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">
              Use Sales for every customer-facing transaction, Purchases when
              stock is received, and Reports at closing. Every posting updates
              stock and the relevant ledger together.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

function ProductPage() {
  const [search, setSearch] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [open, setOpen] = useState(false);
  const {
    data = [],
    isLoading,
    refetch,
  } = trpc.products.list.useQuery({ search });
  const { data: categories = [], refetch: refetchCategories } =
    trpc.catalog.listCategories.useQuery();
  const { data: brands = [], refetch: refetchBrands } =
    trpc.catalog.listBrands.useQuery();
  const [newCategory, setNewCategory] = useState("");
  const [newBrand, setNewBrand] = useState("");
  const createCategory = trpc.catalog.createCategory.useMutation({
    onSuccess: () => {
      toast.success("Category created");
      setNewCategory("");
      refetchCategories();
    },
    onError: e => toast.error(e.message),
  });
  const createBrand = trpc.catalog.createBrand.useMutation({
    onSuccess: () => {
      toast.success("Brand created");
      setNewBrand("");
      refetchBrands();
    },
    onError: e => toast.error(e.message),
  });
  const updateCategory = trpc.catalog.updateCategory.useMutation({
    onSuccess: () => {
      toast.success("Category updated");
      refetchCategories();
    },
    onError: e => toast.error(e.message),
  });
  const deleteCategory = trpc.catalog.deleteCategory.useMutation({
    onSuccess: () => {
      toast.success("Category deleted");
      refetchCategories();
    },
    onError: e => toast.error(e.message),
  });
  const updateBrand = trpc.catalog.updateBrand.useMutation({
    onSuccess: () => {
      toast.success("Brand updated");
      refetchBrands();
    },
    onError: e => toast.error(e.message),
  });
  const deleteBrand = trpc.catalog.deleteBrand.useMutation({
    onSuccess: () => {
      toast.success("Brand deleted");
      refetchBrands();
    },
    onError: e => toast.error(e.message),
  });
  const create = trpc.products.create.useMutation({
    onSuccess: () => {
      toast.success("Product added to catalog");
      setOpen(false);
      refetch();
    },
    onError: e => toast.error(e.message),
  });
  const updateProduct = trpc.products.update.useMutation({
    onSuccess: () => {
      toast.success("Product updated");
      refetch();
    },
    onError: e => toast.error(e.message),
  });
  const [form, setForm] = useState({
    sku: "",
    barcode: "",
    name: "",
    partNumber: "",
    categoryId: 0,
    brandId: 0,
    purchasePrice: 0,
    sellingPrice: 0,
    minStock: 0,
    rackLocation: "",
    vehicleCompatibility: "",
  });
  const visibleProducts = useMemo(
    () =>
      lowStockOnly
        ? data.filter(
            product => Number(product.stockQty) <= Number(product.minStock)
          )
        : data,
    [data, lowStockOnly]
  );
  const set = (key: string, value: string | number) =>
    setForm(prev => ({ ...prev, [key]: value }));
  return (
    <>
      <SectionHeading
        eyebrow="Catalog"
        title="Products & parts"
        copy="Maintain one trusted source for SKUs, pricing, compatibility, and stock thresholds."
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus size={16} />
            Add product
          </Button>
        }
      />
      <Card className="mb-5 p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
          <div className="flex-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Catalog masters
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Create reusable categories and brands before adding products.
            </p>
          </div>
          <div className="flex flex-1 gap-2">
            <Field
              label="New category"
              value={newCategory}
              onChange={setNewCategory}
            />
            <Button
              variant="soft"
              onClick={() =>
                newCategory.trim() &&
                createCategory.mutate({ name: newCategory.trim() })
              }
            >
              Add
            </Button>
          </div>
          <div className="flex flex-1 gap-2">
            <Field label="New brand" value={newBrand} onChange={setNewBrand} />
            <Button
              variant="soft"
              onClick={() =>
                newBrand.trim() && createBrand.mutate({ name: newBrand.trim() })
              }
            >
              Add
            </Button>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {categories.map(category => (
            <span
              key={category.id}
              className="inline-flex items-center gap-2 rounded-full bg-orange-50 px-3 py-1 text-xs font-medium text-[#d85f32]"
            >
              {category.name}
              <button
                aria-label={`Edit ${category.name}`}
                onClick={() => {
                  const name = window.prompt("Rename category", category.name);
                  if (name?.trim())
                    updateCategory.mutate({
                      id: category.id,
                      name: name.trim(),
                    });
                }}
                className="text-[#d85f32]"
              >
                ✎
              </button>
              <button
                aria-label={`Delete ${category.name}`}
                onClick={() => deleteCategory.mutate({ id: category.id })}
                className="text-rose-500"
              >
                ×
              </button>
            </span>
          ))}
          {brands.map(brand => (
            <span
              key={brand.id}
              className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600"
            >
              {brand.name}
              <button
                aria-label={`Edit ${brand.name}`}
                onClick={() => {
                  const name = window.prompt("Rename brand", brand.name);
                  if (name?.trim())
                    updateBrand.mutate({ id: brand.id, name: name.trim() });
                }}
                className="text-slate-600"
              >
                ✎
              </button>
              <button
                aria-label={`Delete ${brand.name}`}
                onClick={() => deleteBrand.mutate({ id: brand.id })}
                className="text-rose-500"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </Card>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <div className="relative max-w-md flex-1">
          <Search size={16} className="absolute left-3 top-3 text-slate-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search name, SKU or part number"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:border-[#ef8354]"
          />
        </div>
        <Button
          variant="ghost"
          onClick={() => setLowStockOnly(current => !current)}
        >
          <Filter size={15} />
          {lowStockOnly ? "All products" : "Low stock"}
        </Button>
      </div>
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-6 py-4">Part</th>
                <th className="px-4 py-4">SKU / rack</th>
                <th className="px-4 py-4">Category</th>
                <th className="px-4 py-4">Stock</th>
                <th className="px-4 py-4">Price</th>
                <th className="px-6 py-4 text-right">Status / action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <SkeletonRows columns={6} />
              ) : visibleProducts.length ? (
                visibleProducts.map(product => (
                  <tr key={product.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-4">
                      <p className="font-semibold text-[#10243f]">
                        {product.name}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        {product.partNumber || "No part number"}
                      </p>
                    </td>
                    <td className="px-4 py-4">
                      <p className="font-mono text-xs text-slate-600">
                        {product.sku}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        Rack {product.rackLocation || "—"}
                      </p>
                    </td>
                    <td className="px-4 py-4 text-slate-500">
                      {product.categoryId
                        ? (categories.find(c => c.id === product.categoryId)
                            ?.name ?? "Uncategorised")
                        : "Uncategorised"}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={
                          product.stockQty <= product.minStock
                            ? "font-semibold text-rose-500"
                            : "font-medium text-emerald-600"
                        }
                      >
                        {product.stockQty} {product.unit}
                      </span>
                      <p className="mt-1 text-[10px] text-slate-400">
                        Min {product.minStock}
                      </p>
                    </td>
                    <td className="px-4 py-4 font-semibold text-[#10243f]">
                      {money(product.sellingPrice)}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-600">
                        {product.status}
                      </span>
                      <button
                        className="ml-3 text-xs font-semibold text-[#d85f32] underline"
                        onClick={() =>
                          updateProduct.mutate({
                            id: product.id,
                            name: product.name,
                            sellingPrice: Number(product.sellingPrice),
                            purchasePrice: Number(product.purchasePrice),
                            minStock: Number(product.minStock),
                            rackLocation: product.rackLocation || "",
                            status:
                              product.status === "active"
                                ? "inactive"
                                : "active",
                          })
                        }
                      >
                        {product.status === "active"
                          ? "Deactivate"
                          : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="p-6">
                    <Empty
                      title={
                        lowStockOnly
                          ? "No low-stock products"
                          : "No products yet"
                      }
                      copy={
                        lowStockOnly
                          ? "All catalog items are above their minimum stock threshold."
                          : "Add your first part or accessory to begin tracking inventory."
                      }
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {open && (
        <Modal title="Add product" onClose={() => setOpen(false)}>
          <form
            onSubmit={e => {
              e.preventDefault();
              create.mutate({
                ...form,
                barcode: form.barcode || undefined,
                categoryId: form.categoryId || undefined,
                brandId: form.brandId || undefined,
                wholesalePrice: undefined,
                unit: "Piece",
                warranty: undefined,
              });
            }}
            className="grid gap-4 sm:grid-cols-2"
          >
            <Field
              label="Product name"
              value={form.name}
              onChange={v => set("name", v)}
              required
            />
            <Field
              label="Barcode"
              value={form.barcode}
              onChange={v => set("barcode", v)}
            />
            <Field
              label="SKU"
              value={form.sku}
              onChange={v => set("sku", v)}
              required
            />
            <Field
              label="Part number"
              value={form.partNumber}
              onChange={v => set("partNumber", v)}
            />
            <SelectField
              label="Category"
              value={form.categoryId}
              onChange={v => set("categoryId", Number(v))}
              options={categories.map(category => ({
                value: category.id,
                label: category.name,
              }))}
            />
            <SelectField
              label="Brand"
              value={form.brandId}
              onChange={v => set("brandId", Number(v))}
              options={brands.map(brand => ({
                value: brand.id,
                label: brand.name,
              }))}
            />
            <Field
              label="Vehicle compatibility"
              value={form.vehicleCompatibility}
              onChange={v => set("vehicleCompatibility", v)}
            />
            <Field
              label="Purchase price"
              type="number"
              value={form.purchasePrice}
              onChange={v => set("purchasePrice", Number(v))}
            />
            <Field
              label="Selling price"
              type="number"
              value={form.sellingPrice}
              onChange={v => set("sellingPrice", Number(v))}
            />
            <Field
              label="Minimum stock"
              type="number"
              value={form.minStock}
              onChange={v => set("minStock", Number(v))}
            />
            <Field
              label="Rack location"
              value={form.rackLocation}
              onChange={v => set("rackLocation", v)}
            />
            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">
                {create.isPending ? "Saving…" : "Save product"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function PartyPage({ type }: { type: "customers" | "suppliers" }) {
  const isCustomer = type === "customers";
  const { data = [], refetch } = isCustomer
    ? trpc.customers.list.useQuery(undefined)
    : trpc.suppliers.list.useQuery(undefined);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const createCustomer = trpc.customers.create.useMutation({
    onSuccess: () => {
      toast.success("Customer profile created");
      setOpen(false);
      refetch();
    },
    onError: e => toast.error(e.message),
  });
  const createSupplier = trpc.suppliers.create.useMutation({
    onSuccess: () => {
      toast.success("Supplier profile created");
      setOpen(false);
      refetch();
    },
    onError: e => toast.error(e.message),
  });
  const filtered = data.filter(item =>
    `${item.name} ${item.phone || ""}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );
  const [form, setForm] = useState({
    name: "",
    phone: "",
    address: "",
    openingBalance: 0,
    creditLimit: 0,
    vehicleInfo: "",
    paymentTerms: "",
  });
  return (
    <>
      <SectionHeading
        eyebrow="Relationships"
        title={isCustomer ? "Customers" : "Suppliers"}
        copy={
          isCustomer
            ? "Keep customer profiles, vehicle context, credit limits, and due history close at hand."
            : "Know who supplies your shop, what you owe, and when payment terms are due."
        }
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus size={16} />
            Add {isCustomer ? "customer" : "supplier"}
          </Button>
        }
      />
      <div className="mb-5 relative max-w-md">
        <Search size={16} className="absolute left-3 top-3 text-slate-400" />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={`Search ${isCustomer ? "customers" : "suppliers"}`}
          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:border-[#ef8354]"
        />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filtered.length ? (
          filtered.map(item => (
            <Card key={item.id} className="p-5">
              <div className="flex items-start justify-between">
                <div className="grid h-11 w-11 place-items-center rounded-2xl bg-orange-50 font-semibold text-[#ef8354]">
                  {item.name.slice(0, 1).toUpperCase()}
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-600">
                  Active
                </span>
              </div>
              <h3 className="mt-5 font-semibold text-[#10243f]">{item.name}</h3>
              <p className="mt-1 text-xs text-slate-400">
                {item.phone || "No phone added"}
              </p>
              <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">
                    {isCustomer ? "Credit limit" : "Terms"}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[#10243f]">
                    {isCustomer
                      ? money("creditLimit" in item ? item.creditLimit : 0)
                      : ("paymentTerms" in item ? item.paymentTerms : null) ||
                        "On delivery"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">
                    Opening balance
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[#10243f]">
                    {money(item.openingBalance)}
                  </p>
                </div>
              </div>
              <a
                href={`/history/${isCustomer ? "customer" : "supplier"}/${item.id}`}
                className="mt-4 block rounded-xl border border-slate-200 px-3 py-2 text-center text-xs font-semibold text-[#10243f] transition hover:border-[#ef8354] hover:text-[#d85f32]"
              >
                View transaction history
              </a>
            </Card>
          ))
        ) : (
          <div className="md:col-span-2 xl:col-span-3">
            <Empty
              title={`No ${isCustomer ? "customers" : "suppliers"} yet`}
              copy="Create a profile to start building a complete transaction history."
            />
          </div>
        )}
      </div>
      {open && (
        <Modal
          title={`Add ${isCustomer ? "customer" : "supplier"}`}
          onClose={() => setOpen(false)}
        >
          <form
            onSubmit={e => {
              e.preventDefault();
              if (isCustomer)
                createCustomer.mutate({
                  name: form.name,
                  phone: form.phone,
                  address: form.address,
                  openingBalance: form.openingBalance,
                  creditLimit: form.creditLimit,
                  vehicleInfo: form.vehicleInfo,
                  customerType: "Retail",
                  notes: undefined,
                });
              else
                createSupplier.mutate({
                  name: form.name,
                  phone: form.phone,
                  address: form.address,
                  openingBalance: form.openingBalance,
                  paymentTerms: form.paymentTerms,
                  notes: undefined,
                });
            }}
            className="grid gap-4 sm:grid-cols-2"
          >
            <Field
              label="Name"
              value={form.name}
              onChange={v => setForm({ ...form, name: v })}
              required
            />
            <Field
              label="Phone"
              value={form.phone}
              onChange={v => setForm({ ...form, phone: v })}
            />
            <Field
              label="Address"
              value={form.address}
              onChange={v => setForm({ ...form, address: v })}
            />
            <Field
              label="Opening balance"
              type="number"
              value={form.openingBalance}
              onChange={v => setForm({ ...form, openingBalance: Number(v) })}
            />
            {isCustomer ? (
              <>
                <Field
                  label="Credit limit"
                  type="number"
                  value={form.creditLimit}
                  onChange={v => setForm({ ...form, creditLimit: Number(v) })}
                />
                <Field
                  label="Vehicle info"
                  value={form.vehicleInfo}
                  onChange={v => setForm({ ...form, vehicleInfo: v })}
                />
              </>
            ) : (
              <Field
                label="Payment terms"
                value={form.paymentTerms}
                onChange={v => setForm({ ...form, paymentTerms: v })}
              />
            )}
            <div className="sm:col-span-2 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save profile</Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function PartyHistoryPage({
  type,
  partyId,
}: {
  type: "customer" | "supplier";
  partyId: number;
}) {
  const { data: customers = [] } = trpc.customers.list.useQuery(undefined);
  const { data: suppliers = [] } = trpc.suppliers.list.useQuery(undefined);
  const party = (type === "customer" ? customers : suppliers).find(
    item => item.id === partyId
  );
  const { data: customerHistory = [] } = trpc.customers.history.useQuery(
    { partyId },
    { enabled: type === "customer" }
  );
  const { data: supplierHistory = [] } = trpc.suppliers.history.useQuery(
    { partyId },
    { enabled: type === "supplier" }
  );
  const history = type === "customer" ? customerHistory : supplierHistory;
  return (
    <>
      <SectionHeading
        eyebrow="Party profile"
        title={party ? `${party.name} history` : "Transaction history"}
        copy="Review every ledger entry, due movement, and payment posting for this customer or supplier."
        action={
          <ExportActions
            onExcel={() =>
              downloadCsv(`party-history-${type}-${partyId}.csv`, [
                ["Date", "Reference", "Description", "Debit", "Credit"],
                ...history.map(row => [
                  dateLabel(row.createdAt),
                  row.referenceType,
                  row.description || "",
                  row.debit,
                  row.credit,
                ]),
              ])
            }
          />
        }
      />
      <Card className="mb-6 p-6">
        <div className="flex flex-wrap items-center gap-4">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-orange-50 text-xl font-bold text-[#ef8354]">
            {party?.name?.slice(0, 1).toUpperCase() || "P"}
          </div>
          <div>
            <p className="text-lg font-semibold">
              {party?.name || "Party profile"}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {party?.phone || "No phone"} · {party?.address || "No address"}
            </p>
          </div>
        </div>
      </Card>
      <Card className="overflow-hidden">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-6 py-4">Date</th>
              <th className="px-4 py-4">Reference</th>
              <th className="px-4 py-4">Description</th>
              <th className="px-4 py-4 text-right">Debit</th>
              <th className="px-6 py-4 text-right">Credit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {history.map(row => (
              <tr key={row.id}>
                <td className="px-6 py-4 text-slate-500">
                  {dateLabel(row.createdAt)}
                </td>
                <td className="px-4 py-4 font-medium">{row.referenceType}</td>
                <td className="px-4 py-4 text-slate-500">
                  {row.description || "—"}
                </td>
                <td className="px-4 py-4 text-right">{money(row.debit)}</td>
                <td className="px-6 py-4 text-right text-emerald-600">
                  {money(row.credit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!history.length && (
          <div className="p-8">
            <Empty
              title="No transaction history"
              copy="The profile has no posted ledger activity yet."
            />
          </div>
        )}
      </Card>
    </>
  );
}

function InventoryPage() {
  const { data = [] } = trpc.reports.inventory.useQuery();
  const [selectedProduct, setSelectedProduct] = useState(0);
  const [stockView, setStockView] = useState<"all" | "low" | "out">("all");
  const [movementFrom, setMovementFrom] = useState("");
  const [movementTo, setMovementTo] = useState(today);
  const { data: movement = [] } = trpc.reports.stockMovement.useQuery(
    {
      productId: selectedProduct,
      from: movementFrom || undefined,
      to: movementTo || undefined,
    },
    { enabled: selectedProduct > 0 }
  );
  const low = data.filter(item => item.stockQty <= item.minStock);
  const outOfStock = data.filter(item => item.stockQty === 0);
  const visible =
    stockView === "out" ? outOfStock : stockView === "low" ? low : data;
  const exportCsv = () =>
    downloadCsv(`inventory-${stockView}.csv`, [
      ["SKU", "Product", "Stock", "Min stock", "Selling price"],
      ...visible.map(item => [
        item.sku,
        item.name,
        item.stockQty,
        item.minStock,
        item.sellingPrice,
      ]),
    ]);
  return (
    <>
      <SectionHeading
        eyebrow="Control room"
        title="Inventory control"
        copy="See every item, current quantity, threshold, and sell value in one clean stock ledger."
        action={<ExportActions onExcel={exportCsv} />}
      />
      <div className="stagger stat-grid grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs text-slate-500">Catalog items</p>
          <p className="mt-2 text-3xl font-semibold">{data.length}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Low stock</p>
          <p className="mt-2 text-3xl font-semibold text-rose-500">
            {low.length}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Out of stock</p>
          <p className="mt-2 text-3xl font-semibold text-rose-600">
            {outOfStock.length}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Estimated retail value</p>
          <p className="mt-2 text-3xl font-semibold">
            {money(
              data.reduce(
                (sum, item) => sum + item.stockQty * Number(item.sellingPrice),
                0
              )
            )}
          </p>
        </Card>
      </div>
      <Card className="mt-6 p-5">
        <div className="grid gap-4 md:grid-cols-2">
          <SelectField
            label="Inventory view"
            value={stockView}
            onChange={v => setStockView(v as "all" | "low" | "out")}
            options={[
              { value: "all", label: "All products" },
              { value: "low", label: "Low stock" },
              { value: "out", label: "Out of stock only" },
            ]}
          />
          <div className="max-w-md">
            <SelectField
              label="Product stock movement"
              value={selectedProduct}
              onChange={v => setSelectedProduct(Number(v))}
              options={data.map(item => ({
                value: item.id,
                label: `${item.name} · ${item.stockQty} on hand`,
              }))}
            />
          </div>
          <label className="block">
            <span className="mb-2 block text-xs font-semibold text-slate-500">
              Movement from
            </span>
            <input
              type="date"
              value={movementFrom}
              onChange={e => setMovementFrom(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-2 block text-xs font-semibold text-slate-500">
              Movement to
            </span>
            <input
              type="date"
              value={movementTo}
              onChange={e => setMovementTo(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
            />
          </label>
          {selectedProduct > 0 && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-100">
              <table className="w-full min-w-[620px] text-left text-xs">
                <thead className="bg-slate-50 uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Quantity</th>
                    <th className="px-4 py-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {movement.map(row => (
                    <tr key={row.id}>
                      <td className="px-4 py-3">{dateLabel(row.createdAt)}</td>
                      <td className="px-4 py-3 font-medium">
                        {row.transactionType}
                      </td>
                      <td className="px-4 py-3">{row.quantity}</td>
                      <td className="px-4 py-3 text-slate-500">
                        {row.reason || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!movement.length && (
                <p className="p-5 text-sm text-slate-400">
                  No movement recorded for this product.
                </p>
              )}
            </div>
          )}
        </div>
      </Card>
      <Card className="mt-6 overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-6 py-4">Product</th>
              <th className="px-4 py-4">SKU</th>
              <th className="px-4 py-4">On hand</th>
              <th className="px-4 py-4">Threshold</th>
              <th className="px-6 py-4 text-right">Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map(item => (
              <tr key={item.id}>
                <td className="px-6 py-4 font-medium">{item.name}</td>
                <td className="px-4 py-4 font-mono text-xs text-slate-500">
                  {item.sku}
                </td>
                <td
                  className={`px-4 py-4 font-semibold ${item.stockQty <= item.minStock ? "text-rose-500" : "text-emerald-600"}`}
                >
                  {item.stockQty}
                </td>
                <td className="px-4 py-4 text-slate-500">{item.minStock}</td>
                <td className="px-6 py-4 text-right font-semibold">
                  {money(item.stockQty * Number(item.sellingPrice))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && (
          <div className="p-6">
            <Empty
              title={
                stockView === "out"
                  ? "No out-of-stock products"
                  : "No stock records"
              }
              copy="Your inventory ledger will appear here once products are added."
            />
          </div>
        )}
      </Card>
    </>
  );
}

function TransactionPage({ type }: { type: "sales" | "purchases" }) {
  const isSale = type === "sales";
  const { data: products = [] } = trpc.products.list.useQuery(undefined);
  const { data: categories = [] } = trpc.catalog.listCategories.useQuery();
  const { data: brands = [] } = trpc.catalog.listBrands.useQuery();
  const { data: shopSettings } = trpc.settings.get.useQuery(undefined);
  const { data: parties = [] } = isSale
    ? trpc.customers.list.useQuery(undefined)
    : trpc.suppliers.list.useQuery(undefined);
  const { data: rows = [], refetch } = isSale
    ? trpc.sales.list.useQuery(undefined)
    : trpc.purchases.list.useQuery(undefined);
  const createSale = trpc.sales.create.useMutation({
    onSuccess: r => {
      toast.success(`Invoice ${r.invoiceNo} posted`);
      setLastPosted({
        reference: r.invoiceNo,
        customer:
          quickCustomerName.trim() ||
          parties.find(p => p.id === partyId)?.name ||
          "Walk-in customer",
        items: cart,
        discount,
        paid,
        total: Number(r.total),
      });
      setCart([]);
      refetch();
    },
    onError: e => toast.error(e.message),
  });
  const createPurchase = trpc.purchases.create.useMutation({
    onSuccess: r => {
      toast.success(`Bill ${r.billNo} received`);
      setCart([]);
      refetch();
    },
    onError: e => toast.error(e.message),
  });
  const [partyId, setPartyId] = useState<number | null>(null);
  const [quickCustomerName, setQuickCustomerName] = useState("");
  const [quickCustomerPhone, setQuickCustomerPhone] = useState("");
  const [productId, setProductId] = useState(
    () => new URLSearchParams(window.location.search).get("productId") || ""
  );
  const [productSearch, setProductSearch] = useState("");
  const [barcodeValue, setBarcodeValue] = useState("");
  const [barcodeSubmitted, setBarcodeSubmitted] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [discount, setDiscount] = useState(0);
  const [paid, setPaid] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [taxRate, setTaxRate] = useState(0);
  const [taxMode, setTaxMode] = useState<"exclusive" | "inclusive">(
    "exclusive"
  );
  const [lastPosted, setLastPosted] = useState<{
    reference: string;
    customer: string;
    items: {
      productId: number;
      name: string;
      quantity: number;
      price: number;
    }[];
    discount: number;
    paid: number;
    total: number;
  } | null>(null);
  const [cart, setCart] = useState<
    { productId: number; name: string; quantity: number; price: number }[]
  >([]);
  const filteredProducts = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    if (!query) return products;
    return products.filter(product =>
      [
        product.name,
        product.sku,
        product.barcode,
        product.partNumber,
        product.vehicleCompatibility,
        categories.find(category => category.id === product.categoryId)?.name,
        brands.find(brand => brand.id === product.brandId)?.name,
      ].some(value =>
        String(value || "")
          .toLowerCase()
          .includes(query)
      )
    );
  }, [products, categories, brands, productSearch]);
  const selectedProduct = products.find(
    product => product.id === Number(productId)
  );
  const {
    data: barcodeProduct,
    error: barcodeError,
    isFetching: barcodeLoading,
  } = trpc.catalog.lookupBarcode.useQuery(
    { barcode: barcodeSubmitted },
    { enabled: isSale && barcodeSubmitted.length >= 3 }
  );
  const addProductToCart = (
    product: typeof selectedProduct,
    requestedQuantity: number
  ) => {
    if (!product || requestedQuantity <= 0) {
      toast.error("Select a product and enter a valid quantity");
      return;
    }
    const existing = cart.find(item => item.productId === product.id);
    const nextQuantity = (existing?.quantity || 0) + requestedQuantity;
    if (
      isSale &&
      (product.status !== "active" || nextQuantity > product.stockQty)
    ) {
      toast.error(
        product.status !== "active"
          ? "This product is inactive"
          : `Only ${product.stockQty} units are available`
      );
      return;
    }
    const price = isSale
      ? Number(product.sellingPrice)
      : Number(product.purchasePrice);
    if (existing)
      setCart(
        cart.map(item =>
          item.productId === product.id
            ? { ...item, quantity: nextQuantity }
            : item
        )
      );
    else
      setCart([
        ...cart,
        {
          productId: product.id,
          name: product.name,
          quantity: requestedQuantity,
          price,
        },
      ]);
    setProductId("");
    setProductSearch("");
    setQuantity(1);
  };
  const add = () => addProductToCart(selectedProduct, quantity);
  const submitBarcode = () => {
    const value = barcodeValue.trim();
    if (value.length < 3) {
      toast.error("Scan or enter a valid barcode");
      return;
    }
    setBarcodeSubmitted(value);
  };
  useEffect(() => {
    if (!isSale || !barcodeSubmitted || barcodeLoading) return;
    if (barcodeProduct) {
      addProductToCart(barcodeProduct, 1);
    } else {
      toast.error(
        barcodeError
          ? "Barcode lookup unavailable. Try product search instead."
          : barcodeLookupMessage(barcodeSubmitted, false)
      );
    }
    setBarcodeValue("");
    setBarcodeSubmitted("");
  }, [barcodeProduct, barcodeError, barcodeLoading, barcodeSubmitted, cart]);
  useEffect(() => {
    if (!isSale || !productId || !products.length) return;
    const product = products.find(p => p.id === Number(productId));
    if (!product) return;
    setCart(current =>
      current.some(item => item.productId === product.id)
        ? current
        : [
            ...current,
            {
              productId: product.id,
              name: product.name,
              quantity: 1,
              price: Number(product.sellingPrice),
            },
          ]
    );
    setProductId("");
    window.history.replaceState({}, "", "/sales");
  }, [isSale, productId, products]);
  const subtotal = cart.reduce(
    (sum, item) => sum + item.quantity * item.price,
    0
  );
  const taxable = Math.max(0, subtotal - discount);
  const appliedTaxRate = taxRate || Number(shopSettings?.defaultTaxRate || 0);
  const effectiveTaxMode =
    taxRate > 0 ? taxMode : shopSettings?.taxMode || taxMode;
  const taxAmount = isSale
    ? effectiveTaxMode === "inclusive"
      ? taxable - taxable / (1 + appliedTaxRate / 100)
      : (taxable * appliedTaxRate) / 100
    : 0;
  const total =
    isSale && effectiveTaxMode === "inclusive" ? taxable : taxable + taxAmount;
  const submit = () => {
    if ((!partyId && (!isSale || !quickCustomerName.trim())) || !cart.length) {
      toast.error(
        `${isSale ? "Enter a customer name or choose an existing customer" : "Select a supplier"} and add at least one item`
      );
      return;
    }
    if (isSale)
      createSale.mutate({
        customerId: partyId,
        customerName: quickCustomerName.trim() || undefined,
        customerPhone: quickCustomerPhone.trim() || undefined,
        items: cart.map(item => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.price,
        })),
        discount,
        taxRate: appliedTaxRate,
        taxMode: effectiveTaxMode,
        paid,
        paymentMethod,
      });
    else
      createPurchase.mutate({
        supplierId: partyId ?? 0,
        items: cart.map(item => ({
          productId: item.productId,
          quantity: item.quantity,
          unitCost: item.price,
        })),
        discount,
        paid,
        paymentMethod,
      });
  };
  return (
    <>
      <SectionHeading
        eyebrow={isSale ? "Revenue" : "Supply chain"}
        title={isSale ? "Sales & invoices" : "Purchasing"}
        copy={
          isSale
            ? "Create a clean invoice, validate live stock, and post collections to the customer ledger."
            : "Receive stock into the right products, track supplier payables, and record partial payments."
        }
        action={
          <ExportActions
            onExcel={() =>
              downloadCsv(`${isSale ? "sales" : "purchases"}-report.csv`, [
                ["Reference", "Date", "Total", "Paid", "Status"],
                ...rows.map(row => [
                  "invoiceNo" in row ? row.invoiceNo : row.billNo,
                  dateLabel(row.createdAt),
                  row.total,
                  row.paid,
                  row.status,
                ]),
              ])
            }
          />
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1.1fr_.9fr]">
        <Card className="p-6">
          <div className="flex items-center justify-between">
            <p className="font-semibold">
              New {isSale ? "sales invoice" : "purchase bill"}
            </p>
            <span className="rounded-full bg-orange-50 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#d85f32]">
              Draft
            </span>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {isSale ? (
              <div className="space-y-3">
                <Field
                  label="Customer name"
                  value={quickCustomerName}
                  onChange={setQuickCustomerName}
                  placeholder="Type customer name"
                  required={!partyId}
                />
                <Field
                  label="Phone number"
                  value={quickCustomerPhone}
                  onChange={setQuickCustomerPhone}
                  placeholder="01XXXXXXXXX"
                />
                <p className="text-[11px] text-slate-400">
                  Phone match will reuse the saved profile; otherwise a new
                  customer is created.
                </p>
                <SelectField
                  label="Existing customer (optional)"
                  value={partyId || ""}
                  onChange={v => setPartyId(v ? Number(v) : null)}
                  options={parties.map(p => ({
                    value: p.id,
                    label: `${p.name}${p.phone ? ` · ${p.phone}` : ""}`,
                  }))}
                />
              </div>
            ) : (
              <SelectField
                label="Supplier"
                value={partyId || ""}
                onChange={v => setPartyId(Number(v))}
                options={parties.map(p => ({ value: p.id, label: p.name }))}
              />
            )}
            <div className="sm:col-span-2">
              <Field
                label="Search products"
                value={productSearch}
                onChange={setProductSearch}
                placeholder="Name, SKU, barcode, brand, part no., vehicle"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Search across name, SKU, barcode, category, brand, part number,
                and vehicle compatibility.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
                <Field
                  label="Barcode scanner"
                  value={barcodeValue}
                  onChange={setBarcodeValue}
                  placeholder="Scan barcode and press Enter"
                  onKeyDown={event => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      submitBarcode();
                    }
                  }}
                />
                <Button variant="soft" onClick={submitBarcode}>
                  <Package size={15} />
                  Scan / add
                </Button>
              </div>
            </div>
            <SelectField
              label="Add product"
              value={productId}
              onChange={setProductId}
              options={filteredProducts.map(p => ({
                value: p.id,
                label: `${p.name} · ${p.sku} · ${inventoryStatusLabel(p)} · ${p.stockQty} ${p.unit}`,
              }))}
            />
            <Field
              label="Quantity"
              type="number"
              value={quantity}
              onChange={v => setQuantity(Number(v))}
            />
            <Button variant="soft" onClick={add}>
              <Plus size={15} />
              Add to cart
            </Button>
          </div>
          {selectedProduct && (
            <div
              className={`mt-3 rounded-xl border px-4 py-3 text-xs ${selectedProduct.status !== "active" || (isSale && selectedProduct.stockQty <= 0) ? "border-rose-200 bg-rose-50 text-rose-700" : isSale && selectedProduct.stockQty <= selectedProduct.minStock ? "border-amber-200 bg-amber-50 text-amber-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}
            >
              <strong>
                {selectedProduct.status !== "active"
                  ? "Inactive product"
                  : selectedProduct.stockQty <= 0
                    ? "Out of stock"
                    : selectedProduct.stockQty <= selectedProduct.minStock
                      ? "Low stock"
                      : "In stock"}
              </strong>
              <span className="ml-2">
                {selectedProduct.stockQty} {selectedProduct.unit} available ·
                minimum {selectedProduct.minStock}
              </span>
            </div>
          )}
          <div className="mt-7 overflow-hidden rounded-2xl border border-slate-100">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cart.map(item => (
                  <tr key={item.productId}>
                    <td className="px-4 py-3 font-medium">
                      {item.name}
                      <p className="mt-1 text-[10px] text-slate-400">
                        {products.find(product => product.id === item.productId)
                          ?.stockQty ?? 0}{" "}
                        on hand ·{" "}
                        {products.find(product => product.id === item.productId)
                          ?.minStock ?? 0}{" "}
                        minimum
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {item.quantity}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {money(item.quantity * item.price)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() =>
                          setCart(
                            cart.filter(x => x.productId !== item.productId)
                          )
                        }
                        className="text-slate-400 hover:text-rose-500"
                      >
                        <X size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
                {!cart.length && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-10 text-center text-xs text-slate-400"
                    >
                      Your cart is empty. Add products above.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
        <Card className="h-fit p-6">
          <p className="font-semibold">Summary</p>
          <div className="mt-6 space-y-4 text-sm">
            <div className="flex justify-between text-slate-500">
              <span>Subtotal</span>
              <span>{money(subtotal)}</span>
            </div>
            <div className="flex items-center justify-between gap-4 text-slate-500">
              <span>Discount</span>
              <input
                type="number"
                value={discount}
                onChange={e => setDiscount(Number(e.target.value))}
                className="w-28 rounded-lg border border-slate-200 px-3 py-2 text-right outline-none focus:border-[#ef8354]"
              />
            </div>
            {isSale && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label="VAT / Tax %"
                    type="number"
                    value={taxRate || Number(shopSettings?.defaultTaxRate || 0)}
                    onChange={v => setTaxRate(Number(v))}
                  />
                  <SelectField
                    label="Tax mode"
                    value={effectiveTaxMode}
                    onChange={v => setTaxMode(v as "exclusive" | "inclusive")}
                    options={[
                      { value: "exclusive", label: "Tax exclusive" },
                      { value: "inclusive", label: "Tax inclusive" },
                    ]}
                  />
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>VAT / Tax</span>
                  <span>{money(taxAmount)}</span>
                </div>
              </>
            )}
            <div className="border-t border-dashed border-slate-200 pt-4">
              <div className="flex justify-between text-base font-semibold">
                <span>Total</span>
                <span>{money(total)}</span>
              </div>
            </div>
            <SelectField
              label="Payment method"
              value={paymentMethod}
              onChange={setPaymentMethod}
              options={["Cash", "Bank", "bKash", "Nagad", "Card"].map(
                value => ({ value, label: value })
              )}
            />
            <div className="flex items-center justify-between gap-4 text-slate-500">
              <span>Paid now</span>
              <input
                type="number"
                value={paid}
                onChange={e => setPaid(Number(e.target.value))}
                className="w-28 rounded-lg border border-slate-200 px-3 py-2 text-right outline-none focus:border-[#ef8354]"
              />
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Balance</span>
                <span className="font-semibold text-[#10243f]">
                  {money(Math.max(0, total - paid))}
                </span>
              </div>
            </div>
            <Button
              onClick={submit}
              disabled={
                !cart.length ||
                (isSale &&
                  cart.some(item => {
                    const product = products.find(
                      candidate => candidate.id === item.productId
                    );
                    return (
                      !product ||
                      product.status !== "active" ||
                      item.quantity > product.stockQty
                    );
                  }))
              }
            >
              {isSale ? <ShoppingCart size={16} /> : <Truck size={16} />}
              {isSale ? "Post invoice" : "Receive purchase"}
            </Button>
          </div>
        </Card>
      </div>
      {lastPosted && isSale && (
        <Card className="mt-6 border-[#ef8354]/30 bg-orange-50/40 p-6 print:border-0 print:bg-white">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#d85f32]">
                Invoice ready
              </p>
              <p className="mt-1 text-xl font-semibold text-[#10243f]">
                {lastPosted.reference}
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Bill to: {lastPosted.customer}
              </p>
              <div className="mt-4 overflow-x-auto rounded-xl border border-orange-100 bg-white">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="bg-orange-50/60 text-[10px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Item</th>
                      <th className="px-3 py-2">Qty</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lastPosted.items.map(item => (
                      <tr key={item.productId}>
                        <td className="px-3 py-2 font-medium">{item.name}</td>
                        <td className="px-3 py-2">{item.quantity}</td>
                        <td className="px-3 py-2 text-right">
                          {money(item.quantity * item.price)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-sm text-slate-500">
                Discount {money(lastPosted.discount)} · Paid{" "}
                {money(lastPosted.paid)} · Due{" "}
                {money(Math.max(0, lastPosted.total - lastPosted.paid))}
              </p>
            </div>
            <Button variant="ghost" onClick={() => window.print()}>
              <Printer size={15} />
              Print / Save PDF
            </Button>
          </div>
        </Card>
      )}
      <Card className="mt-6 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
          <div>
            <p className="font-semibold">
              Recent {isSale ? "invoices" : "bills"}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Latest posted transactions
            </p>
          </div>
          <span className="text-xs text-slate-400">{rows.length} records</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-6 py-3">Reference</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Paid</th>
                <th className="px-6 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.slice(0, 8).map(row => (
                <tr key={row.id}>
                  <td className="px-6 py-4 font-semibold">
                    {"invoiceNo" in row ? row.invoiceNo : row.billNo}
                  </td>
                  <td className="px-4 py-4 text-slate-500">
                    {dateLabel(row.createdAt)}
                  </td>
                  <td className="px-4 py-4 font-semibold">
                    {money(row.total)}
                  </td>
                  <td className="px-4 py-4 text-emerald-600">
                    {money(row.paid)}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold capitalize text-slate-600">
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function ReturnsPage() {
  const [type, setType] = useState<"sales" | "purchases">("sales");
  const [documentId, setDocumentId] = useState(0);
  const [productId, setProductId] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState("");
  const salesReturn = trpc.sales.returnItems.useMutation({
    onSuccess: () => toast.success("Sales return posted and stock restored"),
    onError: e => toast.error(e.message),
  });
  const purchaseReturn = trpc.purchases.returnItems.useMutation({
    onSuccess: () => toast.success("Purchase return posted and stock reduced"),
    onError: e => toast.error(e.message),
  });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!documentId || !productId || quantity < 1 || reason.length < 3)
      return toast.error("Enter document, product, quantity, and a reason");
    const payload = {
      id: documentId,
      items: [{ productId, quantity }],
      reason,
    };
    if (type === "sales") salesReturn.mutate(payload);
    else purchaseReturn.mutate(payload);
  };
  return (
    <>
      <SectionHeading
        eyebrow="After-sales control"
        title="Returns & reversals"
        copy="Post an item-level return with a reason. Stock and the linked party ledger are updated together."
      />
      <Card className="max-w-3xl p-6">
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Return type"
            value={type}
            onChange={v => setType(v as "sales" | "purchases")}
            options={[
              { value: "sales", label: "Sales return" },
              { value: "purchases", label: "Purchase return" },
            ]}
          />
          <Field
            label={type === "sales" ? "Invoice ID" : "Purchase ID"}
            type="number"
            value={documentId}
            onChange={v => setDocumentId(Number(v))}
            required
          />
          <Field
            label="Product ID"
            type="number"
            value={productId}
            onChange={v => setProductId(Number(v))}
            required
          />
          <Field
            label="Returned quantity"
            type="number"
            value={quantity}
            onChange={v => setQuantity(Number(v))}
            required
          />
          <div className="sm:col-span-2">
            <Field
              label="Reason"
              value={reason}
              onChange={setReason}
              required
            />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit">
              <RotateCcw size={16} />
              Post return
            </Button>
          </div>
        </form>
      </Card>
    </>
  );
}

function LedgerPage() {
  const [partyType, setPartyType] = useState<"customer" | "supplier">(
    "customer"
  );
  const { data: customers = [] } = trpc.customers.list.useQuery(undefined);
  const { data: suppliers = [] } = trpc.suppliers.list.useQuery(undefined);
  const [partyId, setPartyId] = useState(0);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState(today);
  const parties = partyType === "customer" ? customers : suppliers;
  const { data: entries = [] } = trpc.reports.ledger.useQuery(
    { partyType, partyId, from: from || undefined, to: to || undefined },
    { enabled: partyId > 0 }
  );
  const totals = entries.reduce(
    (acc, entry) => ({
      debit: acc.debit + Number(entry.debit),
      credit: acc.credit + Number(entry.credit),
    }),
    { debit: 0, credit: 0 }
  );
  return (
    <>
      <SectionHeading
        eyebrow="Accountability"
        title="Party ledgers"
        copy="Print a clean chronological statement for any customer or supplier, with debit, credit, and running balance."
        action={
          <ExportActions
            onExcel={() =>
              downloadCsv(`ledger-${partyType}-${partyId}.csv`, [
                ["Date", "Reference", "Debit", "Credit", "Balance"],
                ...entries.map(entry => [
                  dateLabel(entry.createdAt),
                  entry.referenceType,
                  entry.debit,
                  entry.credit,
                  entry.balance,
                ]),
              ])
            }
          />
        }
      />
      <Card className="mb-6 p-5">
        <div className="grid gap-4 md:grid-cols-[180px_1fr_auto] md:items-end">
          <SelectField
            label="Ledger type"
            value={partyType}
            onChange={v => {
              setPartyType(v as "customer" | "supplier");
              setPartyId(0);
            }}
            options={[
              { value: "customer", label: "Customer ledger" },
              { value: "supplier", label: "Supplier ledger" },
            ]}
          />
          <SelectField
            label="Select party"
            value={partyId}
            onChange={v => setPartyId(Number(v))}
            options={parties.map(p => ({ value: p.id, label: p.name }))}
          />
          <label className="block">
            <span className="mb-2 block text-xs font-semibold text-slate-500">
              From
            </span>
            <input
              type="date"
              value={from}
              onChange={e => setFrom(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-2 block text-xs font-semibold text-slate-500">
              To
            </span>
            <input
              type="date"
              value={to}
              onChange={e => setTo(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
            />
          </label>
          <div className="rounded-xl bg-slate-50 px-4 py-3">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">
              Closing balance
            </p>
            <p className="mt-1 text-lg font-semibold text-[#10243f]">
              {money(totals.debit - totals.credit)}
            </p>
          </div>
        </div>
      </Card>
      <div className="stagger stat-grid mb-6 grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs text-slate-500">Debit</p>
          <p className="mt-2 text-2xl font-semibold">{money(totals.debit)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Credit</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-600">
            {money(totals.credit)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Entries</p>
          <p className="mt-2 text-2xl font-semibold">{entries.length}</p>
        </Card>
      </div>
      <Card className="overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-6 py-4">Date</th>
              <th className="px-4 py-4">Reference</th>
              <th className="px-4 py-4">Description</th>
              <th className="px-4 py-4 text-right">Debit</th>
              <th className="px-4 py-4 text-right">Credit</th>
              <th className="px-6 py-4 text-right">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {entries.map(entry => (
              <tr key={entry.id}>
                <td className="px-6 py-4 text-slate-500">
                  {dateLabel(entry.createdAt)}
                </td>
                <td className="px-4 py-4 font-medium">{entry.referenceType}</td>
                <td className="px-4 py-4 text-slate-500">
                  {entry.description || "—"}
                </td>
                <td className="px-4 py-4 text-right">{money(entry.debit)}</td>
                <td className="px-4 py-4 text-right text-emerald-600">
                  {money(entry.credit)}
                </td>
                <td className="px-6 py-4 text-right font-semibold">
                  {money(entry.balance)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!partyId && (
          <div className="p-6">
            <Empty
              title="Choose a party"
              copy="Select a customer or supplier above to view the full chronological statement."
            />
          </div>
        )}
        {partyId && !entries.length && (
          <div className="p-6">
            <Empty
              title="No ledger entries"
              copy="This party does not have any posted transactions yet."
            />
          </div>
        )}
      </Card>
    </>
  );
}

function FinancePage() {
  const { data: accounts = [], refetch: refetchAccounts } =
    trpc.accounts.list.useQuery();
  const { data: expenses = [], refetch } =
    trpc.finance.expenses.useQuery(undefined);
  const add = trpc.finance.addExpense.useMutation({
    onSuccess: () => {
      toast.success("Expense recorded");
      refetch();
    },
    onError: e => toast.error(e.message),
  });
  const createAccount = trpc.accounts.create.useMutation({
    onSuccess: () => {
      toast.success("Payment account created");
      setAccountName("");
      refetchAccounts();
    },
    onError: e => toast.error(e.message),
  });
  const [form, setForm] = useState({
    category: "Rent",
    description: "",
    amount: 0,
    accountId: 0,
  });
  const [accountName, setAccountName] = useState("");
  const [accountType, setAccountType] = useState<
    "cash" | "bank" | "mobile" | "card"
  >("cash");
  return (
    <>
      <SectionHeading
        eyebrow="Financial control"
        title="Expenses & accounts"
        copy="Record operational costs against a payment account so your profit picture stays honest."
        action={
          <ExportActions
            onExcel={() =>
              downloadCsv("expense-report.csv", [
                ["Category", "Date", "Amount"],
                ...expenses.map(row => [
                  row.category,
                  dateLabel(row.createdAt),
                  row.amount,
                ]),
              ])
            }
          />
        }
      />
      <div className="mb-6 grid gap-6 xl:grid-cols-[.8fr_1.2fr]">
        <Card className="p-6">
          <p className="font-semibold">Payment accounts</p>
          <p className="mt-1 text-xs text-slate-500">
            Create an account for cash, bank, mobile wallet, or card settlement.
          </p>
          <form
            className="mt-4 flex flex-col gap-3 sm:flex-row"
            onSubmit={e => {
              e.preventDefault();
              if (accountName.trim())
                createAccount.mutate({
                  name: accountName.trim(),
                  type: accountType,
                });
            }}
          >
            <Field
              label="Account name"
              value={accountName}
              onChange={setAccountName}
              placeholder="e.g. Main cash drawer"
            />
            <SelectField
              label="Type"
              value={accountType}
              onChange={v => setAccountType(v as typeof accountType)}
              options={[
                { value: "cash", label: "Cash" },
                { value: "bank", label: "Bank" },
                { value: "mobile", label: "Mobile wallet" },
                { value: "card", label: "Card" },
              ]}
            />
            <Button
              type="submit"
              disabled={createAccount.isPending || !accountName.trim()}
            >
              Add account
            </Button>
          </form>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {accounts.map(account => (
              <div
                key={account.id}
                className="rounded-xl bg-slate-50 px-4 py-3"
              >
                <p className="text-sm font-semibold text-[#10243f]">
                  {account.name}
                </p>
                <p className="mt-1 text-xs capitalize text-slate-500">
                  {account.type} · {money(account.balance)}
                </p>
              </div>
            ))}
            {!accounts.length && (
              <p className="text-xs text-slate-400">No payment accounts yet.</p>
            )}
          </div>
        </Card>
      </div>
      <div className="grid gap-6 xl:grid-cols-[.8fr_1.2fr]">
        <Card className="p-6">
          <p className="font-semibold">Record an expense</p>
          <form
            onSubmit={e => {
              e.preventDefault();
              if (!form.accountId || form.amount <= 0)
                return toast.error("Choose an account and enter an amount");
              add.mutate(form);
            }}
            className="mt-5 space-y-4"
          >
            <SelectField
              label="Category"
              value={form.category}
              onChange={v => setForm({ ...form, category: v })}
              options={[
                "Rent",
                "Salary",
                "Transport",
                "Electricity",
                "Maintenance",
                "Other",
              ].map(v => ({ value: v, label: v }))}
            />
            <Field
              label="Description"
              value={form.description}
              onChange={v => setForm({ ...form, description: v })}
            />
            <Field
              label="Amount"
              type="number"
              value={form.amount}
              onChange={v => setForm({ ...form, amount: Number(v) })}
            />
            <SelectField
              label="Payment account"
              value={form.accountId}
              onChange={v => setForm({ ...form, accountId: Number(v) })}
              options={accounts.map(account => ({
                value: account.id,
                label: `${account.name} · ${money(account.balance)}`,
              }))}
            />
            <Button type="submit">
              <WalletCards size={16} />
              Save expense
            </Button>
          </form>
        </Card>
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-6 py-5">
            <p className="font-semibold">Expense history</p>
            <p className="mt-1 text-xs text-slate-400">
              Recent operating costs
            </p>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-6 py-3">Category</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-6 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expenses.map(row => (
                <tr key={row.id}>
                  <td className="px-6 py-4">
                    <p className="font-medium">{row.category}</p>
                    <p className="mt-1 text-xs text-slate-400">
                      {row.description || "No description"}
                    </p>
                  </td>
                  <td className="px-4 py-4 text-slate-500">
                    {dateLabel(row.createdAt)}
                  </td>
                  <td className="px-6 py-4 text-right font-semibold text-rose-500">
                    -{money(row.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!expenses.length && (
            <div className="p-6">
              <Empty
                title="No expenses posted"
                copy="Your expense history will appear after the first entry."
              />
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

function ReportsPage() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState(today);
  const reportRange = { from: from || undefined, to: to || undefined };
  const { data } = trpc.reports.sales.useQuery(reportRange);
  const { data: purchaseReport } = trpc.reports.purchases.useQuery(reportRange);
  const { data: expenseReport } = trpc.reports.expenses.useQuery(reportRange);
  const { data: dashboard } = trpc.dashboard.summary.useQuery();
  const { data: dueReport } = trpc.reports.due.useQuery(reportRange);
  const { data: cashBook } = trpc.reports.cashBook.useQuery(reportRange);
  const { data: profitReport } = trpc.reports.profit.useQuery(reportRange);
  const { data: customers = [] } = trpc.customers.list.useQuery(undefined);
  const { data: suppliers = [] } = trpc.suppliers.list.useQuery(undefined);
  const exportCsv = () =>
    downloadCsv("management-report.csv", [
      ["Management summary"],
      ["Sales total", data?.total || 0],
      ["Collections", data?.paid || 0],
      ["Purchases", purchaseReport?.total || 0],
      ["Expenses", expenseReport?.total || 0],
      ["Customer due", dashboard?.customerDue || 0],
      ["Supplier payable", dashboard?.supplierPayable || 0],
      ["Stock value", dashboard?.stockValue || 0],
      ["Gross profit", dashboard?.grossProfit || 0],
      ["Cash balance", dashboard?.cashBalance || 0],
      [""],
      ["Sales detail"],
      ["Reference", "Date", "Total", "Paid", "Status"],
      ...(data?.rows || []).map(row => [
        row.invoiceNo,
        dateLabel(row.createdAt),
        row.total,
        row.paid,
        row.status,
      ]),
      [""],
      ["Purchase detail"],
      ["Reference", "Date", "Total", "Paid", "Status"],
      ...(purchaseReport?.rows || []).map(row => [
        row.billNo,
        dateLabel(row.createdAt),
        row.total,
        row.paid,
        row.status,
      ]),
      [""],
      ["Expense detail"],
      ["Category", "Date", "Amount"],
      ...(expenseReport?.rows || []).map(row => [
        row.category,
        dateLabel(row.createdAt),
        row.amount,
      ]),
      [""],
      ["Cash book detail"],
      ["Date", "Reference", "Party", "Amount"],
      ...(cashBook?.rows || []).map(row => [
        dateLabel(row.createdAt),
        row.reference || "",
        row.partyType,
        row.amount,
      ]),
      [""],
      ["Profit detail"],
      ["Invoice", "Date", "Revenue", "Cost", "Gross profit"],
      ...(profitReport?.rows || []).map(row => [
        row.invoiceNo,
        dateLabel(row.createdAt),
        row.revenue,
        row.cost,
        row.grossProfit,
      ]),
    ]);
  return (
    <>
      <SectionHeading
        eyebrow="Intelligence"
        title="Reports"
        copy="Turn every posting into a clear view of sales, cash flow, inventory, and performance."
        action={<ExportActions onExcel={exportCsv} />}
      />
      <Card className="mb-6 p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-end">
          <div>
            <label className="mb-2 block text-xs font-semibold text-slate-500">
              From
            </label>
            <input
              type="date"
              value={from}
              onChange={e => setFrom(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-2 block text-xs font-semibold text-slate-500">
              To
            </label>
            <input
              type="date"
              value={to}
              onChange={e => setTo(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setFrom(today);
                setTo(today);
              }}
            >
              Today
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                const d = new Date();
                d.setDate(d.getDate() - 6);
                setFrom(d.toISOString().slice(0, 10));
                setTo(today);
              }}
            >
              Week
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                const d = new Date();
                d.setDate(1);
                setFrom(d.toISOString().slice(0, 10));
                setTo(today);
              }}
            >
              Month
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                const d = new Date();
                d.setMonth(0, 1);
                setFrom(d.toISOString().slice(0, 10));
                setTo(today);
              }}
            >
              Year
            </Button>
            <Button
              variant="soft"
              onClick={() => {
                setFrom("");
                setTo(today);
              }}
            >
              <Filter size={15} />
              Reset filter
            </Button>
          </div>
          <div className="ml-auto text-right">
            <p className="text-xs text-slate-400">Filtered sales</p>
            <p className="text-xl font-semibold">{money(data?.total)}</p>
          </div>
        </div>
      </Card>
      <div className="stagger stat-grid mb-6 grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs text-slate-500">Invoices</p>
          <p className="mt-2 text-2xl font-semibold">
            {data?.rows.length || 0}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Collected</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-600">
            {money(data?.paid)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Outstanding</p>
          <p className="mt-2 text-2xl font-semibold text-rose-500">
            {money(Number(data?.total || 0) - Number(data?.paid || 0))}
          </p>
        </Card>
      </div>
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs text-slate-500">Cash book balance</p>
          <p className="mt-2 text-2xl font-semibold text-[#10243f]">
            {money(dashboard?.cashBalance)}
          </p>
          <p className="mt-1 text-xs text-slate-400">Cash account total</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Gross profit</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-600">
            {money(dashboard?.grossProfit)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Cost-based posted sales margin
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Inventory value</p>
          <p className="mt-2 text-2xl font-semibold">
            {money(dashboard?.stockValue)}
          </p>
          <p className="mt-1 text-xs text-slate-400">At purchase cost</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Customer due</p>
          <p className="mt-2 text-2xl font-semibold text-rose-500">
            {money(dashboard?.customerDue)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Outstanding across customer ledgers
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Supplier payable</p>
          <p className="mt-2 text-2xl font-semibold text-amber-600">
            {money(dashboard?.supplierPayable)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Outstanding across supplier ledgers
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Purchase total</p>
          <p className="mt-2 text-2xl font-semibold">
            {money(purchaseReport?.total)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {purchaseReport?.rows.length || 0} bills in range
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Operating expenses</p>
          <p className="mt-2 text-2xl font-semibold text-rose-500">
            {money(expenseReport?.total)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {expenseReport?.rows.length || 0} entries in range
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500">Net movement</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-600">
            {money(
              Number(data?.total || 0) -
                Number(purchaseReport?.total || 0) -
                Number(expenseReport?.total || 0)
            )}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Revenue less purchases and expenses
          </p>
        </Card>
      </div>
      <div className="mb-6 grid gap-6 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-6 py-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="font-semibold">Cash book</p>
                <p className="mt-1 text-xs text-slate-400">
                  Money received and paid through linked accounts
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => window.print()}>
                  <Printer size={14} />
                  Print / PDF
                </Button>
                <Button
                  variant="ghost"
                  onClick={() =>
                    downloadCsv("cash-book-report.csv", [
                      ["Date", "Reference", "Party", "Amount"],
                      ...(cashBook?.rows || []).map(row => [
                        dateLabel(row.createdAt),
                        row.reference || "",
                        row.partyType,
                        row.amount,
                      ]),
                    ])
                  }
                >
                  <Download size={14} />
                  Excel
                </Button>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 p-5">
            <div className="rounded-xl bg-emerald-50 p-4">
              <p className="text-xs text-slate-500">Cash in</p>
              <p className="mt-1 text-xl font-semibold text-emerald-600">
                {money(cashBook?.totalIn)}
              </p>
            </div>
            <div className="rounded-xl bg-rose-50 p-4">
              <p className="text-xs text-slate-500">Cash out</p>
              <p className="mt-1 text-xl font-semibold text-rose-500">
                {money(cashBook?.totalOut)}
              </p>
            </div>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3">Date</th>
                <th className="px-3 py-3">Reference</th>
                <th className="px-5 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(cashBook?.rows || []).slice(0, 6).map(row => (
                <tr key={row.id}>
                  <td className="px-5 py-3 text-slate-500">
                    {dateLabel(row.createdAt)}
                  </td>
                  <td className="px-3 py-3">
                    {row.reference || row.partyType}
                  </td>
                  <td className="px-5 py-3 text-right font-semibold">
                    {money(row.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!cashBook?.rows.length && (
            <p className="p-5 text-sm text-slate-400">
              No cash movements in this range.
            </p>
          )}
        </Card>
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-6 py-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="font-semibold">Profit report</p>
                <p className="mt-1 text-xs text-slate-400">
                  Revenue, cost and gross profit by invoice
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => window.print()}>
                  <Printer size={14} />
                  Print / PDF
                </Button>
                <Button
                  variant="ghost"
                  onClick={() =>
                    downloadCsv("profit-report.csv", [
                      ["Invoice", "Date", "Revenue", "Cost", "Gross profit"],
                      ...(profitReport?.rows || []).map(row => [
                        row.invoiceNo,
                        dateLabel(row.createdAt),
                        row.revenue,
                        row.cost,
                        row.grossProfit,
                      ]),
                    ])
                  }
                >
                  <Download size={14} />
                  Excel
                </Button>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 p-5">
            <div>
              <p className="text-xs text-slate-500">Revenue</p>
              <p className="mt-1 font-semibold">
                {money(profitReport?.revenue)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Cost</p>
              <p className="mt-1 font-semibold">{money(profitReport?.cost)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Gross profit</p>
              <p className="mt-1 font-semibold text-emerald-600">
                {money(profitReport?.grossProfit)}
              </p>
            </div>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3">Invoice</th>
                <th className="px-3 py-3">Date</th>
                <th className="px-5 py-3 text-right">Gross profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(profitReport?.rows || []).slice(0, 6).map(row => (
                <tr key={row.invoiceNo}>
                  <td className="px-5 py-3 font-medium">{row.invoiceNo}</td>
                  <td className="px-3 py-3 text-slate-500">
                    {dateLabel(row.createdAt)}
                  </td>
                  <td className="px-5 py-3 text-right font-semibold text-emerald-600">
                    {money(row.grossProfit)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!profitReport?.rows.length && (
            <p className="p-5 text-sm text-slate-400">
              No profit rows in this range.
            </p>
          )}
        </Card>
      </div>
      <Card className="mb-6 overflow-hidden">
        <div className="border-b border-slate-100 px-6 py-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="font-semibold">Due & payables</p>
              <p className="mt-1 text-xs text-slate-400">
                Party-level outstanding balances for follow-up
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => window.print()}>
                <Printer size={14} />
                Print / PDF
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  downloadCsv("due-payables-report.csv", [
                    ["Party type", "Party ID", "Due"],
                    ...(dueReport?.customers || []).map(row => [
                      "Customer",
                      row.partyId,
                      row.due,
                    ]),
                    ...(dueReport?.suppliers || []).map(row => [
                      "Supplier",
                      row.partyId,
                      row.due,
                    ]),
                  ])
                }
              >
                <Download size={14} />
                Excel
              </Button>
            </div>
          </div>
        </div>
        <div className="grid gap-6 p-6 md:grid-cols-2">
          <div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Customer due
            </p>
            {(dueReport?.customers || []).map(row => (
              <div
                key={`customer-${row.partyId}`}
                className="flex items-center justify-between border-b border-slate-100 py-3 text-sm"
              >
                <span>
                  {customers.find(p => p.id === row.partyId)?.name ||
                    `Customer #${row.partyId}`}
                </span>
                <span className="font-semibold text-rose-500">
                  {money(row.due)}
                </span>
              </div>
            ))}
            {!dueReport?.customers.length && (
              <p className="text-sm text-slate-400">No customer balances.</p>
            )}
          </div>
          <div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Supplier payable
            </p>
            {(dueReport?.suppliers || []).map(row => (
              <div
                key={`supplier-${row.partyId}`}
                className="flex items-center justify-between border-b border-slate-100 py-3 text-sm"
              >
                <span>
                  {suppliers.find(p => p.id === row.partyId)?.name ||
                    `Supplier #${row.partyId}`}
                </span>
                <span className="font-semibold text-amber-600">
                  {money(row.due)}
                </span>
              </div>
            ))}
            {!dueReport?.suppliers.length && (
              <p className="text-sm text-slate-400">No supplier balances.</p>
            )}
          </div>
        </div>
      </Card>
      <Card className="overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-6 py-4">Invoice</th>
              <th className="px-4 py-4">Date</th>
              <th className="px-4 py-4">Total</th>
              <th className="px-4 py-4">Paid</th>
              <th className="px-6 py-4 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.rows.map(row => (
              <tr key={row.id}>
                <td className="px-6 py-4 font-semibold">{row.invoiceNo}</td>
                <td className="px-4 py-4 text-slate-500">
                  {dateLabel(row.createdAt)}
                </td>
                <td className="px-4 py-4 font-semibold">{money(row.total)}</td>
                <td className="px-4 py-4 text-emerald-600">
                  {money(row.paid)}
                </td>
                <td className="px-6 py-4 text-right">
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] capitalize">
                    {row.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data?.rows.length && (
          <div className="p-6">
            <Empty
              title="No sales for this range"
              copy="Adjust the date filter or post a new invoice to see report data."
            />
          </div>
        )}
      </Card>
    </>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#10243f]/30 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-xl font-semibold text-[#10243f]">{title}</h2>
          <button
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-50"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
function Field({
  label,
  value,
  onChange,
  type = "text",
  required = false,
  placeholder,
  onKeyDown,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-semibold text-slate-500">
        {label}
      </span>
      <input
        required={required}
        placeholder={placeholder}
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none transition focus:border-[#ef8354] focus:ring-4 focus:ring-orange-100"
      />
    </label>
  );
}
function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  options: { value: string | number; label: string }[];
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-semibold text-slate-500">
        {label}
      </span>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
      >
        <option value="">Select {label.toLowerCase()}</option>
        {options.map(option => (
          <option key={String(option.value)} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
type ExportValue = string | number | null | undefined;
// Amounts arrive from MySQL as strings like "1250.00"; store them as numbers
// so the sheet can add them up. Values with a leading zero (phones) stay text.
const toCell = (value: ExportValue) =>
  typeof value === "string" && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(value)
    ? Number(value)
    : value;
function downloadExcel(filename: string, rows: ExportValue[][]) {
  const bytes = createReportWorkbook(rows.map(row => row.map(toCell)));
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function downloadCsv(filename: string, rows: ExportValue[][]) {
  downloadExcel(filename.replace(/\.csv$/i, ".xlsx"), rows);
}

function RemindersPage() {
  const { data: customers = [] } = trpc.customers.list.useQuery(undefined);
  const { data: reminders = [], refetch } =
    trpc.reminders.list.useQuery(undefined);
  const { data: providerSettings = [] } = trpc.reminders.settings.useQuery();
  const [customerId, setCustomerId] = useState(0);
  const [amount, setAmount] = useState(0);
  const [optIn, setOptIn] = useState(false);
  const [channel, setChannel] = useState<"whatsapp" | "sms">("whatsapp");
  const [providerName, setProviderName] = useState("");
  const [apiBaseUrl, setApiBaseUrl] = useState("");
  const [senderId, setSenderId] = useState("");
  const [enabled, setEnabled] = useState<"yes" | "no">("no");
  const [providerMessage, setProviderMessage] = useState(
    "প্রিয় {{customerName}}, আপনার {{amount}} টাকা বাকি আছে। অনুগ্রহ করে Motive Ledger-এর সাথে যোগাযোগ করুন।"
  );
  const [message, setMessage] = useState(
    "প্রিয় {{customerName}}, আপনার {{amount}} টাকা বাকি আছে। অনুগ্রহ করে Motive Ledger-এর সাথে যোগাযোগ করুন।"
  );
  const queue = trpc.reminders.queueManual.useMutation({
    onSuccess: result => {
      toast.success(result.message);
      refetch();
    },
    onError: error => toast.error(error.message),
  });
  const saveProvider = trpc.reminders.updateSettings.useMutation({
    onSuccess: () => toast.success(`${channel} provider settings saved`),
    onError: error => toast.error(error.message),
  });
  useEffect(() => {
    const config = providerSettings.find(item => item.channel === channel);
    setProviderName(config?.providerName || "");
    setApiBaseUrl(config?.apiBaseUrl || "");
    setSenderId(config?.senderId || "");
    setEnabled(config?.enabled || "no");
    setProviderMessage(
      config?.messageTemplate ||
        "প্রিয় {{customerName}}, আপনার {{amount}} টাকা বাকি আছে। অনুগ্রহ করে Motive Ledger-এর সাথে যোগাযোগ করুন।"
    );
  }, [channel, providerSettings]);
  const selected = customers.find(customer => customer.id === customerId);
  const renderedMessage = message
    .replace("{{customerName}}", selected?.name || "ক্রেতা")
    .replace("{{amount}}", money(amount));
  return (
    <>
      <SectionHeading
        eyebrow="Customer care"
        title="Due reminders"
        copy="Create a manual reminder now, keep a delivery history, and configure WhatsApp/SMS providers when you have credentials."
        action={
          <Button
            variant="ghost"
            onClick={() =>
              navigator.clipboard
                ?.writeText(renderedMessage)
                .then(() => toast.success("Message copied for WhatsApp/SMS"))
            }
          >
            <FileDown size={15} />
            Copy current message
          </Button>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1.1fr_.9fr]">
        <Card className="p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Customer"
              value={customerId}
              onChange={v => setCustomerId(Number(v))}
              options={customers.map(customer => ({
                value: customer.id,
                label: `${customer.name} · ${customer.phone || "no phone"}`,
              }))}
            />
            <Field
              label="Due amount"
              type="number"
              value={amount}
              onChange={v => setAmount(Number(v))}
            />
            <label className="sm:col-span-2">
              <span className="mb-2 block text-xs font-semibold text-slate-500">
                Message template
              </span>
              <textarea
                value={message}
                onChange={e => setMessage(e.target.value)}
                rows={4}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
              />
            </label>
            <label className="sm:col-span-2 flex items-start gap-3 rounded-xl border border-orange-100 bg-orange-50/50 p-4 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={optIn}
                onChange={e => setOptIn(e.target.checked)}
                className="mt-1 accent-[#ef8354]"
              />
              <span>
                I confirm the customer has opted in to receive this due reminder
                by WhatsApp/SMS or manual copy.
              </span>
            </label>
            <div className="sm:col-span-2 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Preview
              </p>
              <p className="mt-2 leading-6">{renderedMessage}</p>
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <Button
                onClick={() =>
                  customerId > 0 &&
                  amount > 0 &&
                  queue.mutate({
                    customerId,
                    amount,
                    message: renderedMessage,
                    optIn,
                  })
                }
                disabled={
                  queue.isPending || customerId === 0 || amount <= 0 || !optIn
                }
              >
                {queue.isPending ? "Saving…" : "Save manual reminder"}
              </Button>
            </div>
          </div>
        </Card>
        <div className="space-y-6">
          <Card className="p-6">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#ef8354]">
              Provider readiness
            </p>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              No provider is called automatically until an API configuration is
              supplied. This keeps manual fallback safe and auditable.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <SelectField
                label="Channel"
                value={channel}
                onChange={v => setChannel(v as "whatsapp" | "sms")}
                options={[
                  { value: "whatsapp", label: "WhatsApp" },
                  { value: "sms", label: "SMS" },
                ]}
              />
              <Field
                label="Provider name"
                value={providerName}
                onChange={setProviderName}
                placeholder="e.g. Twilio / Meta Cloud"
              />
              <Field
                label="API base URL"
                value={apiBaseUrl}
                onChange={setApiBaseUrl}
                placeholder="https://provider.example/api"
              />
              <Field
                label="Sender ID / number"
                value={senderId}
                onChange={setSenderId}
                placeholder="Sender identity"
              />
              <label className="sm:col-span-2 flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={enabled === "yes"}
                  onChange={e => setEnabled(e.target.checked ? "yes" : "no")}
                  className="accent-[#ef8354]"
                />
                Enable provider only after credentials are configured.
              </label>
              <label className="sm:col-span-2">
                <span className="mb-2 block text-xs font-semibold text-slate-500">
                  Provider message template
                </span>
                <textarea
                  value={providerMessage}
                  onChange={e => setProviderMessage(e.target.value)}
                  rows={3}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <Button
                onClick={() =>
                  saveProvider.mutate({
                    channel,
                    providerName,
                    apiBaseUrl,
                    senderId,
                    messageTemplate: providerMessage,
                    enabled,
                  })
                }
                disabled={saveProvider.isPending}
              >
                {saveProvider.isPending ? "Saving…" : "Save provider settings"}
              </Button>
            </div>
            <div className="mt-4 space-y-3">
              {["whatsapp", "sms"].map(channel => {
                const config = providerSettings.find(
                  item => item.channel === channel
                );
                return (
                  <div
                    key={channel}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-semibold capitalize text-[#10243f]">
                        {channel}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        {config?.providerName || "Not configured"}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${config?.enabled === "yes" ? "bg-emerald-50 text-emerald-600" : "bg-slate-200 text-slate-500"}`}
                    >
                      {config?.enabled === "yes"
                        ? "Enabled"
                        : "Manual fallback"}
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 px-6 py-4">
              <p className="font-semibold text-[#10243f]">Delivery history</p>
            </div>
            <div className="divide-y divide-slate-100">
              {reminders.slice(0, 6).map(reminder => (
                <div key={reminder.id} className="px-6 py-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold">
                      {customers.find(
                        customer => customer.id === reminder.customerId
                      )?.name || `Customer #${reminder.customerId}`}
                    </p>
                    <span className="rounded-full bg-orange-50 px-2 py-1 text-[10px] font-semibold capitalize text-[#d85f32]">
                      {reminder.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {reminder.channel} · {money(reminder.amount)} ·{" "}
                    {dateLabel(reminder.createdAt)}
                  </p>
                </div>
              ))}
              {!reminders.length && (
                <div className="p-5">
                  <Empty
                    title="No reminders sent yet"
                    copy="Reminders you copy or send to customers with a due will be listed here."
                  />
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

function CustomerDuePage() {
  const {
    data: aging = [],
    isLoading,
    error,
  } = trpc.reports.customerDueAging.useQuery();
  const { data: customers = [] } = trpc.customers.list.useQuery(undefined);
  const [bucket, setBucket] = useState<
    "all" | "0-30" | "31-60" | "61-90" | "90+"
  >("all");
  const visible =
    bucket === "all" ? aging : aging.filter(row => row.bucket === bucket);
  const totalDue = visible.reduce((sum, row) => sum + row.due, 0);
  const byBucket = ["0-30", "31-60", "61-90", "90+"] as const;
  const copyReminder = (partyId: number, amount: number) => {
    const customer = customers.find(item => item.id === partyId);
    const message = `প্রিয় ${customer?.name || `Customer #${partyId}`}, আপনার ${money(amount)} টাকা বাকি আছে। অনুগ্রহ করে দোকানের সাথে যোগাযোগ করুন।`;
    navigator.clipboard
      ?.writeText(message)
      .then(() => toast.success("Reminder copied for WhatsApp/SMS"))
      .catch(() => window.prompt("Copy this reminder", message));
  };
  const exportDue = () =>
    downloadExcel("customer-due-aging.xlsx", [
      [
        "Customer",
        "Phone",
        "Invoice references",
        "Age bucket",
        "Age days",
        "Due",
      ],
      ...visible.map(row => {
        const customer = customers.find(item => item.id === row.partyId);
        return [
          customer?.name || `Customer #${row.partyId}`,
          customer?.phone || "",
          row.references.join(" | "),
          row.bucket,
          row.ageDays,
          row.due,
        ];
      }),
    ]);
  return (
    <>
      <SectionHeading
        eyebrow="Collections"
        title="Customer due dashboard"
        copy="Prioritize outstanding customer balances by age, review the source ledger, and prepare a manual reminder without leaving the workspace."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={exportDue}>
              <Download size={15} />
              Export Excel
            </Button>
            <Button variant="ghost" onClick={() => window.print()}>
              <Printer size={15} />
              Print / PDF
            </Button>
          </div>
        }
      />
      <div className="stagger stat-grid grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Card className="p-5">
          <p className="text-xs text-slate-500">Total visible due</p>
          <p className="mt-2 text-2xl font-semibold text-rose-600">
            {money(totalDue)}
          </p>
        </Card>
        {byBucket.map(item => (
          <Card key={item} className="p-5">
            <p className="text-xs text-slate-500">{item} days</p>
            <p className="mt-2 text-2xl font-semibold text-[#10243f]">
              {money(
                aging
                  .filter(row => row.bucket === item)
                  .reduce((sum, row) => sum + row.due, 0)
              )}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {aging.filter(row => row.bucket === item).length} customers
            </p>
          </Card>
        ))}
      </div>
      <Card className="mt-6 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-[#10243f]">
              Outstanding customers
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Only positive balances are shown; age is based on the oldest
              customer ledger entry.
            </p>
          </div>
          <SelectField
            label="Age filter"
            value={bucket}
            onChange={value => setBucket(value as typeof bucket)}
            options={[
              { value: "all", label: "All age buckets" },
              ...byBucket.map(value => ({ value, label: `${value} days` })),
            ]}
          />
        </div>
      </Card>
      <Card className="mt-6 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-6 py-4">Customer</th>
                <th className="px-4 py-4">Invoice refs</th>
                <th className="px-4 py-4">Oldest entry</th>
                <th className="px-4 py-4">Age</th>
                <th className="px-4 py-4">Due</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <SkeletonRows columns={6} />
              ) : error ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-rose-500">
                    Unable to load customer due balances.
                  </td>
                </tr>
              ) : (
                visible.map(row => {
                  const customer = customers.find(
                    item => item.id === row.partyId
                  );
                  return (
                    <tr key={row.partyId}>
                      <td className="px-6 py-4">
                        <p className="font-semibold text-[#10243f]">
                          {customer?.name || `Customer #${row.partyId}`}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          {customer?.phone || "No phone saved"}
                        </p>
                      </td>
                      <td className="max-w-[220px] px-4 py-4">
                        <div className="flex flex-wrap gap-1">
                          {row.references.length ? (
                            row.references.slice(0, 3).map(reference => (
                              <span
                                key={reference}
                                className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-medium text-slate-600"
                              >
                                {reference}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-slate-400">
                              No reference
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4 text-slate-500">
                        {dateLabel(row.oldestAt)}
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${row.bucket === "90+" ? "bg-rose-50 text-rose-600" : row.bucket === "61-90" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}`}
                        >
                          {row.ageDays} days
                        </span>
                      </td>
                      <td className="px-4 py-4 font-semibold text-rose-600">
                        {money(row.due)}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="ghost"
                            onClick={() => {
                              navigateTo(`/history/customer/${row.partyId}`);
                            }}
                          >
                            <ReceiptText size={14} />
                            History
                          </Button>
                          <Button
                            variant="soft"
                            onClick={() => copyReminder(row.partyId, row.due)}
                          >
                            <Download size={14} />
                            Copy reminder
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          {!isLoading && !error && !visible.length && (
            <div className="p-8">
              <Empty
                title="No customer due"
                copy="Outstanding customer balances will appear here after credit sales are posted."
              />
            </div>
          )}
        </div>
      </Card>
    </>
  );
}

function DailyClosingPage() {
  const [date, setDate] = useState(today);
  const {
    data: closing,
    isLoading,
    error,
  } = trpc.reports.dailyClosing.useQuery({ date });
  const { data: history = [] } = trpc.reports.dailyClosingHistory.useQuery();
  const [countedCash, setCountedCash] = useState(0);
  const [notes, setNotes] = useState("");
  const utils = trpc.useUtils();
  const save = trpc.reports.saveDailyClosing.useMutation({
    onSuccess: () => {
      toast.success("Daily closing saved");
      utils.reports.dailyClosingHistory.invalidate();
    },
    onError: e => toast.error(e.message),
  });
  useEffect(() => {
    setCountedCash(Number(closing?.expectedNet || 0));
    setNotes("");
  }, [date, closing?.expectedNet]);
  const variance = Number(
    (countedCash - Number(closing?.expectedNet || 0)).toFixed(2)
  );
  const exportClosing = () =>
    downloadExcel("daily-closing-" + date + ".xlsx", [
      ["Daily closing", date],
      ["Gross sales", closing?.grossSales || 0],
      ["Refunds", closing?.refunds || 0],
      ["Net sales", closing?.netSales || 0],
      ["Collections", closing?.collections || 0],
      ["Purchases paid", closing?.purchasesPaid || 0],
      ["Expenses", closing?.expenses || 0],
      ["Total out", closing?.totalOut || 0],
      ["Expected net", closing?.expectedNet || 0],
      ["Counted closing amount", countedCash],
      ["Variance", variance],
      [],
      ["Payment method", "Net amount"],
      ...(closing?.channels || []).map(row => [row.method, row.amount]),
    ]);
  return (
    <>
      <SectionHeading
        eyebrow="End of day"
        title="Daily closing"
        copy="Reconcile posted sales, collections, supplier payments, expenses, and counted closing cash before ending the business day."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={exportClosing}>
              <Download size={15} />
              Export Excel
            </Button>
            <Button variant="ghost" onClick={() => window.print()}>
              <Printer size={15} />
              Print / PDF
            </Button>
          </div>
        }
      />
      <Card className="mb-6 p-5">
        <label className="block max-w-xs">
          <span className="mb-2 block text-xs font-semibold text-slate-500">
            Business date
          </span>
          <input
            type="date"
            value={date}
            onChange={event => setDate(event.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
          />
        </label>
      </Card>
      {error ? (
        <Card className="p-8">
          <p className="font-semibold text-rose-600">
            Daily closing unavailable
          </p>
          <p className="mt-2 text-sm text-slate-500">
            The reconciliation data could not be loaded for this date.
          </p>
        </Card>
      ) : (
        <div>
          <div className="stagger stat-grid grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card className="p-5">
              <p className="text-xs text-slate-500">Gross sales</p>
              <p className="mt-2 text-2xl font-semibold">
                {isLoading ? "—" : money(closing?.grossSales)}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                {closing?.salesCount || 0} posted invoices
              </p>
            </Card>
            <Card className="p-5">
              <p className="text-xs text-slate-500">Refunds</p>
              <p className="mt-2 text-2xl font-semibold text-rose-600">
                {money(closing?.refunds)}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                {closing?.refundCount || 0} returned invoices
              </p>
            </Card>
            <Card className="p-5">
              <p className="text-xs text-slate-500">Collections</p>
              <p className="mt-2 text-2xl font-semibold text-emerald-600">
                {money(closing?.collections)}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                Customer payments received
              </p>
            </Card>
            <Card className="p-5">
              <p className="text-xs text-slate-500">Total out</p>
              <p className="mt-2 text-2xl font-semibold text-amber-600">
                {money(closing?.totalOut)}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                Purchases + expenses
              </p>
            </Card>
            <Card className="p-5">
              <p className="text-xs text-slate-500">Expected net</p>
              <p className="mt-2 text-2xl font-semibold text-[#10243f]">
                {money(closing?.expectedNet)}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                Collections − outflows
              </p>
            </Card>
          </div>
          <div className="mt-6 grid gap-6 xl:grid-cols-[1.05fr_.95fr]">
            <Card className="p-6">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-semibold text-[#10243f]">
                    Payment-channel movement
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Customer inflows less supplier/expense outflows by recorded
                    method.
                  </p>
                </div>
                <CircleDollarSign size={19} className="text-[#ef8354]" />
              </div>
              <div className="mt-5 space-y-3">
                {closing?.channels?.map(row => (
                  <div
                    key={row.method}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3"
                  >
                    <span className="text-sm font-medium text-[#10243f]">
                      {row.method}
                    </span>
                    <span
                      className={
                        row.amount >= 0
                          ? "font-semibold text-emerald-600"
                          : "font-semibold text-rose-600"
                      }
                    >
                      {money(row.amount)}
                    </span>
                  </div>
                ))}
                {!closing?.channels?.length && (
                  <p className="text-sm text-slate-400">
                    No payment movement recorded for this date.
                  </p>
                )}
              </div>
            </Card>
            <Card className="p-6">
              <p className="font-semibold text-[#10243f]">Close this day</p>
              <p className="mt-1 text-xs leading-5 text-slate-400">
                Enter the counted closing amount. Variance is compared with the
                posted net movement and is saved for audit.
              </p>
              <div className="mt-5 space-y-4">
                <label className="block">
                  <span className="mb-2 block text-xs font-semibold text-slate-500">
                    Counted closing amount
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={countedCash}
                    onChange={event =>
                      setCountedCash(Number(event.target.value))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-right text-lg font-semibold outline-none focus:border-[#ef8354]"
                  />
                </label>
                <div
                  className={
                    variance === 0
                      ? "rounded-xl bg-emerald-50 p-4 text-emerald-700"
                      : "rounded-xl bg-amber-50 p-4 text-amber-700"
                  }
                >
                  <div className="flex justify-between text-sm">
                    <span>Variance</span>
                    <strong>{money(variance)}</strong>
                  </div>
                </div>
                <label className="block">
                  <span className="mb-2 block text-xs font-semibold text-slate-500">
                    Closing notes
                  </span>
                  <textarea
                    value={notes}
                    onChange={event => setNotes(event.target.value)}
                    rows={3}
                    placeholder="Optional note for the owner"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
                  />
                </label>
                <Button
                  onClick={() =>
                    closing &&
                    save.mutate({
                      date,
                      grossSales: Number(closing.grossSales),
                      refunds: Number(closing.refunds),
                      netSales: Number(closing.netSales),
                      collections: Number(closing.collections),
                      totalOut: Number(closing.totalOut),
                      expectedNet: Number(closing.expectedNet),
                      countedCash,
                      variance,
                      notes,
                    })
                  }
                  disabled={!closing || save.isPending}
                >
                  {save.isPending ? "Saving closing…" : "Save daily closing"}
                </Button>
              </div>
            </Card>
          </div>
          <Card className="mt-6 overflow-hidden">
            <div className="border-b border-slate-100 px-6 py-5">
              <p className="font-semibold text-[#10243f]">Recent closings</p>
              <p className="mt-1 text-xs text-slate-400">
                One saved closing per business date; saving again updates that
                date.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-6 py-3">Date</th>
                    <th className="px-4 py-3">Expected</th>
                    <th className="px-4 py-3">Counted</th>
                    <th className="px-4 py-3">Variance</th>
                    <th className="px-6 py-3">Closed at</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map(row => (
                    <tr key={row.id}>
                      <td className="px-6 py-3 font-semibold">
                        {row.businessDate}
                      </td>
                      <td className="px-4 py-3">{money(row.expectedNet)}</td>
                      <td className="px-4 py-3">{money(row.countedCash)}</td>
                      <td
                        className={
                          Number(row.variance) === 0
                            ? "px-4 py-3 font-semibold text-emerald-600"
                            : "px-4 py-3 font-semibold text-amber-600"
                        }
                      >
                        {money(row.variance)}
                      </td>
                      <td className="px-6 py-3 text-slate-500">
                        {dateLabel(row.closedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!history.length && (
                <div className="p-5">
                  <Empty
                    title="No day closed yet"
                    copy="Save a closing at the end of the day and it will appear here for later checks."
                  />
                </div>
              )}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}

function BarcodeSalePage() {
  const [barcode, setBarcode] = useState("");
  const [submitted, setSubmitted] = useState("");
  const { data: product, isFetching } = trpc.catalog.lookupBarcode.useQuery(
    { barcode: submitted },
    { enabled: submitted.length >= 3 }
  );
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      const value = barcode.trim();
      if (value.length >= 3) setSubmitted(value);
      else toast.error("Scan or enter a valid barcode");
    }
  };
  return (
    <>
      <SectionHeading
        eyebrow="Counter tools"
        title="Barcode quick sale"
        copy="Keep this field focused and use any keyboard-wedge USB/Bluetooth scanner. The scanner's Enter suffix submits the lookup automatically."
        action={
          <Button
            variant="ghost"
            onClick={() => {
              setBarcode("");
              setSubmitted("");
            }}
          >
            <X size={15} />
            Clear scan
          </Button>
        }
      />
      <Card className="p-6">
        <div className="flex items-end gap-3">
          <label className="flex-1">
            <span className="mb-2 block text-xs font-semibold text-slate-500">
              Scan barcode
            </span>
            <input
              autoFocus
              value={barcode}
              onChange={e => setBarcode(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Scan or type barcode, then press Enter"
              className="w-full rounded-xl border-2 border-[#ef8354]/30 bg-orange-50/30 px-4 py-3 text-sm font-mono outline-none focus:border-[#ef8354] focus:ring-4 focus:ring-orange-100"
            />
          </label>
          <Button
            onClick={() => {
              const value = barcode.trim();
              if (value.length >= 3) setSubmitted(value);
            }}
            disabled={isFetching}
          >
            Lookup
          </Button>
        </div>
        <div className="mt-6">
          {isFetching && (
            <p className="text-sm text-slate-500">Looking up barcode…</p>
          )}
          {submitted && !isFetching && !product && (
            <Empty
              title="No matching product"
              copy={`No active catalog item was found for barcode ${submitted}. Add it from Products before selling.`}
            />
          )}
          {product && (
            <Card className="border-orange-100 bg-orange-50/40 p-5">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                  <p className="text-xs font-mono text-[#d85f32]">
                    {product.barcode}
                  </p>
                  <h2 className="mt-2 text-xl font-semibold text-[#10243f]">
                    {product.name}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    SKU {product.sku} · {product.stockQty} {product.unit}{" "}
                    available
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs text-slate-500">Selling price</p>
                  <p className="mt-1 text-2xl font-semibold text-[#10243f]">
                    {money(product.sellingPrice)}
                  </p>
                  <Button
                    onClick={() => {
                      navigateTo(`/sales?productId=${product.id}`);
                    }}
                  >
                    Add to Sales cart
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
      </Card>
    </>
  );
}

function PrintTemplatesPage() {
  const { data: shop } = trpc.settings.get.useQuery();
  const { data: sales = [] } = trpc.sales.list.useQuery(undefined);
  const [saleId, setSaleId] = useState(0);
  const { data: live } = trpc.sales.detail.useQuery(
    { id: saleId },
    { enabled: saleId > 0 }
  );
  const [width, setWidth] = useState<"58mm" | "80mm">("80mm");
  const sampleSale: PrintSale = {
    invoiceNo: "PREVIEW-001",
    createdAt: new Date(),
    customerName: "Demo Customer",
    customerPhone: "01700000002",
    items: [
      {
        name: "Premium Oil Filter",
        quantity: 1,
        unitPrice: 550,
        lineTotal: 550,
      },
      {
        name: "LED Headlight Kit",
        quantity: 1,
        unitPrice: 1800,
        lineTotal: 1800,
      },
    ],
    subtotal: 2350,
    discount: 0,
    taxRate: Number(shop?.defaultTaxRate || 0),
    taxAmount: Number(shop?.defaultTaxRate || 0) * 23.5,
    taxMode: (shop?.taxMode || "exclusive") as "exclusive" | "inclusive",
    total: 2350 + Number(shop?.defaultTaxRate || 0) * 23.5,
    paid: 1500,
  };
  const liveSale: PrintSale | null = live
    ? {
        invoiceNo: live.sale.invoiceNo,
        createdAt: live.sale.createdAt,
        customerName: live.customer?.name,
        customerPhone: live.customer?.phone,
        items: live.items,
        subtotal: Number(live.sale.subtotal),
        discount: Number(live.sale.discount),
        taxRate: Number(live.sale.taxRate),
        taxAmount: Number(live.sale.taxAmount),
        taxMode: live.sale.taxMode,
        total: Number(live.sale.total),
        paid: Number(live.sale.paid),
      }
    : null;
  const sale = liveSale || sampleSale;
  const exportInvoiceExcel = () =>
    downloadExcel(`${sale.invoiceNo}-invoice.xlsx`, [
      ["Invoice", sale.invoiceNo],
      ["Date", dateLabel(sale.createdAt)],
      ["Customer", sale.customerName || "Walk-in customer"],
      ["Phone", sale.customerPhone || ""],
      [],
      ["Item", "Quantity", "Unit price", "Line total"],
      ...sale.items.map(item => [
        item.name,
        item.quantity,
        item.unitPrice,
        item.lineTotal,
      ]),
      [],
      ["Subtotal", sale.subtotal],
      ["Discount", sale.discount],
      ["Tax rate", `${sale.taxRate}%`],
      ["Tax mode", sale.taxMode],
      ["Tax amount", sale.taxAmount],
      ["Total", sale.total],
      ["Paid", sale.paid],
      ["Due", sale.total - sale.paid],
    ]);
  const printShop = {
    shopName:
      live?.shop?.shopName || shop?.shopName || "Motive Ledger Auto Operations",
    address: live?.shop?.address || shop?.address,
    phone: live?.shop?.phone || shop?.phone,
    logoUrl: live?.shop?.logoUrl || shop?.logoUrl,
    vatNumber: live?.shop?.vatNumber || shop?.vatNumber,
    copyrightFooter: live?.shop?.copyrightFooter || shop?.copyrightFooter,
    invoiceLanguage: (live?.shop?.invoiceLanguage ||
      shop?.invoiceLanguage ||
      "bn") as "bn" | "en",
  };
  return (
    <>
      <SectionHeading
        eyebrow="Print studio"
        title="Invoices & POS receipts"
        copy="Select a posted invoice for live printing, or use the demo preview while setting up the shop."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => window.print()}>
              <Printer size={15} />
              PDF / Print
            </Button>
            <Button variant="ghost" onClick={exportInvoiceExcel}>
              <Download size={15} />
              Invoice Excel
            </Button>
            <Button
              onClick={() => setWidth(width === "80mm" ? "58mm" : "80mm")}
            >
              <ReceiptText size={15} />
              Use {width === "80mm" ? "58mm" : "80mm"}
            </Button>
          </div>
        }
      />
      <Card className="mb-6 p-5">
        <SelectField
          label="Posted invoice"
          value={saleId}
          onChange={v => setSaleId(Number(v))}
          options={sales.map(item => ({
            value: item.id,
            label: `${item.invoiceNo} · ${dateLabel(item.createdAt)} · ${money(item.total)}`,
          }))}
        />
      </Card>
      <div className="grid gap-6 xl:grid-cols-[1.35fr_.65fr]">
        <Card className="overflow-hidden">
          <BanglaInvoicePrint shop={printShop} sale={sale} />
        </Card>
        <div className="space-y-6">
          <Card className="p-5">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#ef8354]">
              Thermal preview · {width}
            </p>
            <div className="mt-5 flex justify-center rounded-xl bg-slate-100 p-5">
              <ThermalReceipt shop={printShop} sale={sale} width={width} />
            </div>
          </Card>
          <Card className="p-5 text-sm text-slate-500">
            <p className="font-semibold text-[#10243f]">Print notes</p>
            <p className="mt-2 leading-6">
              The print template reads tax rate, tax amount, shop logo, VAT/BIN,
              customer details, and the configured copyright footer from the
              same sale/settings data contract.
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}

function SettingsPage() {
  const { data } = trpc.settings.get.useQuery();
  const utils = trpc.useUtils();
  const [form, setForm] = useState({
    shopName: "Motive Ledger Auto Operations",
    address: "",
    phone: "",
    logoUrl: "",
    vatNumber: "",
    copyrightFooter: "Thank you for shopping with us.",
    defaultTaxRate: "0",
    taxMode: "exclusive" as "exclusive" | "inclusive",
    currency: "BDT",
    invoiceLanguage: "bn" as "bn" | "en",
  });
  const update = trpc.settings.update.useMutation({
    onSuccess: () => {
      toast.success("Shop settings saved");
      utils.settings.get.invalidate();
    },
    onError: error => toast.error(error.message),
  });
  useEffect(() => {
    if (data)
      setForm({
        shopName: data.shopName || "Motive Ledger Auto Operations",
        address: data.address || "",
        phone: data.phone || "",
        logoUrl: data.logoUrl || "",
        vatNumber: data.vatNumber || "",
        copyrightFooter:
          data.copyrightFooter || "Thank you for shopping with us.",
        defaultTaxRate: String(data.defaultTaxRate || "0"),
        taxMode: data.taxMode || "exclusive",
        currency: data.currency || "BDT",
        invoiceLanguage: (data.invoiceLanguage || "bn") as "bn" | "en",
      });
  }, [data]);
  const value = (key: keyof typeof form) =>
    form[key] ?? (data?.[key] as string | undefined) ?? "";
  const set = (key: keyof typeof form, next: string) =>
    setForm(current => ({ ...current, [key]: next }));
  return (
    <>
      <SectionHeading
        eyebrow="Workspace control"
        title="Shop settings"
        copy="Keep your invoice identity consistent across tax documents, Bengali printouts, and POS receipts."
        action={
          <Button
            onClick={() =>
              update.mutate({
                ...form,
                defaultTaxRate: Number(value("defaultTaxRate")),
                copyrightFooter: value("copyrightFooter"),
                taxMode: value("taxMode") as "exclusive" | "inclusive",
              })
            }
            disabled={update.isPending}
          >
            <Check size={16} />
            {update.isPending ? "Saving…" : "Save settings"}
          </Button>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1.4fr_.8fr]">
        <Card className="p-6">
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="mb-2 block text-xs font-semibold text-slate-500">
                Shop name
              </span>
              <input
                value={value("shopName")}
                onChange={e => set("shopName", e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
              />
            </label>
            <label>
              <span className="mb-2 block text-xs font-semibold text-slate-500">
                Phone
              </span>
              <input
                value={value("phone")}
                onChange={e => set("phone", e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
              />
            </label>
            <label>
              <span className="mb-2 block text-xs font-semibold text-slate-500">
                VAT / BIN number
              </span>
              <input
                value={value("vatNumber")}
                onChange={e => set("vatNumber", e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-2 block text-xs font-semibold text-slate-500">
                Address
              </span>
              <textarea
                value={value("address")}
                onChange={e => set("address", e.target.value)}
                rows={3}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
              />
            </label>
            <label>
              <span className="mb-2 block text-xs font-semibold text-slate-500">
                Default tax rate (%)
              </span>
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={value("defaultTaxRate")}
                onChange={e => set("defaultTaxRate", e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
              />
            </label>
            <label>
              <span className="mb-2 block text-xs font-semibold text-slate-500">
                Invoice language
              </span>
              <select
                value={value("invoiceLanguage")}
                onChange={e => set("invoiceLanguage", e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
              >
                <option value="bn">বাংলা + English</option>
                <option value="en">English</option>
              </select>
            </label>
            <label>
              <span className="mb-2 block text-xs font-semibold text-slate-500">
                Tax mode
              </span>
              <select
                value={value("taxMode")}
                onChange={e => set("taxMode", e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
              >
                <option value="exclusive">Tax exclusive</option>
                <option value="inclusive">Tax inclusive</option>
              </select>
            </label>
            <div className="sm:col-span-2">
              <span className="mb-2 block text-xs font-semibold text-slate-500">
                Company logo
              </span>
              <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:flex-row sm:items-center">
                <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white shadow-sm">
                  {value("logoUrl") ? (
                    <img
                      src={value("logoUrl")}
                      alt="Company logo preview"
                      className="h-full w-full object-contain p-1"
                      onError={event => {
                        event.currentTarget.style.display = "none";
                      }}
                    />
                  ) : (
                    <span className="text-2xl font-bold text-[#ef8354]">
                      {value("shopName").trim().charAt(0).toUpperCase() || "M"}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <input
                    value={value("logoUrl")}
                    onChange={e => set("logoUrl", e.target.value)}
                    placeholder="https://your-domain.com/logo.png"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
                  />
                  <p className="mt-2 text-[11px] leading-5 text-slate-400">
                    Use a publicly reachable PNG/JPG/SVG logo URL. If no logo is
                    configured or the image fails, the invoice uses your shop
                    initial automatically.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => set("logoUrl", "")}
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-white"
                >
                  Remove
                </button>
              </div>
            </div>
            <label className="sm:col-span-2">
              <span className="mb-2 block text-xs font-semibold text-slate-500">
                Copyright footer
              </span>
              <input
                value={value("copyrightFooter")}
                onChange={e => set("copyrightFooter", e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]"
              />
            </label>
          </div>
        </Card>
        <Card className="p-6">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#ef8354]">
            Invoice preview
          </p>
          <div className="mt-5 rounded-2xl bg-[#10243f] p-5 text-white">
            <div className="flex items-center gap-3">
              {value("logoUrl") ? (
                <img
                  src={value("logoUrl")}
                  alt="Shop logo"
                  className="h-12 w-12 rounded-xl bg-white object-contain"
                />
              ) : (
                <div className="grid h-12 w-12 place-items-center rounded-xl bg-[#ef8354] text-lg font-bold">
                  M
                </div>
              )}
              <div>
                <p className="font-semibold">{value("shopName")}</p>
                <p className="mt-1 text-xs text-slate-300">
                  {value("phone") || "Shop phone"}
                </p>
              </div>
            </div>
            <div className="mt-6 border-t border-white/10 pt-4 text-xs text-slate-300">
              <p>{value("address") || "Shop address will appear here"}</p>
              <p className="mt-2">
                VAT/BIN: {value("vatNumber") || "Not configured"}
              </p>
              <p className="mt-4 text-[#ffb28c]">
                Default tax: {value("defaultTaxRate") || "0"}%
              </p>
            </div>
          </div>
          <p className="mt-6 text-xs leading-5 text-slate-500">
            Printed documents include{" "}
            <strong>{value("copyrightFooter")}</strong> in the footer.
          </p>
        </Card>
      </div>
      <TeamPanel />
    </>
  );
}

export default function Home() {
  const [location] = useLocation();
  const historyMatch = location.match(
    /^\/history\/(customer|supplier)\/(\d+)$/
  );
  const page = historyMatch ? (
    <PartyHistoryPage
      type={historyMatch[1] as "customer" | "supplier"}
      partyId={Number(historyMatch[2])}
    />
  ) : location === "/" ? (
    <Overview />
  ) : location === "/products" ? (
    <ProductPage />
  ) : location === "/customers" ? (
    <PartyPage type="customers" />
  ) : location === "/customer-due" ? (
    <CustomerDuePage />
  ) : location === "/suppliers" ? (
    <PartyPage type="suppliers" />
  ) : location === "/inventory" ? (
    <InventoryPage />
  ) : location === "/sales" ? (
    <TransactionPage type="sales" />
  ) : location === "/purchases" ? (
    <TransactionPage type="purchases" />
  ) : location === "/expenses" ? (
    <FinancePage />
  ) : location === "/daily-closing" ? (
    <DailyClosingPage />
  ) : location === "/ledger" || location === "/ledgers" ? (
    <LedgerPage />
  ) : location === "/returns" ? (
    <ReturnsPage />
  ) : location === "/reports" ? (
    <ReportsPage />
  ) : location === "/reminders" ? (
    <RemindersPage />
  ) : location === "/barcode-sale" ? (
    <BarcodeSalePage />
  ) : location === "/print-templates" ? (
    <PrintTemplatesPage />
  ) : location === "/settings" ? (
    <SettingsPage />
  ) : (
    <Overview />
  );
  return <DashboardLayout>{page}</DashboardLayout>;
}
