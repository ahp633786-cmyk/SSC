import { describe, expect, it } from "vitest";
import { parseQuestionCsv, TEMPLATE_COLUMNS } from "./bulk-import";

const ids = new Map([["QUANT", "11111111-1111-4111-8111-111111111111"], ["GA", "22222222-2222-4222-8222-222222222222"]]);

describe("parseQuestionCsv", () => {
  it("parses a bilingual row and reports bad rows with spreadsheet row numbers", () => {
    const csv = [
      TEMPLATE_COLUMNS.join(","),
      'Quantitative Aptitude,easy,B,"What is 2+2?",3,4,5,6,"2+2=4",2+2 कितना है?,3,4,5,6,2+2=4',
      "History,MEDIUM,A,Q?,a,b,c,d,,,,,,,",
      "GA,MEDIUM,E,Capital of India?,Delhi,Mumbai,Pune,Agra,,,,,,,",
      "GA,,2,Capital of India?,Delhi,Mumbai,Pune,,,,,,,,",
    ].join("\n");
    const r = parseQuestionCsv(csv, ids);
    expect(r[0]).toMatchObject({ row: 2, input: { correctOption: "B", difficulty: "EASY", subjectId: ids.get("QUANT") } });
    expect("input" in r[0]! && r[0].input.translations.map((t) => t.languageCode)).toEqual(["en", "hi"]);
    expect(r.slice(1).map((x) => [x.row, "error" in x])).toEqual([[3, true], [4, true], [5, true]]);
  });
});
