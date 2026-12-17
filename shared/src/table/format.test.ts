import { describe, expect, it } from "vitest";
import {
  COLUMN_TYPES,
  FORMAT_VERSION,
  type Column,
  type Table,
  TableFormatError,
  addRow,
  convertValue,
  deleteColumn,
  duplicateRow,
  emptyTable,
  lossyRows,
  moveColumn,
  moveRow,
  newTable,
  parseTable,
  serializeTable,
  updateColumn
} from "./format";

function sample(): Table {
  return parseTable(
    [
      '{"oddTable":1}',
      '{"column":"cname","name":"Task","type":"text"}',
      '{"column":"cdone","name":"Done","type":"checkbox"}',
      '{"column":"ctag","name":"Status","type":"tags","options":[{"id":"o1","name":"Todo","color":"blue"},{"id":"o2","name":"Doing","color":"orange"}]}',
      '{"column":"cdate","name":"Due","type":"date"}',
      '{"row":"r1","cname":"Fix [[Player]]","ctag":["o1"],"cdate":"2026-12-01"}',
      '{"row":"r2","cname":"Art pass","cdone":true,"ctag":["o2"]}',
      '{"view":{"sort":[{"col":"cname","desc":false}],"filter":[],"group":"ctag","widths":{"cname":300}}}'
    ].join("\n")
  );
}

describe("format", () => {
  it("round-trips byte for byte", () => {
    const text = serializeTable(sample());
    expect(serializeTable(parseTable(text))).toBe(text);
  });

  it("writes one line per row, row id first, empty cells left out", () => {
    const lines = serializeTable(sample()).trim().split("\n");
    expect(lines).toHaveLength(8);
    expect(lines[6]).toBe('{"row":"r2","cname":"Art pass","cdone":true,"ctag":["o2"]}');
  });

  it("drops values that don't fit the column", () => {
    const t = parseTable(
      [
        '{"column":"c1","name":"Done","type":"checkbox"}',
        '{"column":"c2","name":"Due","type":"date"}',
        '{"column":"c3","name":"T","type":"tags","options":[{"id":"o1","name":"A","color":"red"}]}',
        '{"row":"r1","c1":"yes","c2":"tomorrow","c3":["o1","gone"]}'
      ].join("\n")
    );
    expect(t.rows[0]!.cells).toEqual({ c3: ["o1"] });
  });

  it("gives duplicated row ids (bad merges) a new id", () => {
    const t = parseTable('{"column":"c1","name":"A","type":"text"}\n{"row":"r1","c1":"a"}\n{"row":"r1","c1":"b"}');
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0]!.id).toBe("r1");
    expect(t.rows[1]!.id).not.toBe("r1");
  });

  it("explains conflict marks and damaged lines", () => {
    expect(() => parseTable('{"oddTable":1}\n<<<<<<< HEAD\n')).toThrow(TableFormatError);
    expect(() => parseTable('{"oddTable":1}\n{oops')).toThrow(/Line 2/);
    expect(() => parseTable('{"oddTable":99}')).toThrow(/newer version/);
  });

  it("raises the format version when column types change", () => {
    // Failing? A column type was added or removed: raise FORMAT_VERSION and update this line,
    // so older Odd Tables refuse the file instead of turning the new column into text.
    expect({ version: FORMAT_VERSION, types: [...COLUMN_TYPES] }).toEqual({
      version: 1,
      types: ["text", "longtext", "checkbox", "tags", "date"]
    });
  });

  it("forgets view settings about deleted columns", () => {
    const t = parseTable(
      '{"column":"c1","name":"A","type":"text"}\n{"view":{"sort":[{"col":"zz"}],"group":"zz","filter":[]}}'
    );
    expect(t.view.sort).toEqual([]);
    expect(t.view.group).toBeNull();
  });

  it("starts new tables with a Name and a Tags column", () => {
    const t = newTable();
    expect(t.columns.map((c) => c.type)).toEqual(["text", "tags"]);
    expect(t.rows).toHaveLength(3);
  });
});

describe("edits", () => {
  it("adds, duplicates and moves rows", () => {
    const t = sample();
    const r = addRow(t, 1, { cname: "Middle" });
    expect(t.rows.map((x) => x.id)).toEqual(["r1", r.id, "r2"]);
    const d = duplicateRow(t, "r1")!;
    expect(d.cells).toEqual(t.rows[0]!.cells);
    expect(t.rows[1]!.id).toBe(d.id);
    moveRow(t, "r1", "r2", true);
    expect(t.rows.at(-1)!.id).toBe("r1");
  });

  it("moves and deletes columns, cleaning cells and view", () => {
    const t = sample();
    moveColumn(t, "cdate", "cname", false);
    expect(t.columns[0]!.id).toBe("cdate");
    deleteColumn(t, "ctag");
    expect(t.view.group).toBeNull();
    expect(t.rows[0]!.cells.ctag).toBeUndefined();
  });

  it("converts values when the type changes", () => {
    const t = sample();
    const tag = t.columns.find((c) => c.id === "ctag")!;
    updateColumn(t, { ...tag, type: "text" });
    expect(t.rows.map((r) => r.cells.ctag)).toEqual(["Todo", "Doing"]);
    const back = t.columns.find((c) => c.id === "ctag")!;
    updateColumn(t, { ...back, type: "tags" });
    const col = t.columns.find((c) => c.id === "ctag")!;
    expect(col.options.map((o) => o.name)).toEqual(["Todo", "Doing"]);
    expect(t.rows[0]!.cells.ctag).toEqual([col.options[0]!.id]);
  });

  it("removes deleted options from rows, and keeps one tag when single", () => {
    const t = sample();
    t.rows[0]!.cells.ctag = ["o1", "o2"];
    const tag = t.columns.find((c) => c.id === "ctag")!;
    updateColumn(t, { ...tag, single: true });
    expect(t.rows[0]!.cells.ctag).toEqual(["o1"]);
    updateColumn(t, { ...tag, options: tag.options.filter((o) => o.id !== "o1") });
    expect(t.rows[0]!.cells.ctag).toBeUndefined();
  });

  it("converts text to checkbox and dates sensibly", () => {
    const text: Column = { id: "a", name: "A", type: "text", options: [], single: false };
    const box: Column = { ...text, type: "checkbox" };
    const date: Column = { ...text, type: "date" };
    expect(convertValue("yes", text, box)).toBe(true);
    expect(convertValue("maybe", text, box)).toBe(false);
    expect(convertValue("2026-03-04", text, date)).toBe("2026-03-04");
    expect(convertValue("not a date", text, date)).toBeUndefined();
  });

  it("counts the rows a type change would damage", () => {
    const t = sample();
    const name = t.columns.find((c) => c.id === "cname")!;
    const tag = t.columns.find((c) => c.id === "ctag")!;
    expect(lossyRows(t, { ...name, type: "longtext" })).toBe(0);
    expect(lossyRows(t, { ...name, type: "checkbox" })).toBe(2);
    expect(lossyRows(t, { ...tag, type: "text" })).toBe(0);
    // Back to tags with the old list: same tags again.
    t.rows[0]!.cells.ctag = "Todo, Doing";
    t.rows[1]!.cells.ctag = "Doing";
    t.columns[t.columns.indexOf(tag)] = { ...tag, type: "text", options: [] };
    expect(lossyRows(t, tag)).toBe(0);
    expect(lossyRows(t, { ...tag, single: true })).toBe(1);
    t.rows[0]!.cells.ctag = "yes";
    expect(lossyRows(t, { ...tag, type: "checkbox", options: [] })).toBe(1); // "Doing" → ticked
    // Nothing changes in the table itself.
    expect(t.rows[0]!.cells.ctag).toBe("yes");
  });

  it("keeps max lines on text columns and row heights", () => {
    const t = sample();
    const name = t.columns.find((c) => c.id === "cname")!;
    updateColumn(t, { ...name, lines: 3 });
    t.rows[0]!.height = 80.4;
    const back = parseTable(serializeTable(t));
    expect(back.columns[0]!.lines).toBe(3);
    expect(back.rows[0]!.height).toBe(80);
    expect(back.rows[1]!.height).toBeUndefined();
    expect(duplicateRow(back, "r1")!.height).toBe(80);
    // Only text columns, and only above 1.
    updateColumn(back, { ...back.columns[0]!, type: "checkbox" });
    expect(back.columns[0]!.lines).toBeUndefined();
    updateColumn(back, { ...back.columns[0]!, type: "text", lines: 1 });
    expect(serializeTable(back)).not.toContain('"lines"');
  });

  it("serializes an empty table", () => {
    expect(serializeTable(emptyTable())).toBe(
      '{"oddTable":1}\n{"view":{"sort":[],"filter":[],"group":null,"widths":{}}}\n'
    );
  });
});
