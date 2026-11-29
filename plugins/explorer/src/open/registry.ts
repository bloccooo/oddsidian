import type { App } from "obsidian";

/** Obsidian's private view registry (guarded). */
interface ViewRegistry {
  getTypeByExtension?: (ext: string) => string | undefined;
  typeByExtension?: Record<string, string>;
  viewByType?: Record<string, unknown>;
}

function registry(app: App): ViewRegistry | null {
  return (app as unknown as { viewRegistry?: ViewRegistry }).viewRegistry ?? null;
}

/**
 * The view Obsidian (or a plugin) uses for this extension, null if none (Obsidian would hand
 * the file to another app), or "unknown" if the registry can't be read.
 */
export function viewTypeForExtension(app: App, extension: string): string | null {
  const reg = registry(app);
  if (!reg) return "unknown";
  const ext = extension.toLowerCase();
  return reg.getTypeByExtension?.(ext) ?? reg.typeByExtension?.[ext] ?? null;
}

export function hasViewType(app: App, type: string): boolean {
  return !!registry(app)?.viewByType?.[type];
}
