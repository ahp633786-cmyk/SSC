import type { Locale } from "@srp/contracts";

/** English first, Hindi beneath in a muted tone; either may be absent in single-language mode. */
export function BilingualText({ text, className = "" }: { text: Partial<Record<Locale, string>>; className?: string }) {
  return (
    <span className={className}>
      {text.en && <span lang="en" className="block">{text.en}</span>}
      {text.hi && text.hi.trim() !== text.en?.trim() && <span lang="hi" className={`hi block ${text.en ? "mt-1 text-[0.95em] text-gray-600" : ""}`}>{text.hi}</span>}
    </span>
  );
}
