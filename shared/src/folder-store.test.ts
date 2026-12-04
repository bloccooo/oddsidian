import { describe, expect, it } from "vitest";
import { FolderStore, type VaultAdapter, coalesce } from "./folder-store";

interface Note {
  id: string;
  text: string;
}

function fakeAdapter() {
  const files = new Map<string, string>();
  const adapter: VaultAdapter = {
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

function noteStore(adapter: VaultAdapter) {
  return new FolderStore<Note>(adapter, {
    dir: ".notes",
    keyOfPath: (p) => /^\.notes\/([a-z]+)\.json$/.exec(p)?.[1] ?? null,
    pathOf: (id) => `.notes/${id}.json`,
    keyOf: (n) => n.id,
    parse: (text, id) => {
      try {
        return { ...(JSON.parse(text) as Note), id };
      } catch {
        return null;
      }
    },
    serialize: (n) => JSON.stringify(n)
  });
}

describe("FolderStore", () => {
  it("scans, notices real changes only, saves and deletes", async () => {
    const { files, adapter } = fakeAdapter();
    files.set(".notes/a.json", '{"text":"one"}');
    files.set(".notes/broken.json", "{");
    files.set(".notes/x.txt", "ignored");
    const store = noteStore(adapter);
    let changes = 0;
    store.onChange(() => changes++);

    await store.scan();
    expect(store.values()).toEqual([{ id: "a", text: "one" }]);
    expect(changes).toBe(1);
    await store.scan();
    expect(changes).toBe(1);

    expect(await store.save({ id: "b", text: "two" })).toBe(".notes/b.json");
    expect(files.get(".notes/b.json")).toBe('{"id":"b","text":"two"}');
    expect(changes).toBe(2);
    await store.save({ id: "b", text: "two" });
    expect(changes).toBe(2);

    await store.delete("a");
    expect(files.has(".notes/a.json")).toBe(false);
    expect(store.has("a")).toBe(false);
    expect(changes).toBe(3);
  });
});

describe("coalesce", () => {
  it("runs once more for calls made during a run, never twice at once", async () => {
    let runs = 0;
    let active = 0;
    let maxActive = 0;
    const scan = coalesce(async () => {
      runs++;
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    });
    await Promise.all([scan(), scan(), scan()]);
    expect(runs).toBe(2);
    expect(maxActive).toBe(1);
    await scan();
    expect(runs).toBe(3);
  });
});
