import { type App, TFile, TFolder } from "obsidian";
import { availablePath, mediaFolderName, nearestMediaFolder } from "./folder";

type FileManagerPick = (filename: string, sourcePath?: string) => Promise<string>;
/** Private: what FileManager.getAvailablePathForAttachment calls in Obsidian itself. */
type VaultPick = (basename: string, extension: string, source: TFile | null) => Promise<string>;

/**
 * Files added to a note (paste, drop, Odd Sketch…) go to the closest "Media" folder above the
 * note instead of always the one at the vault root. Wraps Obsidian's "where does a new
 * attachment go" step, so Obsidian's own paste/drop, Odd Images and other Odd plugins all
 * follow it. Returns the undo (puts Obsidian's own back).
 */
export function useNearestMediaFolder(app: App): () => void {
  const undo: (() => void)[] = [];

  /** Our folder for this note, or null to let Obsidian decide. */
  const pick = (filename: string, sourcePath: string | undefined): string | null => {
    const name = mediaFolderName(
      (app.vault as unknown as { getConfig?(k: string): unknown }).getConfig?.("attachmentFolderPath")
    );
    if (!name || !sourcePath) return null;
    const isFolder = (p: string) => app.vault.getAbstractFileByPath(p) instanceof TFolder;
    const folder = nearestMediaFolder(sourcePath, name, isFolder);
    if (!folder) return null;
    return availablePath(folder, filename, (p) => app.vault.getAbstractFileByPath(p) !== null);
  };

  const fileManager = app.fileManager as unknown as { getAvailablePathForAttachment: FileManagerPick };
  const ownFm = fileManager.getAvailablePathForAttachment;
  const patchedFm: FileManagerPick = function (this: unknown, filename, sourcePath) {
    return Promise.resolve(pick(filename, sourcePath) ?? ownFm.call(this, filename, sourcePath));
  };
  fileManager.getAvailablePathForAttachment = patchedFm;
  undo.push(() => {
    if (fileManager.getAvailablePathForAttachment === patchedFm) fileManager.getAvailablePathForAttachment = ownFm;
  });

  // Guarded: older code paths in Obsidian call the vault's version directly.
  const vault = app.vault as unknown as { getAvailablePathForAttachments?: VaultPick };
  const ownVault = vault.getAvailablePathForAttachments;
  if (typeof ownVault === "function") {
    const patchedVault: VaultPick = function (this: unknown, basename, extension, source) {
      const filename = extension ? `${basename}.${extension}` : basename;
      const path = source instanceof TFile ? pick(filename, source.path) : null;
      return Promise.resolve(path ?? ownVault.call(this, basename, extension, source));
    };
    vault.getAvailablePathForAttachments = patchedVault;
    undo.push(() => {
      if (vault.getAvailablePathForAttachments === patchedVault) vault.getAvailablePathForAttachments = ownVault;
    });
  }

  return () => undo.forEach((u) => u());
}
