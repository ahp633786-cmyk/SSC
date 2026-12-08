"use client";
import { useQuery } from "@tanstack/react-query";
import { AdminShell, Badge, fmtDate, td, th } from "@/components/admin/AdminShell";
import { ErrorText } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { api, formatINR } from "@/lib/api";

interface O {
  id: string; status: string; paidAt: string | null; email: string; invoice: string | null; coupon: string | null; subtotalPaise: number; discountPaise: number;
  gstPaise: number; totalPaise: number; placeOfSupply: string | null; method: string | null; paymentId: string | null;
  items: Array<{ title: string; coach: string | null; sharePercent: number | null }>;
}
const csvCell = (v: string | number | null) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** Paid orders with invoice numbers and the split used; export to CSV for accounts and GST filing. */
export default function AdminOrders() {
  const orders = useQuery({ queryKey: ["admin-orders"], queryFn: () => api<O[]>("/admin/orders") });
  function exportCsv() {
    const head = ["Invoice", "Paid at", "Student", "Tests", "Coach", "Coach share %", "Price", "Discount", "GST", "Total", "Place of supply", "Coupon", "Method", "Razorpay payment"];
    const rows = (orders.data ?? []).map((o) => [o.invoice, o.paidAt, o.email, o.items.map((i) => i.title).join(" + "), o.items.map((i) => i.coach ?? "").join(" + "),
      o.items.map((i) => i.sharePercent ?? "").join(" + "), o.subtotalPaise / 100, o.discountPaise / 100, o.gstPaise / 100, o.totalPaise / 100, o.placeOfSupply, o.coupon, o.method, o.paymentId]);
    const url = URL.createObjectURL(new Blob(["﻿" + [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href: url, download: `orders-${new Date().toISOString().slice(0, 10)}.csv` }).click();
    URL.revokeObjectURL(url);
  }
  return (
    <AdminShell wide>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Orders</h1>
        <Button variant="outline" disabled={!orders.data?.length} onClick={exportCsv}>Download CSV</Button>
      </div>
      <ErrorText error={orders.error} />
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-gray-50"><tr><th className={th}>Invoice</th><th className={th}>Paid</th><th className={th}>Student</th><th className={th}>Test</th><th className={th}>Coach (share)</th><th className={th}>Discount</th><th className={th}>GST</th><th className={th}>Total</th><th className={th}>Status</th></tr></thead>
          <tbody>
            {orders.data?.map((o) => (
              <tr key={o.id} className="border-t">
                <td className={td}>{o.invoice ?? "—"}<p className="text-xs text-muted">{o.method ?? ""}</p></td>
                <td className={td}>{fmtDate(o.paidAt)}</td>
                <td className={td}>{o.email}<p className="text-xs text-muted">{o.placeOfSupply ?? ""}</p></td>
                <td className={td}>{o.items.map((i) => i.title).join(", ")}</td>
                <td className={td}>{o.items.map((i) => `${i.coach ?? "Platform"}${i.sharePercent !== null ? ` (${i.sharePercent}%)` : ""}`).join(", ")}</td>
                <td className={td}>{o.discountPaise ? `${formatINR(o.discountPaise)}${o.coupon ? ` · ${o.coupon}` : ""}` : "—"}</td>
                <td className={td}>{formatINR(o.gstPaise)}</td>
                <td className={`${td} font-semibold`}>{formatINR(o.totalPaise)}</td>
                <td className={td}><Badge tone={o.status === "PAID" ? "green" : "amber"}>{o.status}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
        {orders.data?.length === 0 && <p className="p-4 text-muted">No paid orders yet.</p>}
      </Card>
    </AdminShell>
  );
}
