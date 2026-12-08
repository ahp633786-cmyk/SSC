"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AdminShell, Badge, FINANCE_TABS, SubNav, downloadCsv, fmtDate, rupees, sel, td, th } from "@/components/admin/AdminShell";
import { ErrorText } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { api, formatINR } from "@/lib/api";

interface Txn { id: string; createdAt: string; type: string; account: string; amountPaise: number; orderId: string | null; invoiceNumber: string | null; coach: string | null }
interface Ledger { total: number; pageSize: number; balances: Array<{ account: string; entries: number; balancePaise: number }>; rows: Txn[] }
const ACCOUNTS: Record<string, string> = {
  cash: "Money received (net of refunds)", gst_payable: "GST to pay the government", platform_revenue: "Platform earnings", coach_payable: "Earned by coaches",
  coach_payouts: "Paid to coaches", tds_payable: "TDS held from coach payouts",
};
const TYPES: Record<string, string> = { CHARGE: "Sale", COMMISSION: "Platform commission", REFUND: "Refund", PAYOUT: "Coach payout" };

/** The money ledger: every rupee in and out, with a running balance per account. */
export default function Transactions() {
  const [account, setAccount] = useState(""); const [type, setType] = useState(""); const [page, setPage] = useState(0);
  const params = new URLSearchParams(Object.entries({ account, type, page: String(page) }).filter(([, v]) => v));
  const q = useQuery({ queryKey: ["fin-txn", params.toString()], queryFn: () => api<Ledger>(`/admin/finance/transactions?${params}`) });
  const d = q.data;
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Finance</h1>
      <SubNav items={FINANCE_TABS} />
      <ErrorText error={q.error} />
      {d && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {d.balances.map((b) => (
            <button key={b.account} type="button" onClick={() => { setAccount(account === b.account ? "" : b.account); setPage(0); }}
              className={`rounded-[--radius-card] border bg-surface p-4 text-left shadow-sm ${account === b.account ? "border-primary" : "border-gray-200"}`}>
              <p className="text-sm text-muted">{ACCOUNTS[b.account] ?? b.account}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{formatINR(b.balancePaise)}</p>
              <p className="text-xs text-muted">{b.entries} entries · {b.account}</p>
            </button>
          ))}
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        <select value={account} onChange={(e) => { setAccount(e.target.value); setPage(0); }} className={sel} aria-label="Account">
          <option value="">All accounts</option>{Object.entries(ACCOUNTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={type} onChange={(e) => { setType(e.target.value); setPage(0); }} className={sel} aria-label="Type">
          <option value="">All types</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <Button variant="outline" disabled={!d?.rows.length} onClick={() => d && downloadCsv("transactions.csv", ["Date", "Type", "Account", "Amount (Rs)", "Invoice", "Order id", "Coach"],
          d.rows.map((t) => [t.createdAt, t.type, t.account, rupees(t.amountPaise), t.invoiceNumber, t.orderId, t.coach]))}>Download CSV</Button>
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-gray-50"><tr><th className={th}>Date</th><th className={th}>Type</th><th className={th}>Account</th><th className={`${th} text-right`}>Amount</th><th className={th}>Invoice</th><th className={th}>Coach</th></tr></thead>
          <tbody>
            {d?.rows.map((t) => (
              <tr key={t.id} className="border-t">
                <td className={td}>{fmtDate(t.createdAt)}</td>
                <td className={td}><Badge tone={t.type === "REFUND" ? "red" : t.type === "PAYOUT" ? "amber" : "green"}>{TYPES[t.type] ?? t.type}</Badge></td>
                <td className={td}>{ACCOUNTS[t.account] ?? t.account}</td>
                <td className={`${td} text-right tabular-nums ${t.amountPaise < 0 ? "text-danger" : ""}`}>{formatINR(t.amountPaise)}</td>
                <td className={td}>{t.invoiceNumber ?? "—"}</td>
                <td className={td}>{t.coach ?? "—"}</td>
              </tr>
            ))}
            {d && !d.rows.length && <tr><td className={td} colSpan={6}>No transactions.</td></tr>}
          </tbody>
        </table>
      </Card>
      {d && d.total > d.pageSize && (
        <div className="flex items-center gap-3 text-sm">
          <Button variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span>Page {page + 1} of {Math.ceil(d.total / d.pageSize)}</span>
          <Button variant="outline" disabled={(page + 1) * d.pageSize >= d.total} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      )}
    </AdminShell>
  );
}
