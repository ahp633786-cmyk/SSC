import { describe, expect, it } from "vitest";
import { seededShuffle } from "./attempts.service";

describe("seededShuffle", () => {
  it("is deterministic per seed and keeps every item", () => {
    const items = Array.from({ length: 50 }, (_, i) => i);
    const a = seededShuffle(items, 12345);
    expect(seededShuffle(items, 12345)).toEqual(a);
    expect(seededShuffle(items, 999)).not.toEqual(a);
    expect([...a].sort((x, y) => x - y)).toEqual(items);
  });
});
