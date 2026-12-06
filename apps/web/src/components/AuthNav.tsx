"use client";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link, useRouter } from "@/i18n/routing";
import { API_URL, readCookie, session } from "@/lib/api";

/** Shows Log in / Start free, or Log out once a session cookie is present. */
export function AuthNav() {
  const t = useTranslations("nav");
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => { setSignedIn(!!(session.user || readCookie("__Host-srp_csrf") || readCookie("srp_csrf"))); }, []);

  async function logout() {
    await fetch(`${API_URL}/auth/logout`, { method: "POST", credentials: "include" }).catch(() => undefined);
    session.clear();
    setSignedIn(false);
    router.replace("/");
  }

  if (signedIn) {
    const roles = session.user?.roles ?? [];
    return (
      <>
        {roles.includes("COACH") && <Link href="/coach" className="hidden text-sm sm:inline">{t("studio")}</Link>}
        {roles.includes("ADMIN") && <Link href="/admin/revenue-split" className="hidden text-sm sm:inline">{t("admin")}</Link>}
        <button onClick={logout} className="rounded-lg border border-white/40 px-3 py-2 text-sm hover:bg-white/10">{t("logout")}</button>
      </>
    );
  }
  return (
    <>
      <Link href="/login" className="hidden text-sm sm:inline">{t("login")}</Link>
      <Link href="/register" className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold hover:bg-primary-hover">{t("register")}</Link>
    </>
  );
}
