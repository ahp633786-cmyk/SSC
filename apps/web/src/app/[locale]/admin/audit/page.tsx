"use client";
import { useQuery } from "@tanstack/react-query";
import { AdminShell, fmtDate, td, th } from "@/components/admin/AdminShell";
import { Card } from "@/components/ui/button";
import { api } from "@/lib/api";

interface Row { id: string; createdAt: string; action: string; entityType: string; entityId: string | null; actorRole: string | null; actorEmail: string | null }

/** The last 100 entries of the tamper-evident audit log. */
export default function AdminAudit() {
  const rows = useQuery({ queryKey: ["admin-audit"], queryFn: () => api<Row[]>("/admin/audit") });
  return (
    <AdminShell>
      <h1 className="text-2xl font-bold">Audit log</h1>
      <p className="text-sm text-muted">Every important change (approvals, suspensions, split changes, payments, publishing) is recorded here and cannot be edited.</p>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-gray-50"><tr><th className={th}>When</th><th className={th}>Who</th><th className={th}>Action</th><th className={th}>On</th></tr></thead>
          <tbody>
            {rows.data?.map((r) => (
              <tr key={r.id} className="border-t">
                <td className={td}>{fmtDate(r.createdAt)}</td>
                <td className={td}>{r.actorEmail ?? "System"}{r.actorRole ? <span className="text-xs text-muted"> · {r.actorRole.toLowerCase()}</span> : null}</td>
                <td className={`${td} font-mono text-xs`}>{r.action}</td>
                <td className={td}>{r.entityType}<span className="text-xs text-muted"> {r.entityId?.slice(0, 8)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </AdminShell>
  );
}
