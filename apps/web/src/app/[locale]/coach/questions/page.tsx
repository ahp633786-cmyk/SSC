"use client";
import { useTranslations } from "next-intl";
import { BankList } from "@/components/coach/BankList";
import { CoachShell } from "@/components/coach/shared";

export default function BankPage() {
  const t = useTranslations("studio");
  return (
    <CoachShell>
      <h1 className="text-2xl font-bold">{t("bankTitle")}</h1>
      <BankList />
    </CoachShell>
  );
}
