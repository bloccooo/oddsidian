import { describe, expect, it } from "vitest";
import { peopleTooltip } from "../src/people-tooltip";

const names: Record<string, string> = { p1: "Pietro", a1: "Ada", b1: "Bo" };
const nameOf = (id: string) => names[id] ?? id;

describe("peopleTooltip", () => {
  it("groups teammates by how their avatar looks, you first", () => {
    const others = [
      { person: "p1", status: "active" as const },
      { person: "a1", status: "idle" as const },
      { person: "b1", status: "offline" as const }
    ];
    expect(peopleTooltip("Luca", others, nameOf, "Connected.")).toBe(
      "Here: Luca (you), Pietro\nAway (faded): Ada\nOffline (grey): Bo"
    );
  });

  it("skips empty groups", () => {
    expect(peopleTooltip("Luca", [{ person: "a1", status: "idle" }], nameOf, "Connected.")).toBe(
      "Here: Luca (you)\nAway (faded): Ada"
    );
  });

  it("says why nobody else shows", () => {
    expect(peopleTooltip("Luca", [], nameOf, "Paste the team token.")).toBe(
      "Here: Luca (you)\nNobody else here. Paste the team token."
    );
  });

  it("without Odd Presence, just you", () => {
    expect(peopleTooltip("Luca", [], nameOf, null)).toBe("You (Luca)");
  });
});
