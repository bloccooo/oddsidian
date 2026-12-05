import { describe, expect, it } from "vitest";
import { type Hotkey, type Hotkeys, formatHotkey, isApplied, planApply, sameHotkey, takenBy } from "../src/hotkeys";
import { ROWS } from "../src/recommended";

const k = (key: string, ...modifiers: string[]): Hotkey => ({ modifiers, key });

/** A fake Obsidian: every command's current keys. */
function fake(keys: Record<string, Hotkey[]>): Hotkeys {
  return {
    commandIds: () => Object.keys(keys),
    exists: (id) => id in keys,
    name: (id) => id,
    keysOf: (id) => keys[id] ?? []
  };
}

describe("sameHotkey", () => {
  it("treats Mod as ⌘ on a Mac and Ctrl elsewhere, ignoring order and letter case", () => {
    expect(sameHotkey(k("P", "Mod", "Shift"), k("p", "Shift", "Meta"), true)).toBe(true);
    expect(sameHotkey(k("P", "Mod"), k("P", "Meta"), false)).toBe(false);
    expect(sameHotkey(k("P", "Mod"), k("P", "Ctrl"), false)).toBe(true);
    expect(sameHotkey(k("P", "Mod"), k("P", "Mod", "Shift"), true)).toBe(false);
  });
});

describe("formatHotkey", () => {
  it("uses symbols on a Mac and words elsewhere", () => {
    expect(formatHotkey(k("P", "Mod", "Shift"), true)).toBe("⇧⌘P");
    expect(formatHotkey(k("ArrowUp", "Mod", "Alt"), true)).toBe("⌥⌘↑");
    expect(formatHotkey(k("P", "Mod", "Shift"), false)).toBe("Ctrl+Shift+P");
    expect(formatHotkey(k("ArrowDown", "Alt"), false)).toBe("Alt+ArrowDown");
  });
});

describe("applying", () => {
  const quickSwitcher = { command: "switcher:open", hotkey: k("P", "Mod") };

  it("adds the key next to the command's own and takes it from the other command", () => {
    const hk = fake({ "switcher:open": [k("O", "Mod")], "command-palette:open": [k("P", "Mod")] });
    expect(takenBy(quickSwitcher, [], hk, true)).toEqual(["command-palette:open"]);
    expect(isApplied(quickSwitcher, [], hk, true)).toBe(false);
    const plan = planApply([{ binding: quickSwitcher, shares: [] }], hk, true);
    expect(plan.get("switcher:open")).toEqual([k("O", "Mod"), k("P", "Mod")]);
    expect(plan.get("command-palette:open")).toEqual([]);
  });

  it("leaves commands it shares the key with alone", () => {
    const fileInfo = { command: "odd-files:show-file-info", hotkey: k("I", "Mod") };
    const hk = fake({ "odd-files:show-file-info": [], "editor:toggle-italics": [k("I", "Mod")] });
    const plan = planApply([{ binding: fileInfo, shares: ["editor:toggle-italics"] }], hk, true);
    expect([...plan.keys()]).toEqual(["odd-files:show-file-info"]);
    const after = fake({ "odd-files:show-file-info": [k("I", "Mod")], "editor:toggle-italics": [k("I", "Mod")] });
    expect(isApplied(fileInfo, ["editor:toggle-italics"], after, true)).toBe(true);
  });

  it("changes nothing for a key already set", () => {
    const hk = fake({ "switcher:open": [k("P", "Meta")] });
    expect(isApplied(quickSwitcher, [], hk, true)).toBe(true);
    expect(planApply([{ binding: quickSwitcher, shares: [] }], hk, true).size).toBe(0);
  });

  it("sees earlier bindings of the same batch (two keys on one command)", () => {
    const hk = fake({ "switcher:open": [] });
    const plan = planApply(
      [
        { binding: quickSwitcher, shares: [] },
        { binding: { command: "switcher:open", hotkey: k("O", "Mod") }, shares: [] }
      ],
      hk,
      true
    );
    expect(plan.get("switcher:open")).toEqual([k("P", "Mod"), k("O", "Mod")]);
  });

  it("applying every row leaves each key on one command (or the shared ones)", () => {
    const rows = ROWS.flatMap((r) => (r.kind === "apply" ? [r] : []));
    const ids = new Set(rows.flatMap((r) => r.bindings.map((b) => b.command)));
    const keys: Record<string, Hotkey[]> = {
      "editor:delete-paragraph": [k("D", "Mod")],
      "editor:toggle-italics": [k("I", "Mod")]
    };
    for (const id of ids) keys[id] ??= [];
    const plan = planApply(
      rows.flatMap((r) => r.bindings.map((binding) => ({ binding, shares: r.shares ?? [] }))),
      fake(keys),
      true
    );
    for (const [id, v] of plan) keys[id] = v;
    expect(keys["editor:delete-paragraph"]).toEqual([]);
    expect(keys["editor:toggle-italics"]).toEqual([k("I", "Mod")]);
    for (const r of rows) for (const b of r.bindings) expect(isApplied(b, r.shares ?? [], fake(keys), true)).toBe(true);
  });
});
