import { describe, expect, it } from "vitest";
import { type Adapter, PeopleStore } from "../src/store";

function fakeAdapter(files: Record<string, string> = {}): Adapter & { files: Record<string, string> } {
  const dirs = new Set<string>(Object.keys(files).map((f) => f.split("/").slice(0, -1).join("/")));
  return {
    files,
    exists: async (p) => p in files || dirs.has(p),
    list: async (p) => ({ files: Object.keys(files).filter((f) => f.startsWith(`${p}/`)), folders: [] }),
    read: async (p) => {
      if (!(p in files)) throw new Error("missing");
      return files[p]!;
    },
    write: async (p, d) => {
      files[p] = d;
    },
    mkdir: async (p) => {
      dirs.add(p);
    },
    remove: async (p) => {
      delete files[p];
    }
  };
}

describe("PeopleStore", () => {
  it("loads profiles, ignores other files and tells when something changed", async () => {
    const a = fakeAdapter({
      ".people/bo-1111.json": '{"id":"bo-1111","name":"Bo"}',
      ".people/ada-2222.json": '{"name":"Ada","color":"#0090ff"}',
      ".people/broken.json": "{",
      ".people/notes.txt": "x"
    });
    const s = new PeopleStore(a);
    let changes = 0;
    s.onChange(() => changes++);
    await s.scan();
    expect(s.all().map((p) => p.name)).toEqual(["Ada", "Bo"]);
    expect(s.get("ada-2222")?.color).toBe("#0090ff");
    expect(changes).toBe(1);
    await s.scan();
    expect(changes).toBe(1);
    a.files[".people/bo-1111.json"] = '{"id":"bo-1111","name":"Bob"}';
    await s.scan();
    expect(s.get("bo-1111")?.name).toBe("Bob");
    expect(changes).toBe(2);
    delete a.files[".people/bo-1111.json"];
    await s.scan();
    expect(s.get("bo-1111")).toBeNull();
    expect(changes).toBe(3);
  });

  it("saves into .people/, creating the folder", async () => {
    const a = fakeAdapter();
    const s = new PeopleStore(a);
    await s.scan();
    const id = s.newId("Ada Lovelace");
    expect(id).toMatch(/^ada-lovelace-[a-z0-9]{4}$/);
    await s.save({ id, name: "Ada Lovelace", initial: "", color: "#0090ff", email: "a@x.io", github: "" });
    expect(JSON.parse(a.files[`.people/${id}.json`]!)).toMatchObject({ id, name: "Ada Lovelace" });
    expect(s.get(id)?.email).toBe("a@x.io");
  });
});
