import { parseShare } from "@oddsidian/shared";
import { describe, expect, it } from "vitest";
import { type Adapter, ShareStore } from "../src/store";

function fakeAdapter() {
  const files = new Map<string, string>();
  const adapter: Adapter = {
    exists: async (p) => files.has(p) || [...files.keys()].some((f) => f.startsWith(`${p}/`)),
    list: async (p) => ({ files: [...files.keys()].filter((f) => f.startsWith(`${p}/`)), folders: [] }),
    read: async (p) => {
      const t = files.get(p);
      if (t === undefined) throw new Error("missing");
      return t;
    },
    write: async (p, d) => void files.set(p, d),
    mkdir: async () => {},
    remove: async (p) => void files.delete(p)
  };
  return { files, adapter };
}

describe("ShareStore", () => {
  it("creates, updates, renames and deletes shares", async () => {
    const { files, adapter } = fakeAdapter();
    const store = new ShareStore(adapter, () => new Date("2026-11-30T10:00:00Z"));
    let changes = 0;
    store.onChange(() => changes++);

    const a = await store.create("Press kit", ["Press/a.md", "Press"], "ada-k3f9");
    expect(a.slug).toBe("press-kit");
    expect(a.paths).toEqual(["Press"]);
    expect(a.createdAt).toBe("2026-11-30T10:00:00.000Z");
    expect(parseShare(files.get(".shares/press-kit.json")!, "press-kit")).toEqual(a);

    const b = await store.create("Press kit", ["Design/Combat.md"], "");
    expect(b.slug).toBe("press-kit-2");
    expect(store.containing("Press/x/y.png").map((c) => c.via)).toEqual(["Press"]);
    expect(store.sharedPaths()).toEqual(new Set(["Press", "Design/Combat.md"]));

    expect(await store.renamed("Design", "GDD")).toEqual([".shares/press-kit-2.json"]);
    expect(store.get("press-kit-2")!.paths).toEqual(["GDD/Combat.md"]);

    await store.delete("press-kit");
    expect(files.has(".shares/press-kit.json")).toBe(false);
    expect(store.all().map((s) => s.slug)).toEqual(["press-kit-2"]);
    expect(changes).toBeGreaterThanOrEqual(4);
  });

  it("picks up teammates' share files on scan", async () => {
    const { files, adapter } = fakeAdapter();
    const store = new ShareStore(adapter);
    files.set(".shares/kit.json", JSON.stringify({ name: "Kit", token: "abcdefghijklmnop", paths: ["A"] }));
    files.set(".shares/broken.json", "{");
    await store.scan();
    expect(store.all().map((s) => s.name)).toEqual(["Kit"]);
  });
});
