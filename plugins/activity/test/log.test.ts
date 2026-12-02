import { describe, expect, it } from "vitest";
import {
  describeVersionChange,
  diffLock,
  diffManager,
  parseLog,
  pathKind,
  pluginName,
  settingsLabel
} from "../src/log";

describe("parseLog", () => {
  it("reads commits, renames and odd paths", () => {
    const out =
      "\x1eaaaaaaa1\x1f1796231980\x1fa@x.io\x1fAda X\x1fthird\0\nM\0.obsidian/team-plugins.json\0D\0c.md\0" +
      "\x1ebbbbbbb2\x1f1796231970\x1fa@x.io\x1fAda X\x1fsecond\0\nR100\0Art/Con cepts/ü 1.md\0Art/b.md\0A\0c.md\0C075\0x.md\0y.md\0" +
      "\x1eccccccc3\x1f1796231960\x1fb@x.io\x1fSam\x1fMerge\0";
    const commits = parseLog(out);
    expect(commits.map((c) => c.hash)).toEqual(["aaaaaaa1", "bbbbbbb2", "ccccccc3"]);
    expect(commits[0]).toMatchObject({ at: 1796231980_000, email: "a@x.io", name: "Ada X", subject: "third" });
    expect(commits[0]!.files).toEqual([
      { status: "M", path: ".obsidian/team-plugins.json" },
      { status: "D", path: "c.md" }
    ]);
    expect(commits[1]!.files).toEqual([
      { status: "R", path: "Art/b.md", from: "Art/Con cepts/ü 1.md" },
      { status: "A", path: "c.md" },
      { status: "A", path: "y.md" }
    ]);
    expect(commits[2]!.files).toEqual([]);
  });
});

describe("paths", () => {
  it("sorts paths into kinds", () => {
    expect(pathKind("Lore/Hero.md")).toBe("file");
    expect(pathKind(".obsidian/team-plugins.json")).toBe("lock");
    expect(pathKind(".obsidian/plugins/odd-manager/manifest.json")).toBe("manager");
    expect(pathKind(".obsidian/plugins/odd-manager/main.js")).toBe("ignored");
    expect(pathKind(".obsidian/plugins/odd-table/data.json")).toBe("settings");
    expect(pathKind(".obsidian/app.json")).toBe("settings");
    expect(pathKind(".obsidian/snippets/wide.css")).toBe("settings");
    expect(pathKind(".gitattributes")).toBe("settings");
    expect(pathKind(".comments/abc123.json")).toBe("ignored");
    expect(pathKind(".people/ada-k3f9.json")).toBe("ignored");
    expect(pathKind("Art/.hidden/x.png")).toBe("ignored");
  });

  it("names settings in plain words", () => {
    expect(settingsLabel(".obsidian/app.json")).toBe("editor, links & files");
    expect(settingsLabel(".obsidian/plugins/odd-table/data.json")).toBe("Odd Table settings");
    expect(settingsLabel(".obsidian/snippets/wide.css")).toBe("style snippet “wide”");
    expect(pluginName("odd-git-sync")).toBe("Odd Git Sync");
  });
});

describe("plugin versions", () => {
  it("diffs the lock file", () => {
    const before = '{"odd-table":"0.1.0","odd-old":"1.0.0"}';
    const after = '{\n  "odd-table": "0.2.0",\n  "odd-new": "0.1.0"\n}';
    const changes = diffLock(before, after);
    expect(changes).toEqual([
      { id: "odd-new", to: "0.1.0" },
      { id: "odd-old", from: "1.0.0" },
      { id: "odd-table", from: "0.1.0", to: "0.2.0" }
    ]);
    expect(changes.map(describeVersionChange)).toEqual([
      "Odd New 0.1.0 (new)",
      "Odd Old (removed)",
      "Odd Table 0.1.0 → 0.2.0"
    ]);
    expect(diffLock(null, '{"odd-table":"0.1.0"}')).toEqual([{ id: "odd-table", to: "0.1.0" }]);
    expect(diffLock("broken", "{}")).toEqual([]);
  });

  it("diffs Odd Manager's manifest", () => {
    expect(diffManager('{"version":"0.2.2"}', '{"version":"0.2.3"}')).toEqual([
      { id: "odd-manager", from: "0.2.2", to: "0.2.3" }
    ]);
    expect(diffManager('{"version":"0.2.2"}', '{"version":"0.2.2"}')).toEqual([]);
  });
});
