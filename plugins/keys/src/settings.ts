// Settings tab: the recommended shortcuts as a cheat sheet, with Apply per row and Apply all.

import { settingsFootnote, settingsHowItWorks, settingsIntro, settingsSection } from "@oddsidian/shared/obsidian";
import { type App, Notice, Platform, type Plugin, PluginSettingTab, Setting, setIcon, setTooltip } from "obsidian";
import { type Binding, formatHotkey, isApplied, planApply, takenBy } from "./hotkeys";
import { ObsidianHotkeys } from "./obsidian-hotkeys";
import { type AlwaysOn, ROWS, type Recommended } from "./recommended";

const mac = Platform.isMacOS;

/** Mac key symbols render small in most fonts: shown a bit bigger. */
const SYMBOLS = /([⌘⌥⇧⌃↑↓←→⌫↩])/;

/** A key as a key cap: "⇧⌘P", "Ctrl+Shift+P", or a few joined by "or" (kept as written). */
function keyLabel(parent: HTMLElement, text: string): void {
  const kbd = parent.createEl("kbd", { cls: "odd-keys-kbd" });
  for (const part of text.split(SYMBOLS)) {
    if (!part) continue;
    if (SYMBOLS.test(part)) kbd.createSpan({ cls: "odd-keys-symbol", text: part });
    else kbd.appendText(part);
  }
}

type Status = { kind: "applied" } | { kind: "todo"; takes: string[] } | { kind: "needs"; what: string };

export class KeysSettingTab extends PluginSettingTab {
  constructor(app: App, plugin: Plugin) {
    super(app, plugin);
  }

  override display(): void {
    const el = this.containerEl;
    el.empty();
    const hk = ObsidianHotkeys.from(this.app);

    settingsIntro(el, "Odd Keys", "Sets up the keyboard shortcuts most people already know, in one click.");
    settingsSection(el, "mine");

    if (!hk) {
      new Setting(el)
        .setName("Can't change shortcuts here")
        .setDesc("This version of Obsidian doesn't let Odd Keys read them. Set them in Settings → Hotkeys.");
    } else {
      const todo = ROWS.filter((r): r is Recommended => r.kind === "apply").filter(
        (r) => this.status(r, hk).kind === "todo"
      );
      new Setting(el)
        .setName("Apply all recommended shortcuts")
        .setDesc(todo.length ? "Sets every shortcut below that isn't set yet." : "All set.")
        .addButton((b) =>
          b
            .setButtonText("Apply all")
            .setCta()
            .setDisabled(todo.length === 0)
            .onClick(() => void this.apply(hk, todo))
        );
    }

    this.table(el, hk);

    settingsHowItWorks(el, [
      [
        "Your shortcuts",
        "Nothing changes until you click Apply. Change or remove them any time in Settings → Hotkeys. They're not shared with the team."
      ],
      ["⌘I", "File info on a picture, video, audio file or 3D model; italic while you type."],
      [
        "Keys for the clicked file",
        "Right after you click a file or folder in the file list, ⌘D, ⌘C and ⌘V act on it. Click in the note and they're editing keys again."
      ]
    ]);
    settingsFootnote(el, "Works with Odd Explorer and Odd Files.");
  }

  private table(el: HTMLElement, hk: ObsidianHotkeys | null) {
    const table = el.createDiv({ cls: "odd-keys-table" }).createEl("table");
    const head = table.createEl("thead").createEl("tr");
    for (const t of ["Key", "What it does", "Status", ""]) head.createEl("th", { text: t });
    const body = table.createEl("tbody");
    for (const row of ROWS) {
      const tr = body.createEl("tr");
      if (row.kind === "always") {
        keyLabel(tr.createEl("td"), mac ? row.keys.mac : row.keys.other);
        tr.createEl("td", { text: row.what });
        const on = this.pluginEnabled(row);
        tr.createEl("td", { cls: on ? "" : "odd-keys-muted", text: on ? "Always on" : `Needs ${row.pluginName}` });
        tr.createEl("td");
        continue;
      }
      const keysCell = tr.createEl("td");
      row.bindings.forEach((b, i) => {
        if (i > 0) keysCell.appendText(" / ");
        keyLabel(keysCell, formatHotkey(b.hotkey, mac));
      });
      tr.createEl("td", { text: row.what });
      const statusCell = tr.createEl("td");
      const action = tr.createEl("td", { cls: "odd-keys-action" });
      if (!hk) {
        statusCell.setText("–");
        continue;
      }
      const status = this.status(row, hk);
      if (status.kind === "applied") {
        statusCell.addClass("odd-keys-applied");
        statusCell.setText("Applied");
      } else if (status.kind === "needs") {
        statusCell.addClass("odd-keys-muted");
        statusCell.setText(`Needs ${status.what}`);
      } else {
        statusCell.setText("Not applied");
        if (status.takes.length) {
          const warn = statusCell.createSpan({ cls: "odd-keys-warning" });
          setIcon(warn, "alert-triangle");
          setTooltip(warn, status.takes.join("\n"));
        }
        action.createEl("button", { text: "Apply" }).onclick = () => void this.apply(hk, [row]);
      }
    }
  }

  private status(row: Recommended, hk: ObsidianHotkeys): Status {
    if (!row.bindings.every((b) => hk.exists(b.command))) return { kind: "needs", what: row.needs };
    const shares = row.shares ?? [];
    if (row.bindings.every((b) => isApplied(b, shares, hk, mac))) return { kind: "applied" };
    const takes = row.bindings.flatMap((b: Binding) =>
      takenBy(b, shares, hk, mac).map((id) => `Takes ${formatHotkey(b.hotkey, mac)} from "${hk.name(id)}"`)
    );
    return { kind: "todo", takes };
  }

  /**
   * Loaded right now. Odd Manager turns team plugins on without saving them in Obsidian's list of
   * enabled plugins, so that list alone misses them.
   */
  private pluginEnabled(row: AlwaysOn): boolean {
    const plugins = (
      this.app as unknown as { plugins?: { plugins?: Record<string, unknown>; enabledPlugins?: Set<string> } }
    ).plugins;
    return !!plugins?.plugins?.[row.plugin] || !!plugins?.enabledPlugins?.has(row.plugin);
  }

  private async apply(hk: ObsidianHotkeys, rows: Recommended[]) {
    const bindings = rows.flatMap((r) => r.bindings.map((binding) => ({ binding, shares: r.shares ?? [] })));
    try {
      await hk.set(planApply(bindings, hk, mac));
    } catch (e) {
      console.error("[odd-keys] saving hotkeys failed", e);
      new Notice("Couldn't save your shortcuts. Try again, or set them in Settings → Hotkeys.");
    }
    this.display();
  }
}
