import { type FileManager, TFile, TFolder } from "obsidian";
import type ExplorerPlugin from "../main";

type GetNewFileParent = FileManager["getNewFileParent"];
/** Private: Obsidian's New folder button and command call it with no folder (or the root). */
type CreateNewFolder = (parent?: TFolder | null) => Promise<TFolder | null>;
type ExecuteCommand = (command: { id?: string }, ...rest: unknown[]) => unknown;

/** Obsidian's own New note / New folder commands (⌘N…): placed like the buttons. */
const CORE_NEW_COMMANDS = new Set(["file-explorer:new-file", "file-explorer:new-folder"]);

/**
 * Where new files go: next to what you last clicked in the file list or last opened (a folder
 * → inside it; a file → in its folder). Used by the New… menu, and by Obsidian's own New note /
 * New folder buttons and commands (⌘N, palette): for that one click or command, Obsidian's
 * "where do new files go" answer is swapped for ours (private DOM + short-lived patches; if
 * Obsidian changes, its own setting applies).
 */
export class CurrentPlace {
  private lastPath: string | null = null;
  private forButton = false;
  private original: GetNewFileParent | null = null;
  private originalNewFolder: CreateNewFolder | null = null;
  private originalExecute: ExecuteCommand | null = null;

  constructor(private readonly plugin: ExplorerPlugin) {}

  load() {
    const { app } = this.plugin;
    this.plugin.registerEvent(app.workspace.on("file-open", (f) => f && (this.lastPath = f.path)));
    this.plugin.registerEvent(app.vault.on("rename", (f, old) => old === this.lastPath && (this.lastPath = f.path)));
    this.plugin.registerDomEvent(
      document,
      "pointerdown",
      (e) => {
        const target = e.target as HTMLElement | null;
        if (!target?.closest?.('.workspace-leaf-content[data-type="file-explorer"]')) return;
        const item = target.closest(".nav-file-title, .nav-folder-title");
        const path = item?.getAttribute("data-path");
        if (path) this.lastPath = path;
        else if (isNewNoteOrFolderButton(target)) this.arm();
      },
      true
    );
    this.patch();
  }

  unload() {
    if (this.original) this.plugin.app.fileManager.getNewFileParent = this.original;
    this.original = null;
    if (this.originalNewFolder) this.fileManager().createNewFolder = this.originalNewFolder;
    this.originalNewFolder = null;
    const commands = this.commands();
    if (commands && this.originalExecute) commands.executeCommand = this.originalExecute;
    this.originalExecute = null;
  }

  folder(): TFolder {
    const { app } = this.plugin;
    const toFolder = (f: unknown): TFolder | null => (f instanceof TFolder ? f : f instanceof TFile ? f.parent : null);
    const last = this.lastPath ? app.vault.getAbstractFileByPath(this.lastPath) : null;
    return toFolder(last) ?? toFolder(app.workspace.getActiveFile()) ?? app.vault.getRoot();
  }

  /** The next New note / New folder goes in `folder()` (for 1.5 s). */
  arm() {
    this.forButton = true;
    window.setTimeout(() => (this.forButton = false), 1500);
  }

  /** Obsidian's private command registry (hotkeys and the palette both go through it). */
  private commands(): { executeCommand?: ExecuteCommand } | null {
    return (this.plugin.app as unknown as { commands?: { executeCommand?: ExecuteCommand } }).commands ?? null;
  }

  private patchCommands() {
    const commands = this.commands();
    const original = commands?.executeCommand;
    if (!commands || typeof original !== "function") return;
    this.originalExecute = original;
    commands.executeCommand = (command, ...rest) => {
      if (command?.id && CORE_NEW_COMMANDS.has(command.id)) this.arm();
      return original.call(commands, command, ...rest);
    };
  }

  private fileManager(): { createNewFolder?: CreateNewFolder } {
    return this.plugin.app.fileManager as unknown as { createNewFolder?: CreateNewFolder };
  }

  /** New folder doesn't ask getNewFileParent: it passes no folder (→ vault root). */
  private patchNewFolder() {
    const fm = this.fileManager();
    const original = fm.createNewFolder;
    if (typeof original !== "function") return;
    this.originalNewFolder = original;
    fm.createNewFolder = (parent?: TFolder | null) => {
      if (this.forButton && (!parent || parent.isRoot())) {
        this.forButton = false;
        return original.call(fm, this.folder());
      }
      return original.call(fm, parent);
    };
  }

  private patch() {
    this.patchCommands();
    this.patchNewFolder();
    const fm = this.plugin.app.fileManager;
    if (typeof fm.getNewFileParent !== "function") return;
    const original = fm.getNewFileParent;
    this.original = original;
    fm.getNewFileParent = (sourcePath: string, newFilePath?: string) => {
      if (this.forButton) {
        this.forButton = false;
        return this.folder();
      }
      return original.call(fm, sourcePath, newFilePath);
    };
  }
}

/**
 * Obsidian's New note / New folder buttons: by English label, else the first two of Obsidian's
 * own buttons (New note, New folder, Sort, Auto-reveal, Collapse).
 */
function isNewNoteOrFolderButton(target: HTMLElement): boolean {
  const button = target.closest<HTMLElement>(".nav-action-button");
  const bar = button?.closest(".nav-buttons-container");
  if (!button || !bar) return false;
  const label = button.getAttribute("aria-label");
  if (label === "New note" || label === "New folder") return true;
  const own = Array.from(bar.querySelectorAll<HTMLElement>(".nav-action-button")).filter(
    (b) => !Array.from(b.classList).some((c) => c.startsWith("odd-"))
  );
  return own.length >= 4 && (own[0] === button || own[1] === button);
}
