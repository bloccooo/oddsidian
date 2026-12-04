import { describe, expect, it } from "vitest";
import type { Column } from "@oddsidian/shared/table";
import { neighbour } from "../src/navigation";

const col = (id: string, type: Column["type"]) => ({ id, name: id, type, options: [] }) as unknown as Column;
const columns = [col("a", "text"), col("b", "checkbox"), col("c", "date"), col("d", "tags")];
const order = ["r1", "r2", "r3"];

describe("neighbour", () => {
  it("Enter and Shift+Enter move down and up in the same column", () => {
    expect(neighbour(order, columns, "r1", "c", "down")).toEqual({ row: "r2", col: "c" });
    expect(neighbour(order, columns, "r2", "c", "up")).toEqual({ row: "r1", col: "c" });
    expect(neighbour(order, columns, "r3", "c", "down")).toBeNull();
  });

  it("Tab skips checkboxes and wraps to the next row", () => {
    expect(neighbour(order, columns, "r1", "a", "right")).toEqual({ row: "r1", col: "c" });
    expect(neighbour(order, columns, "r1", "d", "right")).toEqual({ row: "r2", col: "a" });
    expect(neighbour(order, columns, "r2", "a", "left")).toEqual({ row: "r1", col: "d" });
    expect(neighbour(order, columns, "r3", "d", "right")).toBeNull();
  });

  it("a row that isn't shown goes nowhere", () => {
    expect(neighbour(order, columns, "hidden", "a", "down")).toBeNull();
  });
});
