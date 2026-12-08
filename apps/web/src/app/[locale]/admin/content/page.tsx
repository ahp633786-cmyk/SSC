"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AdminShell, Badge, sel, td, th } from "@/components/admin/AdminShell";
import { ErrorText } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { api } from "@/lib/api";

type Names = { en: string; hi: string };
interface Exam { id: string; code: string; slug: string; isActive: boolean; sortOrder: number; tests: number; subjects: number; name: Partial<Names>; description: Partial<Names> }
interface Named { id: string; slug: string; name: Partial<Names>; uses: number }
const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/** Exams, test categories and question tags, each in English and Hindi. */
export default function Content() {
  return (
    <AdminShell wide>
      <h1 className="text-2xl font-bold">Exams, categories and tags</h1>
      <p className="text-sm text-muted">Exams appear on the home page and in the coach test builder. Categories group tests (for example Full mock, Sectional, Previous year). Tags label questions by topic. Everything needs an English and a Hindi name.</p>
      <Exams />
      <div className="grid gap-6 lg:grid-cols-2">
        <NamedList kind="categories" title="Test categories" usesLabel="tests" example={{ en: "Full mock", hi: "पूर्ण मॉक" }} />
        <NamedList kind="tags" title="Question tags" usesLabel="questions" example={{ en: "Percentage", hi: "प्रतिशत" }} />
      </div>
    </AdminShell>
  );
}

const emptyExam = { code: "", slug: "", en: "", hi: "", descEn: "", descHi: "", sortOrder: 0, isActive: true };
function Exams() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["content-exams"], queryFn: () => api<Exam[]>("/admin/content/exams") });
  const [form, setForm] = useState<typeof emptyExam & { id?: string }>(emptyExam);
  const [open, setOpen] = useState(false);
  const done = () => { setOpen(false); setForm(emptyExam); void qc.invalidateQueries({ queryKey: ["content-exams"] }); };
  const save = useMutation({
    mutationFn: () => {
      const body = { code: form.code, slug: form.slug, name: { en: form.en, hi: form.hi }, description: { en: form.descEn, hi: form.descHi }, isActive: form.isActive, sortOrder: Number(form.sortOrder) };
      return form.id ? api(`/admin/content/exams/${form.id}`, { method: "PATCH", json: body }) : api("/admin/content/exams", { method: "POST", json: body });
    },
    onSuccess: done,
  });
  const del = useMutation({ mutationFn: (id: string) => api(`/admin/content/exams/${id}`, { method: "DELETE" }), onSuccess: done });
  const toggle = useMutation({
    mutationFn: (e: Exam) => api(`/admin/content/exams/${e.id}`, { method: "PATCH", json: { code: e.code, slug: e.slug, name: { en: e.name.en ?? e.code, hi: e.name.hi ?? e.code }, description: { en: e.description.en || undefined, hi: e.description.hi || undefined }, isActive: !e.isActive, sortOrder: e.sortOrder } }),
    onSuccess: done,
  });
  const edit = (e: Exam) => { setForm({ id: e.id, code: e.code, slug: e.slug, en: e.name.en ?? "", hi: e.name.hi ?? "", descEn: e.description.en ?? "", descHi: e.description.hi ?? "", sortOrder: e.sortOrder, isActive: e.isActive }); setOpen(true); };
  const set = (k: keyof typeof emptyExam) => (ev: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: ev.target.type === "checkbox" ? ev.target.checked : ev.target.value }));
  const valid = /^[A-Za-z0-9_]{2,40}$/.test(form.code) && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(form.slug) && form.en.trim() && form.hi.trim();
  return (
    <Card className="space-y-3 p-0">
      <div className="flex items-center justify-between p-4 pb-0">
        <h2 className="font-semibold">Exams</h2>
        {!open && <Button variant="outline" onClick={() => { setForm(emptyExam); setOpen(true); }}>Add exam</Button>}
      </div>
      {open && (
        <div className="mx-4 space-y-3 rounded-lg border border-gray-200 p-4">
          <h3 className="font-medium">{form.id ? "Edit exam" : "New exam"}</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm">Name (English)<input value={form.en} onChange={(e) => setForm((f) => ({ ...f, en: e.target.value, slug: f.id ? f.slug : slugify(e.target.value), code: f.id ? f.code : e.target.value.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) }))} className={`${sel} w-full`} placeholder="SSC GD Constable" /></label>
            <label className="text-sm">Name (Hindi)<input value={form.hi} onChange={set("hi")} className={`${sel} w-full`} placeholder="एसएससी जीडी कांस्टेबल" /></label>
            <label className="text-sm">Code<input value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} className={`${sel} w-full font-mono`} /></label>
            <label className="text-sm">Web address part (slug)<input value={form.slug} onChange={set("slug")} className={`${sel} w-full font-mono`} /></label>
            <label className="text-sm sm:col-span-2">Short description (English, optional)<input value={form.descEn} onChange={set("descEn")} className={`${sel} w-full`} /></label>
            <label className="text-sm sm:col-span-2">Short description (Hindi, optional)<input value={form.descHi} onChange={set("descHi")} className={`${sel} w-full`} /></label>
            <label className="text-sm">Order on the page<input type="number" min={0} value={form.sortOrder} onChange={set("sortOrder")} className={`${sel} w-full`} /></label>
            <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" checked={form.isActive} onChange={set("isActive")} /> Show to students</label>
          </div>
          <ErrorText error={save.error} />
          <div className="flex gap-2"><Button disabled={!valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save exam"}</Button><Button variant="outline" onClick={() => { setOpen(false); save.reset(); }}>Cancel</Button></div>
        </div>
      )}
      <ErrorText error={del.error ?? toggle.error ?? q.error} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50"><tr><th className={th}>#</th><th className={th}>Exam</th><th className={th}>Code / slug</th><th className={th}>Tests</th><th className={th}>Status</th><th className={th}></th></tr></thead>
          <tbody>
            {q.data?.map((e) => (
              <tr key={e.id} className="border-t">
                <td className={td}>{e.sortOrder}</td>
                <td className={td}><p className="font-medium">{e.name.en}</p><p className="text-xs text-muted">{e.name.hi}</p></td>
                <td className={`${td} font-mono text-xs`}>{e.code}<br />{e.slug}</td>
                <td className={td}>{e.tests}</td>
                <td className={td}><Badge tone={e.isActive ? "green" : "gray"}>{e.isActive ? "Shown" : "Hidden"}</Badge></td>
                <td className={td}><span className="flex flex-wrap gap-3">
                  <button className="text-primary underline" onClick={() => edit(e)}>Edit</button>
                  <button className="underline" disabled={toggle.isPending} onClick={() => toggle.mutate(e)}>{e.isActive ? "Hide" : "Show"}</button>
                  {e.tests === 0 && e.subjects === 0 && <button className="text-danger underline" disabled={del.isPending} onClick={() => window.confirm(`Delete ${e.name.en}?`) && del.mutate(e.id)}>Delete</button>}
                </span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function NamedList({ kind, title, usesLabel, example }: { kind: "categories" | "tags"; title: string; usesLabel: string; example: Names }) {
  const qc = useQueryClient();
  const key = ["content", kind];
  const q = useQuery({ queryKey: key, queryFn: () => api<Named[]>(`/admin/content/${kind}`) });
  const [form, setForm] = useState<{ id?: string; en: string; hi: string; slug: string }>({ en: "", hi: "", slug: "" });
  const reset = () => { setForm({ en: "", hi: "", slug: "" }); void qc.invalidateQueries({ queryKey: key }); };
  const save = useMutation({
    mutationFn: () => {
      const body = { slug: form.slug, name: { en: form.en.trim(), hi: form.hi.trim() } };
      return form.id ? api(`/admin/content/${kind}/${form.id}`, { method: "PATCH", json: body }) : api(`/admin/content/${kind}`, { method: "POST", json: body });
    },
    onSuccess: reset,
  });
  const del = useMutation({ mutationFn: (id: string) => api(`/admin/content/${kind}/${id}`, { method: "DELETE" }), onSuccess: reset });
  const valid = form.en.trim() && form.hi.trim() && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(form.slug);
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{title}</h2>
      <div className="grid gap-2 sm:grid-cols-3">
        <input aria-label="English name" value={form.en} onChange={(e) => setForm((f) => ({ ...f, en: e.target.value, slug: f.id ? f.slug : slugify(e.target.value) }))} className={sel} placeholder={`English, e.g. ${example.en}`} />
        <input aria-label="Hindi name" value={form.hi} onChange={(e) => setForm((f) => ({ ...f, hi: e.target.value }))} className={sel} placeholder={`Hindi, e.g. ${example.hi}`} />
        <input aria-label="Slug" value={form.slug} onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))} className={`${sel} font-mono`} placeholder="slug" />
      </div>
      <div className="flex gap-2">
        <Button disabled={!valid || save.isPending} onClick={() => save.mutate()}>{form.id ? "Save changes" : "Add"}</Button>
        {form.id && <Button variant="outline" onClick={() => setForm({ en: "", hi: "", slug: "" })}>Cancel</Button>}
      </div>
      <ErrorText error={save.error ?? del.error ?? q.error} />
      <ul className="divide-y text-sm">
        {q.data?.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 py-2">
            <span><span className="font-medium">{c.name.en}</span> · {c.name.hi} <span className="text-xs text-muted">({c.uses} {usesLabel})</span></span>
            <span className="flex gap-3">
              <button className="text-primary underline" onClick={() => setForm({ id: c.id, en: c.name.en ?? "", hi: c.name.hi ?? "", slug: c.slug })}>Edit</button>
              {c.uses === 0 && <button className="text-danger underline" onClick={() => window.confirm(`Delete ${c.name.en}?`) && del.mutate(c.id)}>Delete</button>}
            </span>
          </li>
        ))}
        {q.data && !q.data.length && <li className="py-2 text-muted">None yet.</li>}
      </ul>
    </Card>
  );
}
