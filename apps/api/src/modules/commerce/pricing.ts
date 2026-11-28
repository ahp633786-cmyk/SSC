/** Pure pricing maths, unit-tested. All amounts are integer paise. */
export interface CouponRule { type: "PERCENT" | "FLAT"; value: number; minOrderPaise: number }

export function applyCoupon(subtotalPaise: number, coupon?: CouponRule | null): number {
  if (!coupon || subtotalPaise < coupon.minOrderPaise) return 0;
  const d = coupon.type === "PERCENT" ? Math.floor((subtotalPaise * Math.min(100, Math.max(0, coupon.value))) / 100) : coupon.value;
  return Math.min(subtotalPaise, Math.max(0, d));
}

/**
 * Prices are GST-exclusive. Intra-state supply: CGST + SGST (half each);
 * inter-state: IGST. Rounding remainder goes to SGST so the halves always sum.
 */
export function computeGst(taxablePaise: number, gstRateBps: number, buyerState: string | null | undefined, sellerState: string) {
  const gst = Math.round((taxablePaise * gstRateBps) / 10_000);
  const intra = !!buyerState && buyerState.toUpperCase() === sellerState.toUpperCase();
  if (intra) {
    const cgst = Math.floor(gst / 2);
    return { gst, cgst, sgst: gst - cgst, igst: 0 };
  }
  return { gst, cgst: 0, sgst: 0, igst: gst };
}

/** Indian financial year label for invoice numbering, e.g. 2026-27 for Nov 2026. */
export function financialYear(d: Date): string {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}
