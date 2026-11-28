import { defineRouting } from "next-intl/routing";
import { createNavigation } from "next-intl/navigation";

/** Add "mr", "bn", "ta"... here (plus a messages file) to launch a new language. */
export const routing = defineRouting({
  locales: ["en", "hi"],
  defaultLocale: "en",
  localePrefix: "as-needed", // English at /ssc-cgl, Hindi at /hi/ssc-cgl
});

export type AppLocale = (typeof routing.locales)[number];
export const { Link, redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
