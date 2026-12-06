import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";

describe("parseCsv", () => {
  it("handles quotes, commas, newlines, BOM and CRLF", () => {
    const rows = parseCsv('﻿a,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n\r\n1,2,3');
    expect(rows).toEqual([["a", "b", "c"], ["x, y", 'say "hi"', "line1\nline2"], ["1", "2", "3"]]);
  });
  it("detects semicolons and keeps Hindi text", () => {
    expect(parseCsv("q;a\nप्रश्न;उत्तर")).toEqual([["q", "a"], ["प्रश्न", "उत्तर"]]);
  });
});
