import { describe, expect, it } from "vitest";
import { isCommentPath, isSettingsPath, pluginName, settingsLabel } from "./vault-files";

describe("vault files", () => {
  it("names hidden files in plain words", () => {
    expect(settingsLabel(".obsidian/app.json")).toBe("Editor, links & files");
    expect(settingsLabel(".obsidian/team-plugins.json")).toBe("Team plugin versions");
    expect(settingsLabel(".obsidian/plugins/odd-table/data.json")).toBe("Odd Table settings");
    expect(settingsLabel(".obsidian/snippets/wide.css")).toBe("Style snippet “wide”");
    expect(settingsLabel(".obsidian/daily-notes.json")).toBe("Daily notes settings");
    expect(settingsLabel(".comments/archive/abc123.json")).toBe("Resolved comment");
    expect(settingsLabel(".comments/abc123.json")).toBe("Comment");
    expect(settingsLabel(".people/ada-k3f9.json")).toBe("Team profile");
    expect(settingsLabel(".shares/press-kit.json")).toBe("Share");
    expect(settingsLabel(".obsidian/plugins/odd-table/main.js")).toBeNull();
    expect(pluginName("odd-git-sync")).toBe("Odd Git Sync");
  });

  it("sorts paths", () => {
    expect(isCommentPath(".comments/x.json")).toBe(true);
    expect(isCommentPath(".commentsx/x.json")).toBe(false);
    expect(isSettingsPath("Art/.hidden/x.png")).toBe(true);
    expect(isSettingsPath("Art/x.png")).toBe(false);
  });
});
