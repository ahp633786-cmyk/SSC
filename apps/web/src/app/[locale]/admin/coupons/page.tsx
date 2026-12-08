"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AdminShell, Badge, fmtDate, td, th } from "@/components/admin/AdminShell";
import { ErrorText, inputCls } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { api, formatINR } from "@/lib/api";

interface Coupon { id: string; code: string; type: "PERCENT" | "FLAT"; value: number; minOrderPaise: number; maxUses: number | null; usedCount: number; perUserLimit: number; validFrom: string; validTo: string; isActive: boolean }
const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** Create discount coupons and switch them off. Discounts reduce the price before GST and before the coach split. */
export default function AdminCoupons() {
  const qc = useQueryClient();
  const coupons = useQuery({ queryKey: ["admin-coupons"], queryFn: () => api<Coupon[]>("/admin/coupons") });
  const [f, setF] = useState({ code: "", type: "PERCENT" as "PERCENT" | "FLAT", value: 10, minOrder: 0, maxUses: "", perUser: 1, from: today(), to: inDays(30) });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.type === "number" ? Number(e.target.value) : e.target.value }));
  const create = useMutation({
    mutationFn: () => api("/admin/coupons", { method: "POST", json: {
      code: f.code, type: f.type, value: f.type === "FLAT" ? Math.round(f.value * 100) : f.value, minOrderPaise: Math.round(f.minOrder * 100),
      maxUses: f.maxUses === "" ? null : Number(f.maxUses), perUserLimit: f.perUser,
      validFrom: new Date(`${f.from}T00:00:00+05:30`).toISOString(), validTo: new Date(`${f.to}T23:59:59+05:30`).toISOString(),
    } }),
    onSuccess: () => { setF((s) => ({ ...s, code: "" })); void qc.invalidateQueries({ queryKey: ["admin-coupons"] }); },
  });
  const toggle = useMutation({
    mutationFn: (c: Coupon) => api(`/admin/coupons/${c.id}`, { method: "PATCH", json: { isActive: !c.isActive } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-coupons"] }),
  });
  const now = Date.now();
  return (
    <AdminShell>
      <h1 className="text-2xl font-bold">Coupons</h1>
      <Card>
        <h2 className="font-semibold">New coupon</h2>
        <form className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <label className="text-sm">Code<input required pattern="[A-Za-z0-9_-]{3,32}" value={f.code} onChange={(e) => setF((s) => ({ ...s, code: e.target.value.toUpperCase() }))} placeholder="DIWALI20" className={inputCls} /></label>
          <label className="text-sm">Type<select value={f.type} onChange={set("type")} className={inputCls}><option value="PERCENT">% off</option><option value="FLAT">₹ off</option></select></label>
          <label className="text-sm">{f.type === "PERCENT" ? "Percent off" : "Rupees off"}<input type="number" required min={1} max={f.type === "PERCENT" ? 100 : 10000} value={f.value} onChange={set("value")} className={inputCls} /></label>
          <label className="text-sm">Minimum price (₹)<input type="number" min={0} value={f.minOrder} onChange={set("minOrder")} className={inputCls} /></label>
          <label className="text-sm">Valid from<input type="date" required value={f.from} onChange={set("from")} className={inputCls} /></label>
          <label className="text-sm">Valid until<input type="date" required value={f.to} onChange={set("to")} className={inputCls} /></label>
          <label className="text-sm">Total uses (blank = unlimited)<input type="number" min={1} value={f.maxUses} onChange={(e) => setF((s) => ({ ...s, maxUses: e.target.value }))} className={inputCls} /></label>
          <label className="text-sm">Uses per student<input type="number" min={1} max={100} value={f.perUser} onChange={set("perUser")} className={inputCls} /></label>
          <div className="sm:col-span-2 lg:col-span-4"><Button type="submit" disabled={create.isPending}>Create coupon</Button></div>
        </form>
        <div className="mt-3"><ErrorText error={create.error ?? toggle.error} /></div>
        <p className="mt-2 text-xs text-muted">Students type the code on the test page before paying. The discount comes off the price before GST, and the coach share is worked out on the discounted price.</p>
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-gray-50"><tr><th className={th}>Code</th><th className={th}>Discount</th><th className={th}>Valid</th><th className={th}>Used</th><th className={th}>Status</th><th className={th}></th></tr></thead>
          <tbody>
            {coupons.data?.map((c) => {
              const live = c.isActive && new Date(c.validFrom).getTime() <= now && new Date(c.validTo).getTime() >= now && (c.maxUses === null || c.usedCount < c.maxUses);
              return (
                <tr key={c.id} className="border-t">
                  <td className={`${td} font-mono font-semibold`}>{c.code}</td>
                  <td className={td}>{c.type === "PERCENT" ? `${c.value}% off` : `${formatINR(c.value)} off`}{c.minOrderPaise ? <p className="text-xs text-muted">min {formatINR(c.minOrderPaise)}</p> : null}</td>
                  <td className={td}>{fmtDate(c.validFrom)} – {fmtDate(c.validTo)}</td>
                  <td className={td}>{c.usedCount}{c.maxUses ? ` / ${c.maxUses}` : ""} <span className="text-xs text-muted">({c.perUserLimit} per student)</span></td>
                  <td className={td}><Badge tone={live ? "green" : "gray"}>{live ? "Live" : c.isActive ? "Not live (dates or limit)" : "Switched off"}</Badge></td>
                  <td className={td}><button className="text-primary underline" disabled={toggle.isPending} onClick={() => toggle.mutate(c)}>{c.isActive ? "Switch off" : "Switch on"}</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {coupons.data?.length === 0 && <p className="p-4 text-muted">No coupons yet.</p>}
      </Card>
    </AdminShell>
  );
}
