import type { Options, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { Inbox } from "../src/chat/inbox";
import { ChatSession, type ChatQuery } from "../src/chat/session";

/** A pretend Claude Code: the test pushes its messages and sees what it was sent. */
class FakeClaude {
  out = new Inbox<unknown>();
  received: string[] = [];
  options!: Options;
  interrupted = 0;
  starts = 0;

  start = ({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options: Options }): ChatQuery => {
    this.starts++;
    this.options = options;
    this.out = new Inbox<unknown>();
    void (async () => {
      for await (const m of prompt) this.received.push(String(m.message.content));
    })();
    const out = this.out;
    return {
      [Symbol.asyncIterator]: () => out[Symbol.asyncIterator](),
      interrupt: async () => {
        this.interrupted++;
        out.push({ type: "result", subtype: "error_during_execution", errors: [] });
      },
      close: () => out.close()
    };
  };

  answer(text: string) {
    this.out.push({ type: "assistant", message: { content: [{ type: "text", text }] }, parent_tool_use_id: null });
    this.out.push({ type: "result", subtype: "success" });
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const fake = new FakeClaude();
  const always: string[] = [];
  let changes = 0;
  const session = new ChatSession({
    start: fake.start,
    vaultRoot: "/vault",
    claudePath: () => "/bin/claude",
    env: () => ({}),
    alwaysAllowed: () => always,
    rememberAlways: (c) => always.push(c),
    onChange: () => changes++
  });
  return { fake, session, always, changes: () => changes };
}

const signal = () => new AbortController().signal;

describe("ChatSession", () => {
  it("sends, answers, and queues messages typed meanwhile", async () => {
    const { fake, session } = setup();
    session.send("first");
    session.send("second");
    await tick();
    expect(fake.received).toEqual(["first"]);
    expect(session.queued).toEqual(["second"]);
    expect(fake.options.permissionMode).toBe("acceptEdits");
    expect(fake.options.cwd).toBe("/vault");

    fake.answer("one");
    await tick();
    expect(fake.received).toEqual(["first", "second"]);
    expect(session.busy).toBe(true);
    fake.answer("two");
    await tick();
    expect(session.busy).toBe(false);
    expect(session.transcript.items.map((i) => i.kind)).toEqual(["user", "text", "user", "text"]);
    expect(fake.starts).toBe(1);
  });

  it("stop interrupts and drops the queue", async () => {
    const { fake, session } = setup();
    session.send("long job");
    session.send("later");
    await session.stop();
    await tick();
    expect(fake.interrupted).toBe(1);
    expect(session.busy).toBe(false);
    expect(session.queued).toEqual([]);
    expect(fake.received).toEqual(["long job"]);
  });

  it("asks before commands and remembers Always allow", async () => {
    const { fake, session, always } = setup();
    session.send("go");
    const canUseTool = fake.options.canUseTool!;

    const first = canUseTool("Bash", { command: "npm test" }, { signal: signal(), toolUseID: "1" } as never);
    expect(session.approval?.command).toBe("npm test");
    session.approval!.answer({ allow: true, always: true });
    expect(await first).toMatchObject({ behavior: "allow" });
    expect(always).toEqual(["npm test"]);
    expect(session.approval).toBeNull();

    // Now it goes through without asking.
    expect(await canUseTool("Bash", { command: "npm test" }, { signal: signal() } as never)).toMatchObject({
      behavior: "allow"
    });

    const third = canUseTool("Bash", { command: "rm -rf x" }, { signal: signal() } as never);
    session.approval!.answer({ allow: false, reason: "too risky" });
    expect(await third).toEqual({ behavior: "deny", message: "The user said no, and wrote: too risky" });

    expect(await canUseTool("Bash", { command: "git push" }, { signal: signal() } as never)).toMatchObject({
      behavior: "deny"
    });
  });

  it("refuses git writes in the hook too", async () => {
    const { fake, session } = setup();
    session.send("go");
    const hook = fake.options.hooks!.PreToolUse![0]!.hooks[0]!;
    const opts = { signal: signal() };
    expect(await hook({ tool_name: "Bash", tool_input: { command: "git push" } } as never, "1", opts)).toMatchObject({
      hookSpecificOutput: { permissionDecision: "deny" }
    });
    expect(await hook({ tool_name: "Bash", tool_input: { command: "git log" } } as never, "1", opts)).toEqual({
      continue: true
    });
  });

  it("restarts Claude Code after it quits, resuming the chat", async () => {
    const { fake, session } = setup();
    session.send("hi");
    fake.out.push({ type: "system", subtype: "init", session_id: "abc" });
    fake.answer("hello");
    await tick();
    fake.out.close();
    await tick();
    session.send("again");
    expect(fake.starts).toBe(2);
    expect(fake.options.resume).toBe("abc");
  });
});
