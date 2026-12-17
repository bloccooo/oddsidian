import { describe, expect, it } from "vitest";
import { parseTable } from "@oddsidian/shared/table";
import { countMatches, replaceInColumn } from "../src/replace";

const sample = () =>
  parseTable(
    [
      '{"oddTable":1}',
      '{"column":"a","name":"Name","type":"text"}',
      '{"column":"b","name":"Notes","type":"longtext"}',
      '{"row":"r1","a":"Cat and cat","b":"cat"}',
      '{"row":"r2","a":"Price $5.00 (cat)"}',
      '{"row":"r3","a":"cat"}'
    ].join("\n")
  );

describe("find and replace", () => {
  it("counts matches, with or without matching capitals", () => {
    const t = sample();
    expect(countMatches(t, "a", ["r1", "r2", "r3"], "cat", false)).toEqual({ count: 4, rows: 3 });
    expect(countMatches(t, "a", ["r1", "r2", "r3"], "Cat", true)).toEqual({ count: 1, rows: 1 });
    expect(countMatches(t, "a", ["r1"], "", false)).toEqual({ count: 0, rows: 0 });
  });

  it("replaces plain text only in that column and those rows", () => {
    const t = sample();
    const done = replaceInColumn(t, "a", ["r1", "r2"], "cat", "dog", false);
    expect(done).toEqual({ count: 3, rows: 2 });
    expect(t.rows.map((r) => r.cells.a)).toEqual(["dog and dog", "Price $5.00 (dog)", "cat"]);
    expect(t.rows[0]!.cells.b).toBe("cat");
  });

  it("treats symbols as text, and an empty result empties the cell", () => {
    const t = sample();
    replaceInColumn(t, "a", ["r2"], "$5.00", "$$&", true);
    expect(t.rows[1]!.cells.a).toBe("Price $$& (cat)");
    replaceInColumn(t, "a", ["r3"], "cat", "", false);
    expect(t.rows[2]!.cells.a).toBeUndefined();
  });
});
