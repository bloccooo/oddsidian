import { describe, expect, it } from "vitest";
import { parseTable } from "@oddsidian/shared/table";
import { clearCells, copyText, isManyCells, parseTsv, pasteCells, rangeBetween, toTsv } from "../src/clipboard";

const sample = () =>
  parseTable(
    [
      '{"oddTable":1}',
      '{"column":"a","name":"Name","type":"text"}',
      '{"column":"b","name":"Done","type":"checkbox"}',
      '{"column":"c","name":"Tags","type":"tags","options":[{"id":"o1","name":"Todo","color":"blue"}]}',
      '{"row":"r1","a":"One","c":["o1"]}',
      '{"row":"r2","a":"Two","b":true}'
    ].join("\n")
  );

describe("tab-separated text", () => {
  it("round-trips cells with tabs, line breaks and quotes", () => {
    const grid = [
      ["plain", 'say "hi"', ""],
      ["two\nlines", "a\tb", "last"]
    ];
    expect(parseTsv(toTsv(grid))).toEqual(grid);
  });

  it("reads spreadsheet text with a final line break and Windows line ends", () => {
    expect(parseTsv("a\tb\r\nc\td\r\n")).toEqual([
      ["a", "b"],
      ["c", "d"]
    ]);
    expect(parseTsv('5" screen\tx')).toEqual([['5" screen', "x"]]);
    expect(parseTsv("a\t")).toEqual([["a", ""]]);
  });

  it("tells one cell from many", () => {
    expect(isManyCells("hello\n")).toBe(false);
    expect(isManyCells("a\tb")).toBe(true);
    expect(isManyCells("a\nb")).toBe(true);
  });
});

describe("copy and paste", () => {
  it("copies a block as text", () => {
    const t = sample();
    const range = rangeBetween(["r1", "r2"], t.columns, { row: "r2", col: "c" }, { row: "r1", col: "a" });
    expect(range).toEqual({ rows: ["r1", "r2"], cols: ["a", "b", "c"] });
    expect(copyText(t, range)).toBe("One\t\tTodo\nTwo\tYes\t");
  });

  it("pastes down the shown rows, adds rows, never columns", () => {
    const t = sample();
    const res = pasteCells(t, ["r2", "r1"], { row: "r1", col: "b" }, parseTsv("yes\tTodo, New\textra\n\t\t"));
    expect(t.columns.length).toBe(3);
    expect(res.droppedCols).toBe(1);
    expect(res.range.cols).toEqual(["b", "c"]);
    expect(t.rows.length).toBe(3);
    const r1 = t.rows.find((r) => r.id === "r1")!;
    expect(r1.cells.b).toBe(true);
    const tags = t.columns[2]!;
    expect(tags.options.map((o) => o.name)).toEqual(["Todo", "New"]);
    expect(r1.cells.c).toEqual(["o1", tags.options[1]!.id]);
    expect(res.range.rows[0]).toBe("r1");
    expect(t.rows.at(-1)!.id).toBe(res.range.rows[1]);
  });

  it("fills a selection with one copied cell", () => {
    const t = sample();
    const fill = { rows: ["r1", "r2"], cols: ["a"] };
    pasteCells(t, ["r1", "r2"], { row: "r1", col: "a" }, [["Same"]], fill);
    expect(t.rows.map((r) => r.cells.a)).toEqual(["Same", "Same"]);
  });
});

describe("clearing cells", () => {
  it("empties only the cells of the range and counts the filled ones", () => {
    const t = sample();
    expect(clearCells(t, { rows: ["r1", "r2"], cols: ["a", "b"] })).toBe(3);
    expect(t.rows[0]!.cells).toEqual({ c: ["o1"] });
    expect(t.rows[1]!.cells).toEqual({});
  });
});
