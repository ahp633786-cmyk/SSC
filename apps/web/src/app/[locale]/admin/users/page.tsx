"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AdminShell, Badge, fmtDate, td, th } from "@/components/admin/AdminShell";
import { ErrorText } from "@/components/coach/shared";
import { Card } from "@/components/ui/button";
import { api } from "@/lib/api";

interface U {
  id: string; email: string; status: "ACTIVE" | "SUSPENDED"; createdAt: string; lastLoginAt: string | null; emailVerified: boolean; language: string;
  roles: string[]; name: string | null; state: string | null; coachStatus: string | null; attempts: number; orders: number;
}

/** Search every account; suspend (logs them out everywhere) or restore. */
export default function AdminUsers() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const params = new URLSearchParams(Object.entries({ q: debounced, role, status }).filter(([, v]) => v));
  const users = useQuery({ queryKey: ["admin-users", params.toString()], queryFn: () => api<{ total: number; users: U[] }>(`/admin/users?${params}`) });
  const act = useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: "suspend" | "restore" | "delete"; reason?: string }) =>
      api(`/admin/users/${id}/${action}`, { method: "POST", json: action === "restore" ? undefined : { reason } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-users"] }),
  });
  function suspend(u: U) {
    const reason = window.prompt(`Suspend ${u.email}? They will be logged out and cannot log in. Reason (kept in the audit log):`);
    if (reason !== null) act.mutate({ id: u.id, action: "suspend", reason: reason.trim() || undefined });
  }
  function remove(u: U) {
    const typed = window.prompt(`Delete ${u.email} permanently?\n\nTheir name, email, phone and password are wiped and they are logged out. Orders and invoices are kept for tax records. This cannot be undone.\n\nType DELETE to confirm:`);
    if (typed?.trim().toUpperCase() === "DELETE") act.mutate({ id: u.id, action: "delete", reason: "Deleted by admin" });
  }
  const sel = "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm";
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Users</h1>
      <div className="flex flex-wrap gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by email or name" className={`${sel} min-w-64 flex-1`} aria-label="Search users" />
        <select value={role} onChange={(e) => setRole(e.target.value)} className={sel} aria-label="Role"><option value="">All roles</option><option>STUDENT</option><option>COACH</option><option>ADMIN</option></select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={sel} aria-label="Status"><option value="">Any status</option><option>ACTIVE</option><option>SUSPENDED</option></select>
      </div>
      <ErrorText error={act.error ?? users.error} />
      <p className="text-sm text-muted">{users.data ? `${users.data.total} users${users.data.total > 100 ? " (showing newest 100)" : ""}` : "…"}</p>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-gray-50"><tr><th className={th}>User</th><th className={th}>Role</th><th className={th}>Status</th><th className={th}>Joined</th><th className={th}>Last login</th><th className={th}>Tests taken</th><th className={th}>Purchases</th><th className={th}></th></tr></thead>
          <tbody>
            {users.data?.users.map((u) => (
              <tr key={u.id} className="border-t">
                <td className={td}><p className="font-medium">{u.name ?? "—"}</p><p className="text-xs text-muted">{u.email}{u.state ? ` · ${u.state}` : ""} · {u.language.toUpperCase()}{u.emailVerified ? "" : " · email not verified"}</p></td>
                <td className={td}>{u.roles.join(", ")}{u.coachStatus ? <p className="text-xs text-muted">coach: {u.coachStatus.toLowerCase()}</p> : null}</td>
                <td className={td}><Badge tone={u.status === "ACTIVE" ? "green" : "red"}>{u.status}</Badge></td>
                <td className={td}>{fmtDate(u.createdAt)}</td>
                <td className={td}>{fmtDate(u.lastLoginAt)}</td>
                <td className={td}>{u.attempts}</td>
                <td className={td}>{u.orders}</td>
                <td className={td}>
                  {u.status === "ACTIVE"
                    ? <button className="text-danger underline" disabled={act.isPending} onClick={() => suspend(u)}>Suspend</button>
                    : <button className="text-primary underline" disabled={act.isPending} onClick={() => act.mutate({ id: u.id, action: "restore" })}>Restore</button>}
                  {!u.roles.includes("ADMIN") && <button className="ml-3 text-danger underline" disabled={act.isPending} onClick={() => remove(u)}>Delete</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </AdminShell>
  );
}
