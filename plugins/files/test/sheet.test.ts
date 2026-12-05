import { describe, expect, it } from "vitest";
import { read, utils, write } from "xlsx";
import { columnName, gridToTsv, MAX_COL_PX, MIN_COL_PX, sheetToGrid, truncationNote } from "../src/sheet/grid";
import { readTextTable } from "../src/sheet/read";

function roundTrip(aoa: unknown[][], merges: string[] = []) {
  const ws = utils.aoa_to_sheet(aoa);
  ws["!merges"] = merges.map((m) => utils.decode_range(m));
  const wb = utils.book_new();
  utils.book_append_sheet(wb, ws, "Sheet1");
  const bytes = write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const back = read(bytes, { type: "array", dense: true, cellDates: true });
  return back.Sheets["Sheet1"]!;
}

describe("sheetToGrid", () => {
  it("reads text, numbers and merged cells from a real xlsx", () => {
    const ws = roundTrip(
      [
        ["Title", null, null],
        ["Name", "HP", "Boss"],
        ["Slime", 10, false]
      ],
      ["A1:C1"]
    );
    const grid = sheetToGrid(ws);
    expect(grid.rows).toHaveLength(3);
    expect(grid.rows[0]![0]).toMatchObject({ text: "Title", colSpan: 3, rowSpan: 1 });
    expect(grid.rows[0]![1]).toBeNull();
    expect(grid.rows[2]![1]).toMatchObject({ text: "10", numeric: true });
    expect(grid.rows[2]![2]!.text).toBe("FALSE");
    expect(gridToTsv(grid)).toBe("Title\nName\tHP\tBoss\nSlime\t10\tFALSE");
  });

  it("truncates huge sheets", () => {
    const ws = roundTrip(Array.from({ length: 30 }, (_, i) => [i]));
    const grid = sheetToGrid(ws, 10);
    expect(grid.rows).toHaveLength(10);
    expect(grid.truncated).toBe(true);
    expect(grid.totalRows).toBe(30);
  });

  it("draws fewer rows of wide sheets, and says what was cut", () => {
    const ws = roundTrip(Array.from({ length: 30 }, () => Array.from({ length: 12 }, (_, c) => c)));
    const grid = sheetToGrid(ws, 100, 10, 50);
    expect(grid.rows).toHaveLength(5);
    expect(grid.rows[0]).toHaveLength(10);
    expect(grid.totalCols).toBe(12);
    expect(truncationNote(grid)).toBe("Showing the first 5 of 30 rows and 10 of 12 columns.");
    expect(truncationNote(sheetToGrid(ws))).toBeNull();
  });

  it("handles empty sheets", () => {
    expect(sheetToGrid({}).rows).toEqual([]);
  });

  it("names columns like Excel", () => {
    expect([0, 25, 26, 701].map(columnName)).toEqual(["A", "Z", "AA", "ZZ"]);
  });
});

describe("column widths", () => {
  it("widens columns to fit their text, wraps only very long text, keeps the file's width as a minimum", () => {
    const ws = roundTrip([
      ["a", "a medium length label", "x".repeat(500), null, "b"],
      ["line one\nline two", null, null, null, "c"]
    ]);
    ws["!cols"] = [{}, {}, {}, {}, { wpx: 150 }];
    const [short, medium, long, empty, fileSet] = sheetToGrid(ws).colWidths;
    expect(short).toBe(8 * 7 + 16); // longest line is "line one"
    expect(medium).toBeGreaterThan(100);
    expect(medium).toBeLessThan(MAX_COL_PX);
    expect(long).toBe(MAX_COL_PX);
    expect(empty).toBeNull();
    expect(fileSet).toBe(150);
  });
});

describe("CSV files", () => {
  it("keeps values as written and right-aligns number-like text", () => {
    const wb = readTextTable('﻿name,hp,id\n"Slime, big",10,007\n', "csv");
    const grid = sheetToGrid(wb.Sheets[wb.SheetNames[0]!]!);
    expect(grid.rows[1]!.map((c) => c?.text)).toEqual(["Slime, big", "10", "007"]);
    expect(grid.rows[1]![1]!.numeric).toBe(true);
    expect(grid.rows[1]![0]!.numeric).toBe(false);
  });

  it("sizes columns to their text like xlsx", () => {
    const wb = readTextTable(`id,description\n1,"${"long text ".repeat(60)}"\n`, "csv");
    const [id, description] = sheetToGrid(wb.Sheets[wb.SheetNames[0]!]!).colWidths;
    expect(id).toBe(MIN_COL_PX);
    expect(description).toBe(MAX_COL_PX);
  });

  it("reads semicolons and TSV", () => {
    const semi = readTextTable("a;b\n1;2", "csv");
    expect(sheetToGrid(semi.Sheets[semi.SheetNames[0]!]!).rows[1]!.map((c) => c?.text)).toEqual(["1", "2"]);
    const tsv = readTextTable("a\tb,c\n1\t2", "tsv");
    expect(sheetToGrid(tsv.Sheets[tsv.SheetNames[0]!]!).rows[0]!.map((c) => c?.text)).toEqual(["a", "b,c"]);
  });
});
