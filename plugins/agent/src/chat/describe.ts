// One plain-language line per tool call ("Edited Meeting notes.md"). No `obsidian` imports.
import path from "node:path";
import { vaultRelative } from "./rules";

export interface ToolLine {
  /** "Edited", "Read", "Ran a command"… */
  verb: string;
  /** The file it's about: `vaultPath` is set when it's inside the vault (clickable). */
  file?: { label: string; vaultPath: string | null };
  /** Short extra text shown after the verb (a search, a command, a web address). */
  detail?: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** One line, cut at `max` characters. */
export function shorten(text: string, max = 80): string {
  const line = text.trim().split("\n")[0] ?? "";
  const more = line.length > max || text.trim().includes("\n");
  return more ? `${line.slice(0, max).trimEnd()}…` : line;
}

function fileRef(vaultRoot: string, file: string): ToolLine["file"] {
  const vaultPath = vaultRelative(vaultRoot, file);
  return { label: path.basename(file), vaultPath };
}

export function describeTool(name: string, input: Record<string, unknown>, vaultRoot: string): ToolLine {
  const file = str(input.file_path) || str(input.notebook_path);
  switch (name) {
    case "Read":
      return { verb: "Read", file: fileRef(vaultRoot, file) };
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return { verb: "Edited", file: fileRef(vaultRoot, file) };
    case "Write":
      return { verb: "Wrote", file: fileRef(vaultRoot, file) };
    case "Glob":
      return { verb: "Looked for files", detail: str(input.pattern) };
    case "Grep":
      return { verb: "Searched for", detail: `“${shorten(str(input.pattern), 60)}”` };
    case "LS":
      return { verb: "Looked in a folder", detail: str(input.path) };
    case "Bash":
    case "PowerShell":
      return { verb: "Ran a command", detail: shorten(str(input.description) || str(input.command)) };
    case "BashOutput":
      return { verb: "Checked a running command" };
    case "KillShell":
    case "KillBash":
      return { verb: "Stopped a running command" };
    case "WebSearch":
      return { verb: "Searched the web for", detail: `“${shorten(str(input.query), 60)}”` };
    case "WebFetch":
      return { verb: "Read a web page", detail: shorten(str(input.url), 60) };
    case "TodoWrite":
      return { verb: "Updated its to-do list" };
    case "Task":
    case "Agent":
      return { verb: "Asked a helper to", detail: shorten(str(input.description), 60).toLowerCase() };
    default: {
      const addOn = addOnTool(name);
      return { verb: addOn ? `Used ${addOn.addOn}: ${addOn.action}` : `Used ${name}` };
    }
  }
}

/** The vault files a tool call changed (for the "changed" list and clickable rows). */
export function changedFile(name: string, input: Record<string, unknown>, vaultRoot: string): string | null {
  if (!["Edit", "MultiEdit", "Write", "NotebookEdit"].includes(name)) return null;
  const file = str(input.file_path) || str(input.notebook_path);
  return file ? vaultRelative(vaultRoot, file) : null;
}

/** Add-on (MCP) tools are named `mcp__<add-on>__<action>`. */
export interface AddOnTool {
  /** "Slack", "Google Drive" */
  addOn: string;
  /** "send message" */
  action: string;
}

const words = (s: string) => s.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();

/** "mcp__claude_ai_Google_Drive__search_files" → Google Drive / search files. Null when not an add-on. */
export function addOnTool(name: string): AddOnTool | null {
  const m = /^mcp__(.+?)__(.+)$/.exec(name);
  if (!m) return null;
  // Add-ons connected through claude.ai are prefixed with `claude_ai_`.
  const addOn = words(m[1]!.replace(/^claude_ai_/, ""));
  return { addOn: addOn.charAt(0).toUpperCase() + addOn.slice(1), action: words(m[2]!).toLowerCase() };
}

/** A tool's input as label/value pairs, for the card's details ("channel", "#general"). */
export function inputFields(input: Record<string, unknown>): [string, string][] {
  return Object.entries(input)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => [words(k), typeof v === "string" ? v : JSON.stringify(v, null, 2)]);
}
