// Obsidian's private embed registry: one "creator" per file extension. Obsidian uses it wherever
// it shows a file inside something else: ![[x]] in a note, link hover previews and canvas cards.
// Guarded: if a future Obsidian drops it, those places just show the file name, as before.
import type { App, Component, TFile } from "obsidian";

export interface EmbedContext {
  app: App;
  containerEl: HTMLElement;
}

export type EmbedCreator = (ctx: EmbedContext, file: TFile, subpath: string) => Component;

interface EmbedRegistry {
  registerExtension?: (ext: string, creator: EmbedCreator) => void;
  unregisterExtension?: (ext: string) => void;
}

/**
 * Registers `creator` for each extension. One already taken (by Obsidian or another plugin) is
 * skipped without breaking the rest. Returns the cleanup, or null if the registry isn't there.
 */
export function registerEmbeds(app: App, extensions: string[], creator: EmbedCreator): (() => void) | null {
  const registry = (app as unknown as { embedRegistry?: EmbedRegistry }).embedRegistry;
  if (!registry?.registerExtension || !registry.unregisterExtension) return null;
  const done: string[] = [];
  for (const ext of extensions) {
    try {
      registry.registerExtension(ext, creator);
      done.push(ext);
    } catch {
      console.warn(`[odd-files] .${ext} previews are already handled elsewhere; skipping.`);
    }
  }
  return () => {
    for (const ext of done) registry.unregisterExtension?.(ext);
  };
}
