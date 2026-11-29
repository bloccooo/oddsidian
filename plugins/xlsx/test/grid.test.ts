import { describe, expect, it } from "vitest";
import { read, utils, write } from "xlsx";
import { columnName, gridToTsv, sheetToGrid } from "../src/grid";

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

  it("handles empty sheets", () => {
    expect(sheetToGrid({}).rows).toEqual([]);
  });

  it("names columns like Excel", () => {
    expect([0, 25, 26, 701].map(columnName)).toEqual(["A", "Z", "AA", "ZZ"]);
  });
});
