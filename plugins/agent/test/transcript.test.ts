import { describe, expect, it } from "vitest";
import { addUser, applyMessage, emptyTranscript, settle } from "../src/chat/transcript";

const root = "/vault";
const stream = (event: unknown) => ({ type: "stream_event", event, parent_tool_use_id: null });
const assistant = (content: unknown[], extra = {}) => ({
  type: "assistant",
  message: { content },
  parent_tool_use_id: null,
  session_id: "s1",
  ...extra
});
const toolResult = (id: string, content: string, isError = false) => ({
  type: "user",
  parent_tool_use_id: null,
  message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }] }
});

describe("applyMessage", () => {
  it("streams text, then settles on the full block", () => {
    const t = emptyTranscript();
    addUser(t, "hi");
    applyMessage(t, { type: "system", subtype: "init", session_id: "s1" }, root);
    applyMessage(t, stream({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }), root);
    applyMessage(
      t,
      stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hel" } }),
      root
    );
    applyMessage(t, stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "lo" } }), root);
    expect(t.items[1]).toMatchObject({ kind: "text", text: "Hello", streaming: true });
    applyMessage(t, assistant([{ type: "text", text: "Hello!" }]), root);
    expect(t.items).toHaveLength(2);
    expect(t.items[1]).toMatchObject({ kind: "text", text: "Hello!", streaming: false });
    expect(t.sessionId).toBe("s1");
  });

  it("adds text without streaming too", () => {
    const t = emptyTranscript();
    applyMessage(t, assistant([{ type: "text", text: "Hi" }]), root);
    expect(t.items[0]).toMatchObject({ kind: "text", text: "Hi" });
  });

  it("tracks tool calls and changed files", () => {
    const t = emptyTranscript();
    applyMessage(
      t,
      assistant([
        { type: "tool_use", id: "a", name: "Edit", input: { file_path: "/vault/Notes/x.md" } },
        { type: "tool_use", id: "b", name: "Bash", input: { command: "rm -rf /" } }
      ]),
      root
    );
    // The same call again (streamed + final) isn't added twice.
    applyMessage(t, assistant([{ type: "tool_use", id: "a", name: "Edit", input: {} }]), root);
    expect(t.items.map((i) => i.kind)).toEqual(["tool", "tool"]);
    applyMessage(t, toolResult("a", "ok"), root);
    applyMessage(t, toolResult("b", "The user said no to this.", true), root);
    expect(t.items[0]).toMatchObject({ status: "done", result: "ok" });
    expect(t.items[1]).toMatchObject({ status: "refused" });
    expect(t.changed).toEqual(["Notes/x.md"]);
  });

  it("ignores helpers' own messages", () => {
    const t = emptyTranscript();
    expect(applyMessage(t, { ...assistant([{ type: "text", text: "x" }]), parent_tool_use_id: "p" }, root)).toBe(false);
    expect(t.items).toHaveLength(0);
  });

  it("explains limits and login problems", () => {
    const t = emptyTranscript();
    const now = new Date(2026, 11, 2, 14, 0);
    const resetsAt = new Date(2026, 11, 2, 16, 30).getTime() / 1000;
    applyMessage(t, { type: "rate_limit_event", rate_limit_info: { status: "allowed_warning" } }, root, now);
    applyMessage(t, { type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt } }, root, now);
    applyMessage(t, assistant([], { error: "authentication_failed" }), root);
    expect(t.items.map((i) => (i.kind === "notice" ? i.text : ""))).toEqual([
      "You've used up your Claude allowance for now. It comes back at 16:30.",
      "Claude Code isn't logged in on this computer."
    ]);
    expect(t.needsLogin).toBe(true);
  });

  it("settles running work at the end of a turn", () => {
    const t = emptyTranscript();
    applyMessage(t, assistant([{ type: "tool_use", id: "a", name: "Read", input: {} }]), root);
    applyMessage(t, { type: "result", subtype: "error_max_turns", errors: [] }, root);
    expect(t.items[0]).toMatchObject({ status: "failed" });
    expect(t.items[1]).toMatchObject({ kind: "notice", text: "Claude stopped before finishing." });
    settle(t);
  });
});
