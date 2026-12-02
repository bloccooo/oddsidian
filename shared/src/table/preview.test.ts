import { describe, expect, it } from "vitest";
import { previewTableFile } from "./preview";

const FILE = [
  '{"oddTable":1}',
  '{"column":"c1","name":"Task","type":"text"}',
  '{"column":"c2","name":"Status","type":"tags","options":[{"id":"o1","name":"Todo","color":"blue"},{"id":"o2","name":"Done","color":"green"}]}',
  '{"column":"c3","name":"Ok","type":"checkbox"}',
  '{"column":"c4","name":"Notes","type":"longtext"}',
  '{"row":"r1","c1":"Fix [[Player controller|player]] **jitter**","c2":["o1","o2"],"c3":true,"c4":"line one\\nline two"}',
  '{"row":"r2","c1":"Second"}',
  '{"row":"r3","c1":"Third"}',
  '{"view":{"sort":[],"filter":[],"group":null,"widths":{}}}'
].join("\n");

describe("previewTableFile", () => {
  it("gives plain text cells with the column names", () => {
    const p = previewTableFile(FILE, 10, 10);
    expect(p.header).toEqual(["Task", "Status", "Ok", "Notes"]);
    expect(p.rows[0]).toEqual(["Fix player jitter", "Todo, Done", "✓", "line one line two"]);
    expect(p.rows[1]).toEqual(["Second", "", "", ""]);
    expect(p.totalRows).toBe(3);
    expect(p.totalColumns).toBe(4);
  });

  it("cuts rows and columns but still counts them", () => {
    const p = previewTableFile(FILE, 2, 2);
    expect(p.header).toEqual(["Task", "Status"]);
    expect(p.rows).toHaveLength(2);
    expect(p.rows[1]).toEqual(["Second", ""]);
    expect(p.totalRows).toBe(3);
    expect(p.totalColumns).toBe(4);
  });

  it("throws on a damaged file", () => {
    expect(() => previewTableFile("{oops", 5, 5)).toThrow();
  });
});
