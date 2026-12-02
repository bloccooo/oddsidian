// One chat with Claude Code: a long-running Claude Code process fed the user's messages, its
// answers folded into a transcript, permission questions turned into approval cards. No `obsidian`
// imports; the SDK's `query` is passed in so tests can use a fake.
import type {
  CanUseTool,
  HookCallback,
  Options,
  PermissionResult,
  SDKUserMessage
} from "@anthropic-ai/claude-agent-sdk";
import { Inbox } from "./inbox";
import { decide, hardRule, SHELL_TOOLS } from "./rules";
import { addNotice, addUser, applyMessage, emptyTranscript, settle, type Transcript } from "./transcript";

/** What `query()` returns, as far as we use it. */
export interface ChatQuery extends AsyncIterable<unknown> {
  interrupt(): Promise<unknown>;
  close?(): void;
}

export type StartQuery = (params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => ChatQuery;

export type ApprovalAnswer = { allow: true; always?: boolean } | { allow: false; reason?: string };

export interface Approval {
  toolName: string;
  /** The shell command, for command approvals. */
  command: string | null;
  /** Claude Code's own sentence about the request, when it gives one. */
  title: string;
  /** What Claude said the command is for. */
  description: string;
  /** What Claude wants to pass to the tool. */
  input: Record<string, unknown>;
  answer(a: ApprovalAnswer): void;
}

export interface SessionDeps {
  start: StartQuery;
  vaultRoot: string;
  claudePath: () => string;
  env: () => Record<string, string>;
  alwaysAllowed: () => readonly string[];
  rememberAlways: (command: string) => void;
  onChange: () => void;
}

/** Added to Claude Code's own instructions for every chat. */
export const VAULT_PROMPT = [
  "You are running inside Obsidian, in a panel next to the user's notes. The working directory is a",
  "team's shared Obsidian vault, kept in sync with git. The people using this chat are usually not",
  "technical: answer in plain language, keep it short, and avoid jargon.",
  "git is read-only here: you may run git status, git diff, git log and git show, nothing else.",
  "Never commit, pull, push, stash, reset or checkout: the user syncs the vault with the Sync button.",
  "Don't change files inside .git/ or .obsidian/.",
  "Stay inside the vault: never read, search, change or run anything outside this folder (no absolute",
  "paths outside it, no ~, no ../ out of it). Those requests are refused.",
  "When you mention a note of the vault, write it as an Obsidian [[wikilink]] so the user can click it."
].join("\n");

export class ChatSession {
  transcript: Transcript = emptyTranscript();
  /** Claude is working on a message. */
  busy = false;
  /** Messages typed while Claude was working, sent one by one after. */
  queued: string[] = [];
  /** The question Claude is waiting on, if any. */
  approval: Approval | null = null;
  private inbox: Inbox<SDKUserMessage> | null = null;
  private query: ChatQuery | null = null;
  private stderr: string[] = [];

  constructor(private readonly deps: SessionDeps) {}

  send(raw: string): void {
    const text = raw.trim();
    if (!text) return;
    if (this.busy) this.queued.push(text);
    else this.deliver(text);
    this.deps.onChange();
  }

  removeQueued(index: number): void {
    this.queued.splice(index, 1);
    this.deps.onChange();
  }

  /** Stops the current answer (and forgets queued messages). */
  async stop(): Promise<void> {
    this.queued = [];
    this.approval?.answer({ allow: false });
    if (!this.busy || !this.query) return;
    const q = this.query;
    try {
      await q.interrupt();
    } catch {
      // Already gone: the pump's cleanup settles the transcript.
    }
    if (this.query === q) {
      settle(this.transcript);
      this.busy = false;
      addNotice(this.transcript, "info", "Stopped.");
      this.deps.onChange();
    }
  }

  /** Ends this chat's Claude Code process. */
  close(): void {
    this.approval?.answer({ allow: false });
    const q = this.query;
    this.query = null;
    this.inbox?.close();
    this.inbox = null;
    q?.close?.();
    this.busy = false;
    this.queued = [];
  }

  // ------------------------------------------------------------------ internals

  private deliver(text: string): void {
    addUser(this.transcript, text);
    this.busy = true;
    if (!this.query) this.open();
    this.inbox?.push({
      type: "user",
      message: { role: "user", content: text },
      parent_tool_use_id: null,
      session_id: this.transcript.sessionId ?? ""
    } as SDKUserMessage);
  }

  private open(): void {
    const inbox = new Inbox<SDKUserMessage>();
    this.inbox = inbox;
    this.stderr = [];
    const q = this.deps.start({ prompt: inbox, options: this.options() });
    this.query = q;
    void this.pump(q, inbox);
  }

  private options(): Options {
    const hook: HookCallback = async (input) => {
      const i = input as { tool_name?: string; tool_input?: unknown };
      const toolInput =
        i.tool_input && typeof i.tool_input === "object" ? (i.tool_input as Record<string, unknown>) : {};
      const rule = hardRule(String(i.tool_name ?? ""), toolInput, this.deps.vaultRoot);
      if (rule?.kind !== "deny") return { continue: true };
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: rule.message
        }
      };
    };
    return {
      cwd: this.deps.vaultRoot,
      pathToClaudeCodeExecutable: this.deps.claudePath(),
      env: this.deps.env(),
      // Edits in the vault go through without asking: people use git to undo.
      permissionMode: "acceptEdits",
      // Nothing outside the vault: Claude Code's own fences, on top of the hook below. File tools
      // can't read or write outside the vault, and shell commands run in Claude Code's sandbox,
      // which keeps them inside it too (and can't be switched off from the chat).
      settings: {
        permissions: { blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true }
      },
      sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false },
      // Claude Code has no sandbox on Windows: no shell commands there rather than unfenced ones.
      ...(process.platform === "win32" ? { disallowedTools: [...SHELL_TOOLS] } : {}),
      includePartialMessages: true,
      canUseTool: this.canUseTool,
      hooks: { PreToolUse: [{ hooks: [hook] }] },
      systemPrompt: { type: "preset", preset: "claude_code", append: VAULT_PROMPT },
      ...(this.transcript.sessionId ? { resume: this.transcript.sessionId } : {}),
      stderr: (data: string) => {
        this.stderr.push(...data.split("\n").filter((l) => l.trim()));
        this.stderr = this.stderr.slice(-20);
      }
    };
  }

  private readonly canUseTool: CanUseTool = (toolName, input, options) => {
    const decision = decide(toolName, input, {
      vaultRoot: this.deps.vaultRoot,
      alwaysAllowed: this.deps.alwaysAllowed()
    });
    if (decision.kind === "allow") return Promise.resolve({ behavior: "allow", updatedInput: input });
    if (decision.kind === "deny") return Promise.resolve({ behavior: "deny", message: decision.message });
    return new Promise<PermissionResult>((resolve) => {
      const command = SHELL_TOOLS.has(toolName) && typeof input.command === "string" ? input.command.trim() : null;
      const finish = (a: ApprovalAnswer) => {
        if (this.approval !== approval) return;
        this.approval = null;
        options.signal.removeEventListener("abort", onAbort);
        if (a.allow) {
          if (a.always && command) this.deps.rememberAlways(command);
          resolve({ behavior: "allow", updatedInput: input });
        } else {
          const reason = a.reason?.trim();
          resolve({
            behavior: "deny",
            message: reason ? `The user said no, and wrote: ${reason}` : "The user said no to this."
          });
        }
        this.deps.onChange();
      };
      const onAbort = () => finish({ allow: false });
      const approval: Approval = {
        toolName,
        command,
        title: options.title ?? "",
        description: typeof input.description === "string" ? input.description : (options.description ?? ""),
        input,
        answer: finish
      };
      this.approval = approval;
      options.signal.addEventListener("abort", onAbort);
      this.deps.onChange();
    });
  };

  private async pump(q: ChatQuery, inbox: Inbox<SDKUserMessage>): Promise<void> {
    try {
      for await (const message of q) {
        if (this.query !== q) break;
        const changed = applyMessage(this.transcript, message, this.deps.vaultRoot);
        if ((message as { type?: string }).type === "result") this.turnDone();
        else if (changed) this.deps.onChange();
      }
    } catch (e) {
      if (this.query === q) addNotice(this.transcript, "error", this.crashText(e));
    } finally {
      inbox.close();
      if (this.query === q) {
        // Claude Code quit: the next message starts it again and picks the chat back up.
        this.query = null;
        this.inbox = null;
        this.approval?.answer({ allow: false });
        if (this.busy) {
          settle(this.transcript);
          this.busy = false;
        }
        this.deps.onChange();
      }
    }
  }

  private turnDone(): void {
    this.busy = false;
    const next = this.queued.shift();
    if (next !== undefined) this.deliver(next);
    this.deps.onChange();
  }

  private crashText(e: unknown): string {
    const detail = (e instanceof Error ? e.message : String(e)).split("\n")[0] ?? "";
    const hint = this.stderr.at(-1) ?? "";
    return `Claude Code stopped unexpectedly${detail ? `: ${detail}` : "."}${hint && !detail.includes(hint) ? ` (${hint})` : ""}`;
  }
}
