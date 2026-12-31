import { trpc } from "@/lib/trpc";
import { STAFF_ROLES, type StaffRole } from "@shared/const";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

const roleHelp: Record<StaffRole, string> = {
  owner: "Everything, including staff accounts",
  manager: "Everything except staff accounts",
  sales: "Sales, customers, returns",
  storekeeper: "Products, stock, purchasing",
  accountant: "Expenses, ledgers, daily closing",
};

const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#ef8354]";

export function TeamPanel() {
  const { data: me } = trpc.auth.me.useQuery();
  const isOwner = me?.role === "owner" || me?.role === "admin";
  const utils = trpc.useUtils();
  const { data: staff = [], isLoading } = trpc.staff.list.useQuery(undefined, {
    enabled: isOwner,
  });
  const [form, setForm] = useState({
    name: "",
    email: "",
    role: "sales" as StaffRole,
    password: "",
  });
  const create = trpc.staff.create.useMutation({
    onSuccess: () => {
      toast.success(
        "Staff account created. Share the password with them in person."
      );
      setForm({ name: "", email: "", role: "sales", password: "" });
      utils.staff.list.invalidate();
    },
    onError: e => toast.error(e.message),
  });
  const update = trpc.staff.update.useMutation({
    onSuccess: () => {
      toast.success("Account updated");
      utils.staff.list.invalidate();
    },
    onError: e => toast.error(e.message),
  });
  if (!isOwner) return null;

  return (
    <section className="mt-6 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,35,60,.04)] sm:p-6">
      <h2 className="text-lg font-semibold text-[#10243f]">Staff accounts</h2>
      <p className="mt-1 text-sm text-slate-500">
        Each person signs in with their own email and password. Their role
        decides which screens they can use.
      </p>
      <form
        className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
        onSubmit={event => {
          event.preventDefault();
          create.mutate(form);
        }}
      >
        <input
          aria-label="Full name"
          placeholder="Full name"
          required
          value={form.name}
          onChange={e => setForm({ ...form, name: e.target.value })}
          className={inputClass}
        />
        <input
          aria-label="Email"
          type="email"
          placeholder="Email"
          required
          value={form.email}
          onChange={e => setForm({ ...form, email: e.target.value })}
          className={inputClass}
        />
        <select
          aria-label="Role"
          value={form.role}
          onChange={e =>
            setForm({ ...form, role: e.target.value as StaffRole })
          }
          className={inputClass}
        >
          {STAFF_ROLES.map(role => (
            <option key={role} value={role}>
              {role}
            </option>
          ))}
        </select>
        <input
          aria-label="Starting password"
          type="password"
          autoComplete="new-password"
          placeholder="Password (12+ characters)"
          minLength={12}
          required
          value={form.password}
          onChange={e => setForm({ ...form, password: e.target.value })}
          className={inputClass}
        />
        <button
          type="submit"
          disabled={create.isPending}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#ef8354] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
        >
          <UserPlus size={16} />
          {create.isPending ? "Adding…" : "Add staff"}
        </button>
      </form>
      <p className="mt-2 text-xs text-slate-400">{roleHelp[form.role]}</p>
      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Last sign-in</th>
              <th className="px-4 py-3 text-right">Access</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoading ? (
              <tr>
                <td
                  colSpan={4}
                  className="px-4 py-8 text-center text-slate-400"
                >
                  Loading accounts…
                </td>
              </tr>
            ) : (
              staff.map(person => (
                <tr key={person.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-[#10243f]">{person.name}</p>
                    <p className="text-xs text-slate-400">{person.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    {person.id === me?.id ? (
                      <span className="text-slate-500">
                        {person.role} (you)
                      </span>
                    ) : (
                      <select
                        aria-label={`Role for ${person.name}`}
                        value={person.role}
                        onChange={e =>
                          update.mutate({
                            id: person.id,
                            role: e.target.value as StaffRole,
                          })
                        }
                        className="rounded-lg border border-slate-200 px-2 py-1 text-sm"
                      >
                        {STAFF_ROLES.map(role => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {new Date(person.lastSignedIn).toLocaleString("en-GB")}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {person.id !== me?.id && (
                      <button
                        type="button"
                        onClick={() =>
                          update.mutate({
                            id: person.id,
                            active: !person.active,
                          })
                        }
                        className={
                          person.active
                            ? "text-xs font-semibold text-rose-600 underline"
                            : "text-xs font-semibold text-emerald-600 underline"
                        }
                      >
                        {person.active ? "Turn off" : "Turn on"}
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
