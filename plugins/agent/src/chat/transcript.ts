// The chat as the panel shows it, built from Claude Code's messages. No `obsidian` imports:
// unit-tested. Messages are read loosely (only the fields we show), so a newer Claude Code adding
// fields or message kinds doesn't break anything.
import { describeTool, changedFile, type ToolLine } from "./describe";
import { errorMessage, limitMessage } from "./limits";

export type ToolStatus = "running" | "done" | "failed" | "refused";

export type Item =
  | { kind: "user"; id: string; rev: number; text: string }
  | { kind: "text"; id: string; rev: number; text: string; streaming: boolean }
  | {
      kind: "tool";
      id: string;
      rev: number;
      name: string;
      input: Record<string, unknown>;
      line: ToolLine;
      status: ToolStatus;
      result: string;
    }
  | { kind: "notice"; id: string; rev: number; tone: "info" | "error"; text: string };

export interface Transcript {
  sessionId: string | null;
  items: Item[];
  /** Vault files Claude changed in this chat, first change first. */
  changed: string[];
  /** Set when Claude Code reports it isn't logged in. */
  needsLogin: boolean;
}

export function emptyTranscript(): Transcript {
  return { sessionId: null, items: [], changed: [], needsLogin: false };
}

/** Longest tool output kept for the expandable row. */
const RESULT_MAX = 4000;

type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === "object" ? (v as Loose) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

let counter = 0;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function addUser(t: Transcript, text: string): void {
  t.items.push({ kind: "user", id: newId("u"), rev: 0, text });
}

export function addNotice(t: Transcript, tone: "info" | "error", text: string): void {
  t.items.push({ kind: "notice", id: newId("n"), rev: 0, tone, text });
}

/** Stops every streaming text and running tool (after Stop, or when Claude Code quits). */
export function settle(t: Transcript, status: ToolStatus = "failed"): void {
  for (const item of t.items) {
    if (item.kind === "text" && item.streaming) {
      item.streaming = false;
      item.rev++;
    } else if (item.kind === "tool" && item.status === "running") {
      item.status = status;
      item.rev++;
    }
  }
}

function lastStreaming(t: Transcript) {
  for (let i = t.items.length - 1; i >= 0; i--) {
    const item = t.items[i]!;
    if (item.kind === "text" && item.streaming) return item;
    if (item.kind !== "text") return null;
  }
  return null;
}

function findTool(t: Transcript, id: string) {
  return t.items.find((i): i is Extract<Item, { kind: "tool" }> => i.kind === "tool" && i.id === id);
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  return arr(content)
    .map((b) => (obj(b).type === "text" ? String(obj(b).text ?? "") : ""))
    .filter(Boolean)
    .join("\n");
}

/** Folds one Claude Code message into the transcript. Returns true when something changed. */
export function applyMessage(t: Transcript, message: unknown, vaultRoot: string, now = new Date()): boolean {
  const m = obj(message);
  // Helpers (subagents) work out of sight: only their tool call row in the main chat shows.
  if (m.parent_tool_use_id) return false;
  switch (m.type) {
    case "system":
      if (m.subtype === "init" && typeof m.session_id === "string") {
        t.sessionId = m.session_id;
      }
      return false;

    case "stream_event": {
      const e = obj(m.event);
      if (e.type === "content_block_start" && obj(e.content_block).type === "text") {
        t.items.push({ kind: "text", id: newId("t"), rev: 0, text: "", streaming: true });
        return true;
      }
      const delta = obj(e.delta);
      if (e.type === "content_block_delta" && delta.type === "text_delta") {
        const item = lastStreaming(t);
        if (!item) return false;
        item.text += String(delta.text ?? "");
        item.rev++;
        return true;
      }
      return false;
    }

    case "assistant": {
      if (typeof m.session_id === "string") t.sessionId = m.session_id;
      let changed = false;
      if (typeof m.error === "string") {
        if (m.error === "authentication_failed" || m.error === "oauth_org_not_allowed") t.needsLogin = true;
        addNotice(t, "error", errorMessage(m.error));
        return true;
      }
      for (const raw of arr(obj(m.message).content)) {
        const block = obj(raw);
        if (block.type === "text") {
          const text = String(block.text ?? "");
          const item = lastStreaming(t);
          if (item) {
            // The full block, as streamed: the final text wins.
            item.text = text;
            item.streaming = false;
            item.rev++;
          } else if (text.trim()) {
            t.items.push({ kind: "text", id: newId("t"), rev: 0, text, streaming: false });
          }
          changed = true;
        } else if (block.type === "tool_use" && typeof block.id === "string") {
          if (findTool(t, block.id)) continue;
          const name = String(block.name ?? "");
          const input = obj(block.input);
          t.items.push({
            kind: "tool",
            id: block.id,
            rev: 0,
            name,
            input,
            line: describeTool(name, input, vaultRoot),
            status: "running",
            result: ""
          });
          changed = true;
        }
      }
      return changed;
    }

    case "user": {
      let changed = false;
      for (const raw of arr(obj(m.message).content)) {
        const block = obj(raw);
        if (block.type !== "tool_result" || typeof block.tool_use_id !== "string") continue;
        const tool = findTool(t, block.tool_use_id);
        if (!tool) continue;
        const text = resultText(block.content);
        tool.result = text.length > RESULT_MAX ? `${text.slice(0, RESULT_MAX)}\n…` : text;
        if (block.is_error)
          tool.status = /permission|denied|refused|not allowed|said no/i.test(text) ? "refused" : "failed";
        else {
          tool.status = "done";
          const file = changedFile(tool.name, tool.input, vaultRoot);
          if (file && !t.changed.includes(file)) t.changed.push(file);
        }
        tool.rev++;
        changed = true;
      }
      return changed;
    }

    case "rate_limit_event": {
      const info = obj(m.rate_limit_info);
      if (info.status !== "rejected") return false;
      const resets = typeof info.resetsAt === "number" ? info.resetsAt : undefined;
      addNotice(t, "error", limitMessage(resets, now));
      return true;
    }

    case "auth_status":
      if (typeof m.error === "string" && m.error) {
        t.needsLogin = true;
        addNotice(t, "error", errorMessage("authentication_failed"));
        return true;
      }
      return false;

    case "result": {
      settle(t);
      if (m.subtype !== "success" && m.subtype !== undefined) {
        const errors = arr(m.errors).map(String).filter(Boolean);
        if (m.subtype === "error_during_execution" && errors.length === 0) return true;
        addNotice(t, "error", errors[0] ? `Claude stopped: ${errors[0]}` : "Claude stopped before finishing.");
      }
      return true;
    }

    default:
      return false;
  }
}
