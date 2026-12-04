import { describe, expect, it } from "vitest";
import { resultProblem } from "../src/resolve/check";

describe("resultProblem", () => {
  const table =
    '{"oddTable":1}\n{"column":"c1","name":"A","type":"text"}\n{"row":"r1","c1":"x"}\n{"row":"r2","c1":"y"}\n';

  it("accepts a valid table, including two rows kept from both sides", () => {
    expect(resultProblem("Tasks.table", table)).toBeNull();
  });

  it("refuses a table with a broken line, and says which", () => {
    expect(resultProblem("Tasks.table", table.replace('"y"}', '"y"'))).toMatch(/valid table.*Line 4/);
  });

  it("leaves other files alone", () => {
    expect(resultProblem("notes.md", "{oops")).toBeNull();
  });
});
