import { describe, expect, it } from "vitest";
import { parseTable } from "@oddsidian/shared/table";
import { arrange, filterRows, moveOption, moveToGroup, sortRows } from "../src/query";

const t = () =>
  parseTable(
    [
      '{"column":"n","name":"Name","type":"text"}',
      '{"column":"d","name":"Done","type":"checkbox"}',
      '{"column":"s","name":"Status","type":"tags","options":[{"id":"a","name":"Todo","color":"blue"},{"id":"b","name":"Doing","color":"red"},{"id":"c","name":"Later","color":"gray"}]}',
      '{"column":"w","name":"Due","type":"date"}',
      '{"row":"r1","n":"item 10","s":["b"],"w":"2026-02-01"}',
      '{"row":"r2","n":"**item 2**","d":true,"s":["a","b"]}',
      '{"row":"r3","d":true,"w":"2026-01-01"}'
    ].join("\n")
  );

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("sort", () => {
  it("sorts text naturally, ignoring markup, empty last both ways", () => {
    const table = t();
    expect(ids(sortRows(table, table.rows, [{ col: "n", desc: false }]))).toEqual(["r2", "r1", "r3"]);
    expect(ids(sortRows(table, table.rows, [{ col: "n", desc: true }]))).toEqual(["r1", "r2", "r3"]);
  });

  it("sorts tags by option order and dates by day", () => {
    const table = t();
    expect(ids(sortRows(table, table.rows, [{ col: "s", desc: false }]))).toEqual(["r2", "r1", "r3"]);
    expect(ids(sortRows(table, table.rows, [{ col: "w", desc: false }]))).toEqual(["r3", "r1", "r2"]);
  });

  it("sorts tags in their new order after one is moved", () => {
    const table = t();
    const s = table.columns.find((c) => c.id === "s")!;
    s.options = moveOption(s.options, "a", "b", true); // Doing, Todo, Later
    expect(s.options.map((o) => o.id)).toEqual(["b", "a", "c"]);
    expect(ids(sortRows(table, table.rows, [{ col: "s", desc: false }]))).toEqual(["r1", "r2", "r3"]);
    s.options = moveOption(s.options, "c", "b", false); // Later, Doing, Todo
    expect(s.options.map((o) => o.id)).toEqual(["c", "b", "a"]);
    expect(moveOption(s.options, "c", "c", true)).toBe(s.options);
  });

  it("uses later rules to break ties", () => {
    const table = t();
    expect(
      ids(
        sortRows(table, table.rows, [
          { col: "d", desc: true },
          { col: "w", desc: false }
        ])
      )
    ).toEqual(["r3", "r2", "r1"]);
  });
});

describe("filter", () => {
  it("combines rules with AND", () => {
    const table = t();
    table.view.filter = [
      { col: "n", op: "contains", value: "ITEM" },
      { col: "d", op: "checked", value: "" }
    ];
    expect(ids(filterRows(table, table.rows))).toEqual(["r2"]);
  });

  it("supports tags, dates and empty checks; ignores half-typed rules", () => {
    const table = t();
    table.view.filter = [{ col: "s", op: "has", value: "b" }];
    expect(ids(filterRows(table, table.rows))).toEqual(["r1", "r2"]);
    table.view.filter = [{ col: "w", op: "before", value: "2026-01-15" }];
    expect(ids(filterRows(table, table.rows))).toEqual(["r3"]);
    table.view.filter = [{ col: "n", op: "empty", value: "" }];
    expect(ids(filterRows(table, table.rows))).toEqual(["r3"]);
    table.view.filter = [{ col: "n", op: "contains", value: "" }];
    expect(filterRows(table, table.rows)).toHaveLength(3);
  });
});

describe("group", () => {
  it("groups tags by first tag in option order, shows every option, empty group last", () => {
    const table = t();
    table.view.group = "s";
    const a = arrange(table);
    expect(a.groups.map((g) => [g.label, ids(g.rows)])).toEqual([
      ["Todo", ["r2"]],
      ["Doing", ["r1"]],
      ["Later", []],
      ["No Status", ["r3"]]
    ]);
    expect(a.groups[1]!.cells).toEqual({ s: ["b"] });
  });

  it("groups checkboxes into not checked / checked", () => {
    const table = t();
    table.view.group = "d";
    expect(arrange(table).groups.map((g) => [g.label, ids(g.rows)])).toEqual([
      ["Not Done", ["r1"]],
      ["Done", ["r2", "r3"]]
    ]);
  });

  it("keeps one empty group (with its New row) when no rows are shown", () => {
    const table = t();
    table.view.group = "n";
    table.view.filter = [{ col: "n", op: "contains", value: "nothing like this" }];
    expect(arrange(table).groups.map((g) => [g.label, ids(g.rows), g.cells])).toEqual([["No Name", [], {}]]);
  });

  it("counts shown rows after filtering", () => {
    const table = t();
    table.view.filter = [{ col: "d", op: "checked", value: "" }];
    const a = arrange(table);
    expect([a.shown, a.total]).toEqual([2, 3]);
  });
});

describe("move to group", () => {
  const groupOfRow = (table: ReturnType<typeof t>, id: string) =>
    arrange(table).groups.find((g) => g.rows.some((r) => r.id === id))!;
  const group = (table: ReturnType<typeof t>, key: string) => arrange(table).groups.find((g) => g.key === key)!;
  const row = (table: ReturnType<typeof t>, id: string) => table.rows.find((r) => r.id === id)!;

  it("swaps the tag of the group left, keeps the others", () => {
    const table = t();
    table.view.group = "s";
    moveToGroup(table, row(table, "r2"), groupOfRow(table, "r2").key, group(table, "c"));
    expect(row(table, "r2").cells.s).toEqual(["c", "b"]);
    moveToGroup(table, row(table, "r1"), groupOfRow(table, "r1").key, group(table, "a"));
    expect(groupOfRow(table, "r1").key).toBe("a");
  });

  it("empties the cell for the No … group, sets checkbox and text values", () => {
    const table = t();
    table.view.group = "s";
    moveToGroup(table, row(table, "r1"), groupOfRow(table, "r1").key, { ...group(table, "a"), key: "", cells: {} });
    expect(row(table, "r1").cells.s).toBeUndefined();
    table.view.group = "d";
    moveToGroup(table, row(table, "r1"), groupOfRow(table, "r1").key, group(table, "yes"));
    expect(row(table, "r1").cells.d).toBe(true);
    table.view.group = "n";
    moveToGroup(table, row(table, "r3"), groupOfRow(table, "r3").key, groupOfRow(table, "r1"));
    expect(row(table, "r3").cells.n).toBe("item 10");
  });
});
