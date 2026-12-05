import { parseTable, serializeTable } from "@oddsidian/shared/table";
import { describe, expect, it } from "vitest";
import { read, utils, write } from "xlsx";
import { readTextTable } from "../src/sheet/read";
import { sheetRowCount, sheetToTable, tableFileName } from "../src/sheet/to-table";

function xlsxSheet(aoa: unknown[][]) {
  const wb = utils.book_new();
  utils.book_append_sheet(wb, utils.aoa_to_sheet(aoa, { cellDates: true }), "Sheet1");
  const bytes = write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return read(bytes, { type: "array", dense: true, cellDates: true }).Sheets["Sheet1"]!;
}

const csvSheet = (text: string) => {
  const wb = readTextTable(text, "csv");
  return wb.Sheets[wb.SheetNames[0]!]!;
};

const cellsByName = (t: ReturnType<typeof sheetToTable>, row: number) =>
  Object.fromEntries(t.columns.map((c) => [c.name, t.rows[row]!.cells[c.id]]));

describe("sheetToTable", () => {
  it("names columns from the first row and guesses checkbox, date, long text and text", () => {
    const t = sheetToTable(
      xlsxSheet([
        ["Name", "Done", "Due", "Notes", null],
        ["Slime", true, new Date(2026, 11, 5), "line one\nline two"],
        ["Bat", false, new Date(2026, 0, 31), "short"]
      ]),
      true
    );
    expect(t.columns.map((c) => [c.name, c.type])).toEqual([
      ["Name", "text"],
      ["Done", "checkbox"],
      ["Due", "date"],
      ["Notes", "longtext"]
    ]);
    expect(cellsByName(t, 0)).toEqual({ Name: "Slime", Done: true, Due: "2026-12-05", Notes: "line one\nline two" });
    expect(cellsByName(t, 1)).toEqual({ Name: "Bat", Done: undefined, Due: "2026-01-31", Notes: "short" });
  });

  it("makes tags of a few repeated values, but not of numbers or mostly-different text", () => {
    const t = sheetToTable(csvSheet("Status,HP,Name\nTodo,1,a\nDone,1,b\nTodo,2,c\nDone,2,d\nTodo,1,e\n"), true);
    const [status, hp, name] = t.columns;
    expect(status).toMatchObject({ type: "tags", single: true });
    expect(status!.options.map((o) => o.name)).toEqual(["Todo", "Done"]);
    expect(t.rows[1]!.cells[status!.id]).toEqual([status!.options[1]!.id]);
    expect(hp!.type).toBe("text");
    expect(name!.type).toBe("text");
  });

  it("without a header row keeps every row and names columns by letter; skips empty rows and columns", () => {
    const t = sheetToTable(csvSheet("a,,b\n,,\nc,,d\n"), false);
    expect(t.columns.map((c) => c.name)).toEqual(["A", "B"]);
    expect(t.rows).toHaveLength(2);
    expect(cellsByName(t, 1)).toEqual({ A: "c", B: "d" });
  });

  it("gives empty header cells the column letter and survives a save round trip", () => {
    const t = sheetToTable(csvSheet("Name,\nx,y\n"), true);
    expect(t.columns.map((c) => c.name)).toEqual(["Name", "B"]);
    expect(parseTable(serializeTable(t))).toEqual(t);
  });

  it("counts filled rows", () => {
    expect(sheetRowCount(csvSheet("a\n\nb\nc\n"))).toBe(3);
  });
});

describe("tableFileName", () => {
  it("adds the sheet name only when there are several, without characters files can't have", () => {
    expect(tableFileName("Budget", null)).toBe("Budget");
    expect(tableFileName("Budget", "Q1/Q2: plan")).toBe("Budget – Q1 Q2 plan");
  });
});
