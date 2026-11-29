import { describe, expect, it } from "vitest";
import {
  PERSON_COLORS,
  colorFor,
  displayFor,
  findPerson,
  initialOf,
  newPersonId,
  parsePerson,
  parsePersonPath,
  personPath,
  serializePerson,
  type Person
} from "./people";

const ada: Person = { id: "ada-k3f9", name: "Ada", initial: "", color: "#0090ff", email: "ada@x.io", github: "ada" };

describe("person ids and paths", () => {
  it("makes a readable id from the name", () => {
    const id = newPersonId(
      "Zoë  O'Brien!",
      () => false,
      () => 0
    );
    expect(id).toBe("zoe-o-brien-aaaa");
    expect(
      newPersonId(
        "✨",
        () => false,
        () => 0
      )
    ).toBe("person-aaaa");
  });
  it("retries until the id is free", () => {
    let n = 0;
    const id = newPersonId(
      "Ada",
      (id) => id === "ada-aaaa",
      () => (n++ < 4 ? 0 : 0.99)
    );
    expect(id).toBe("ada-9999");
  });
  it("round-trips paths", () => {
    expect(parsePersonPath(personPath("ada-k3f9"))).toBe("ada-k3f9");
    expect(parsePersonPath(".people/sub/ada.json")).toBeNull();
    expect(parsePersonPath(".comments/abc.json")).toBeNull();
  });
});

describe("profile files", () => {
  it("round-trips", () => {
    expect(parsePerson(serializePerson(ada))).toEqual(ada);
  });
  it("cleans up what people type", () => {
    const p = parsePerson('{"id":"bo-1234","name":"  Bo ","initial":"bob","color":"red","github":"@bo"}');
    expect(p).toEqual({
      id: "bo-1234",
      name: "Bo",
      initial: "bo",
      color: colorFor("Bo"),
      email: "",
      github: "bo"
    });
  });
  it("rejects files without a name, and broken JSON", () => {
    expect(parsePerson('{"id":"x-1234"}')).toBeNull();
    expect(parsePerson("{")).toBeNull();
    expect(parsePerson('{"name":"Ada"}', "ada-k3f9")?.id).toBe("ada-k3f9");
  });
});

describe("display", () => {
  it("initials", () => {
    expect(initialOf({ name: "ada" })).toBe("A");
    expect(initialOf({ name: "Ada", initial: "al" })).toBe("AL");
    expect(initialOf({ name: "" })).toBe("?");
  });
  it("same name, same palette colour", () => {
    expect(colorFor("Ada")).toBe(colorFor(" ada "));
    expect(PERSON_COLORS).toContain(colorFor("Someone else"));
  });
  it("finds a profile by id, then by name", () => {
    const renamed = { ...ada, name: "Ada L." };
    expect(findPerson([renamed], { id: "ada-k3f9", name: "Ada" })).toBe(renamed);
    expect(findPerson([ada], { name: "ADA" })).toBe(ada);
    expect(findPerson([ada], { id: "nope-0000", name: "Bo" })).toBeNull();
  });
  it("falls back to the stored name", () => {
    expect(displayFor([ada], { name: "Ada" })).toMatchObject({ name: "Ada", initial: "A", color: "#0090ff" });
    expect(displayFor([], { name: "Bo" })).toMatchObject({ name: "Bo", initial: "B", person: null });
    expect(displayFor([], {}).name).toBe("Someone");
  });
});
