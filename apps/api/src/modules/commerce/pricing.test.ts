import { describe, expect, it } from "vitest";
import { applyCoupon, computeGst, financialYear } from "./pricing";
import { splitAmount } from "./revenue-split.service";

describe("pricing", () => {
  it("applies percent and flat coupons with floors and caps", () => {
    expect(applyCoupon(49_900, { type: "PERCENT", value: 20, minOrderPaise: 0 })).toBe(9_980);
    expect(applyCoupon(10_000, { type: "FLAT", value: 50_000, minOrderPaise: 0 })).toBe(10_000);
    expect(applyCoupon(10_000, { type: "FLAT", value: 5_000, minOrderPaise: 20_000 })).toBe(0);
  });
  it("splits GST into CGST/SGST intra-state and IGST inter-state", () => {
    expect(computeGst(10_001, 1800, "DL", "DL")).toEqual({ gst: 1800, cgst: 900, sgst: 900, igst: 0 });
    expect(computeGst(10_000, 1800, "UP", "DL")).toEqual({ gst: 1800, cgst: 0, sgst: 0, igst: 1800 });
  });
  it("labels Indian financial years", () => {
    expect(financialYear(new Date("2026-11-28"))).toBe("2026-27");
    expect(financialYear(new Date("2027-02-01"))).toBe("2026-27");
    expect(financialYear(new Date("2027-04-01"))).toBe("2027-28");
  });
  it("splits revenue by admin-set basis points without losing paise", () => {
    expect(splitAmount(39_920, 7000)).toEqual({ coachPaise: 27_944, platformPaise: 11_976 });
    expect(splitAmount(999, 6550)).toEqual({ coachPaise: 654, platformPaise: 345 });
  });
});
