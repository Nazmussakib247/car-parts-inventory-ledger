import { trpc } from "@/lib/trpc";
import {
  Boxes,
  CarFront,
  Eye,
  LogIn,
  ReceiptText,
  ScanBarcode,
} from "lucide-react";
import { useState } from "react";

export function LoginScreen() {
  const utils = trpc.useUtils();
  const { data: options } = trpc.auth.options.useQuery();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const onSuccess = (user: unknown) => {
    utils.auth.me.setData(undefined, user as never);
    utils.invalidate();
  };
  const login = trpc.auth.login.useMutation({
    onSuccess,
    onError: e => setError(e.message),
  });
  const demo = trpc.auth.demoLogin.useMutation({
    onSuccess,
    onError: e => setError(e.message),
  });
  const busy = login.isPending || demo.isPending;

  return (
    <div className="grid min-h-screen bg-[#f7f9fc] lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-[#10243f] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="drift pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[#ef8354]/25 blur-3xl" />
        <div className="drift-slow pointer-events-none absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-sky-400/10 blur-3xl" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[.07] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]"
        />
        <div className="relative flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-[#ef8354]">
            <CarFront size={22} />
          </div>
          <div>
            <p className="text-sm font-bold tracking-wide">MOTIVE LEDGER</p>
            <p className="text-[10px] uppercase tracking-[0.22em] text-slate-400">
              Auto operations
            </p>
          </div>
        </div>
        <div className="relative stagger">
          <h2 className="max-w-md text-4xl font-semibold leading-tight tracking-[-0.03em]">
            The counter, the stock room and the ledgers in one place.
          </h2>
          <ul className="mt-8 space-y-4 text-sm text-slate-300">
            {[
              { icon: ScanBarcode, text: "Barcode sales and printed invoices" },
              { icon: Boxes, text: "Low-stock alerts before a part runs out" },
              {
                icon: ReceiptText,
                text: "Customer dues and supplier payables",
              },
            ].map(item => (
              <li key={item.text} className="flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-white/10 text-[#ffb28c]">
                  <item.icon size={17} />
                </span>
                {item.text}
              </li>
            ))}
          </ul>
          <div aria-hidden="true" className="relative mt-12 h-40 max-w-lg">
            <div className="float absolute left-0 top-0 w-60 rounded-2xl border border-white/10 bg-white/[.06] p-4 backdrop-blur-md">
              <p className="text-[11px] text-slate-400">Today's sales</p>
              <div className="mt-1 flex items-end justify-between">
                <p className="text-2xl font-semibold">৳24,580</p>
                <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  ▲ 12%
                </span>
              </div>
              <div className="mt-3 flex h-10 items-end gap-1.5">
                {[40, 65, 35, 80, 55, 70, 95].map((h, i) => (
                  <span
                    key={i}
                    className="bar-rise flex-1 rounded-t bg-gradient-to-t from-[#ef8354] to-[#ffb28c]"
                    style={{
                      height: `${h}%`,
                      animationDelay: `${300 + i * 70}ms`,
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="float-late absolute left-[264px] top-14 w-48 rounded-2xl border border-white/10 bg-[#17304f]/90 p-4 backdrop-blur-md">
              <p className="text-[11px] text-slate-400">Low stock</p>
              <p className="mt-1 text-sm font-semibold">Brake pads · 3 left</p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="h-full w-1/4 rounded-full bg-amber-400" />
              </div>
            </div>
          </div>
        </div>
        <p className="relative text-xs text-slate-500">
          Built for car parts shops in Bangladesh.
        </p>
      </section>
      <div className="grid place-items-center p-5">
        <div className="pop-in w-full max-w-md rounded-3xl border border-slate-200/80 bg-white p-8 shadow-xl shadow-slate-200/60 sm:p-10">
          <div className="mb-6 grid h-14 w-14 place-items-center rounded-2xl bg-[#10243f] text-white lg:hidden">
            <CarFront />
          </div>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#ef8354]">
            Car Parts Inventory Ledger
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-[#10243f]">
            Welcome back
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Sign in to manage sales, stock, purchasing and the shop's ledgers.
          </p>
          <form
            className="mt-7 space-y-4"
            onSubmit={event => {
              event.preventDefault();
              setError(null);
              login.mutate({ email, password });
            }}
          >
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">
                Email
              </span>
              <input
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={e => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#ef8354] focus:ring-2 focus:ring-orange-100"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">
                Password
              </span>
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#ef8354] focus:ring-2 focus:ring-orange-100"
              />
            </label>
            {error && (
              <p
                role="alert"
                className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#ef8354] px-4 py-3 font-semibold text-white shadow-lg shadow-orange-200 transition hover:bg-[#e8743f] disabled:opacity-60"
            >
              <LogIn size={17} />
              {login.isPending ? "Signing in…" : "Sign in"}
            </button>
          </form>
          {options?.demoLogin && (
            <div className="mt-6 border-t border-slate-100 pt-6">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  demo.mutate();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-[#10243f] transition hover:border-[#ef8354] disabled:opacity-60"
              >
                <Eye size={17} />
                {demo.isPending
                  ? "Opening demo…"
                  : "Explore the read-only demo"}
              </button>
              <p className="mt-2 text-center text-xs text-slate-400">
                Sample data. Nothing can be changed from the demo account.
              </p>
            </div>
          )}
          <p className="mt-6 text-center text-xs text-slate-400">
            Staff accounts are created by the shop owner in Shop settings.
          </p>
        </div>
      </div>
    </div>
  );
}
