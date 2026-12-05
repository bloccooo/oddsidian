// Obsidian's hotkey settings, through its private `app.hotkeyManager` and `app.commands`
// (guarded: if Obsidian changes them, the settings tab says so and nothing is written).
//
// What Settings → Hotkeys does: the user's own keys (hotkeys.json, personal, not committed)
// replace a command's default keys; an empty list means "no key".

import type { App } from "obsidian";
import type { Hotkey, Hotkeys } from "./hotkeys";

interface HotkeyManager {
  customKeys: Record<string, Hotkey[]>;
  getHotkeys(id: string): Hotkey[] | undefined;
  getDefaultHotkeys(id: string): Hotkey[] | undefined;
  setHotkeys(id: string, keys: Hotkey[]): void;
  save(): Promise<void>;
}

interface Commands {
  commands: Record<string, { name?: string }>;
}

export class ObsidianHotkeys implements Hotkeys {
  private constructor(
    private readonly manager: HotkeyManager,
    private readonly registry: Commands
  ) {}

  /** Null when this Obsidian version doesn't have the private bits we use. */
  static from(app: App): ObsidianHotkeys | null {
    const a = app as unknown as { hotkeyManager?: Partial<HotkeyManager>; commands?: Partial<Commands> };
    const m = a.hotkeyManager;
    const c = a.commands;
    const ok =
      m &&
      typeof m.getHotkeys === "function" &&
      typeof m.getDefaultHotkeys === "function" &&
      typeof m.setHotkeys === "function" &&
      typeof m.save === "function" &&
      typeof m.customKeys === "object" &&
      c &&
      typeof c.commands === "object";
    return ok ? new ObsidianHotkeys(m as HotkeyManager, c as Commands) : null;
  }

  commandIds(): string[] {
    return [...new Set([...Object.keys(this.registry.commands), ...Object.keys(this.manager.customKeys)])];
  }

  exists(command: string): boolean {
    return command in this.registry.commands;
  }

  name(command: string): string {
    return this.registry.commands[command]?.name ?? command;
  }

  keysOf(command: string): Hotkey[] {
    const keys = this.manager.getHotkeys(command) ?? this.manager.getDefaultHotkeys(command) ?? [];
    return keys.filter((h): h is Hotkey => !!h && typeof h.key === "string" && Array.isArray(h.modifiers));
  }

  /** Writes new key lists into the user's own hotkeys and saves them. */
  async set(changes: Map<string, Hotkey[]>): Promise<void> {
    for (const [id, keys] of changes) this.manager.setHotkeys(id, keys);
    await this.manager.save();
  }
}
