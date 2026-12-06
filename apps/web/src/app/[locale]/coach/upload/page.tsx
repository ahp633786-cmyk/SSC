"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { BulkUploadReport } from "@srp/contracts";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { CoachShell, ErrorText } from "@/components/coach/shared";
import { Button, Card } from "@/components/ui/button";
import { useRouter } from "@/i18n/routing";
import { api } from "@/lib/api";

const COLUMNS = ["subject", "difficulty", "correct", "question_en", "option_a_en", "option_b_en", "option_c_en", "option_d_en", "explanation_en", "question_hi", "option_a_hi", "option_b_hi", "option_c_hi", "option_d_hi", "explanation_hi"];
const SAMPLE = [
  ["QUANT", "EASY", "B", "What is 25% of 200?", "40", "50", "60", "75", "25/100 x 200 = 50", "200 का 25% कितना है?", "40", "50", "60", "75", "25/100 x 200 = 50"],
  ["GA", "MEDIUM", "A", "Who was the first President of India?", "Dr. Rajendra Prasad", "Dr. S. Radhakrishnan", "Zakir Husain", "V. V. Giri", "Dr. Rajendra Prasad served from 1950 to 1962.", "भारत के पहले राष्ट्रपति कौन थे?", "डॉ. राजेंद्र प्रसाद", "डॉ. एस. राधाकृष्णन", "ज़ाकिर हुसैन", "वी. वी. गिरि", "डॉ. राजेंद्र प्रसाद 1950 से 1962 तक राष्ट्रपति रहे।"],
  ["ENGLISH", "EASY", "C", "Choose the synonym of 'BRAVE'.", "Weak", "Timid", "Courageous", "Lazy", "Brave means courageous.", "", "", "", "", "", ""],
];
const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Bulk upload: download template, check the file (nothing saved), then import. */
export default function UploadPage() {
  const t = useTranslations("studio");
  const locale = useLocale();
  const router = useRouter();
  const qc = useQueryClient();
  const [csv, setCsv] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [report, setReport] = useState<BulkUploadReport | null>(null);
  const [result, setResult] = useState<BulkUploadReport | null>(null);

  const send = useMutation({
    mutationFn: (dryRun: boolean) => api<BulkUploadReport>("/coach/questions/bulk", { method: "POST", lang: locale, json: { csv, dryRun } }),
    onSuccess: (r, dryRun) => {
      if (dryRun) { setReport(r); setResult(null); }
      else { setResult(r); setReport(null); void qc.invalidateQueries({ queryKey: ["bank"] }); }
    },
  });

  function downloadTemplate() {
    const body = [COLUMNS, ...SAMPLE].map((r) => r.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿" + body], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "ssc-questions-template.csv" });
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onFile(f: File | undefined) {
    setReport(null); setResult(null); setFileError(null); setCsv(null);
    if (!f) return;
    if (!/\.(csv|txt)$/i.test(f.name)) { setFileError(t("uploadSteps")); return; }
    if (f.size > 3_000_000) { setFileError("Max 3 MB"); return; }
    setCsv(await f.text());
  }

  const r = report ?? result;
  const importable = report ? report.valid - report.duplicates.length : 0;

  return (
    <CoachShell>
      <h1 className="text-2xl font-bold">{t("uploadTitle")}</h1>
      <Card className="space-y-4">
        <p className="text-sm">{t("uploadIntro")}</p>
        <p className="text-sm text-muted">{t("uploadSteps")}</p>
        <Button variant="outline" onClick={downloadTemplate}>{t("downloadTemplate")}</Button>
        <label className="block text-sm font-medium">{t("chooseFile")}
          <input type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e.target.files?.[0])} className="mt-1 block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2" />
        </label>
        {fileError && <p role="alert" className="text-sm text-danger">{fileError}</p>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!csv || send.isPending} onClick={() => send.mutate(true)}>{t("checkFile")}</Button>
          {report && importable > 0 && <Button disabled={send.isPending} onClick={() => send.mutate(false)}>{t("importNow", { count: importable })}</Button>}
        </div>
        <ErrorText error={send.error} />
      </Card>

      {r && (
        <Card className="space-y-3">
          <h2 className="font-semibold">{result ? t("imported", { count: result.created.length }) : t("reportTitle")}</h2>
          <ul className="text-sm">
            <li>{t("reportTotal", { total: r.total })}</li>
            {report && <li className="text-success">{t("reportValid", { count: importable })}</li>}
            <li>{t("reportDup", { count: r.duplicates.length })}</li>
            <li className={r.errors.length ? "text-danger" : ""}>{t("reportErr", { count: r.errors.length })}</li>
          </ul>
          {r.errors.length > 0 && (
            <ul className="max-h-64 space-y-1 overflow-y-auto rounded-lg bg-red-50 p-3 text-sm">
              {r.errors.map((e) => <li key={e.row}><strong>{t("row", { row: e.row })}:</strong> {e.message}</li>)}
            </ul>
          )}
          {result && result.created.length > 0 && (
            <Button onClick={() => { sessionStorage.setItem("srp:preselect", JSON.stringify(result.created.map((c) => c.id))); router.push("/coach/tests/new"); }}>
              {t("makeTest")}
            </Button>
          )}
        </Card>
      )}
    </CoachShell>
  );
}
