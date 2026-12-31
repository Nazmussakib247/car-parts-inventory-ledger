import { trpc } from "@/lib/trpc";
import { CarFront, Eye, LogIn } from "lucide-react";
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
    <div className="grid min-h-screen place-items-center bg-[#f7f9fc] p-5">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-xl shadow-slate-200/60 sm:p-10">
        <div className="mb-6 grid h-14 w-14 place-items-center rounded-2xl bg-[#10243f] text-white">
          <CarFront />
        </div>
        <h1 className="text-2xl font-semibold text-[#10243f]">
          Car Parts Inventory Ledger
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
              {demo.isPending ? "Opening demo…" : "Explore the read-only demo"}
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
  );
}
