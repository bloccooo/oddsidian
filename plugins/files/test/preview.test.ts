import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { countTextTableRows, headLines, moreLabel } from "../src/embed/text";
import { sheetSize, sheetToGrid } from "../src/sheet/grid";
import { readSheetHead } from "../src/sheet/read";

describe("headLines", () => {
  it("keeps the first lines and counts all of them", () => {
    expect(headLines("a\nb\nc\n", 2)).toEqual({ lines: ["a", "b"], total: 3 });
    expect(headLines("a\r\nb", 5)).toEqual({ lines: ["a", "b"], total: 2 });
    expect(headLines("", 5)).toEqual({ lines: [""], total: 1 });
  });
});

describe("countTextTableRows", () => {
  it("ignores line breaks inside quotes and blank lines", () => {
    expect(countTextTableRows('a,b\n"x\ny",z\n\nc,d\n')).toBe(3);
    expect(countTextTableRows("a\r\nb\r\n")).toBe(2);
    expect(countTextTableRows("")).toBe(0);
  });
});

describe("moreLabel", () => {
  it("says one or many", () => {
    expect(moreLabel(1, "row")).toBe("1 more row");
    expect(moreLabel(120, "line")).toBe("120 more lines");
  });
});

describe("readSheetHead", () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet(Array.from({ length: 300 }, (_, i) => [i, `name ${i}`, "x"])),
    "Big"
  );
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["other"]]), "Other");
  const data = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

  it("reads only the first rows of the first sheet, but knows the real size", () => {
    const head = readSheetHead(data, "xlsx", 8);
    expect(Object.keys(head.Sheets)).toEqual(["Big"]);
    const ws = head.Sheets.Big!;
    expect(sheetToGrid(ws, 8, 8).rows.map((r) => r[1]?.text)).toEqual(Array.from({ length: 8 }, (_, i) => `name ${i}`));
    expect(sheetSize(ws)).toEqual({ rows: 300, cols: 3 });
  });

  it("reads the first rows of a CSV", () => {
    const head = readSheetHead("a,b\n1,2\n3,4\n5,6\n", "csv", 2);
    const ws = head.Sheets[head.SheetNames[0]!]!;
    expect(sheetToGrid(ws, 8, 8).rows.map((r) => r.map((c) => c?.text))).toEqual([
      ["a", "b"],
      ["1", "2"]
    ]);
  });
});
