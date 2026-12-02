import { describe, expect, it } from "vitest";
import { addOnTool, changedFile, describeTool, inputFields, shorten } from "../src/chat/describe";
import { errorMessage, limitMessage, resetDate, whenResets } from "../src/chat/limits";

describe("describeTool", () => {
  it("names files, inside the vault or not", () => {
    expect(describeTool("Edit", { file_path: "/vault/Notes/Meeting notes.md" }, "/vault")).toEqual({
      verb: "Edited",
      file: { label: "Meeting notes.md", vaultPath: "Notes/Meeting notes.md" }
    });
    expect(describeTool("Read", { file_path: "/etc/hosts" }, "/vault").file).toEqual({
      label: "hosts",
      vaultPath: null
    });
  });
  it("prefers the command's description", () => {
    expect(describeTool("Bash", { command: "ls -la", description: "List files" }, "/vault")).toEqual({
      verb: "Ran a command",
      detail: "List files"
    });
    expect(describeTool("Bash", { command: "ls -la" }, "/vault").detail).toBe("ls -la");
  });
  it("falls back for unknown tools", () => {
    expect(describeTool("mcp__figma__get_file", {}, "/vault").verb).toBe("Used Figma: get file");
  });
});

describe("changedFile", () => {
  it("only for edits inside the vault", () => {
    expect(changedFile("Write", { file_path: "/vault/a.md" }, "/vault")).toBe("a.md");
    expect(changedFile("Read", { file_path: "/vault/a.md" }, "/vault")).toBeNull();
    expect(changedFile("Edit", { file_path: "/tmp/a.md" }, "/vault")).toBeNull();
  });
});

describe("shorten", () => {
  it("keeps the first line, cut", () => {
    expect(shorten("abc")).toBe("abc");
    expect(shorten("one\ntwo")).toBe("one…");
    expect(shorten("x".repeat(100), 10)).toBe(`${"x".repeat(10)}…`);
  });
});

describe("limits", () => {
  const now = new Date(2026, 11, 2, 14, 0); // Wednesday
  it("says when the allowance comes back", () => {
    expect(whenResets(new Date(2026, 11, 2, 15, 40), now)).toBe("at 15:40");
    expect(whenResets(new Date(2026, 11, 3, 9, 5), now)).toBe("tomorrow at 09:05");
    expect(whenResets(new Date(2026, 11, 5, 9, 0), now)).toBe("on Saturday at 09:00");
    expect(whenResets(new Date(2026, 11, 20, 9, 0), now)).toBe("on 20/12 at 09:00");
  });
  it("reads seconds or milliseconds", () => {
    const d = new Date(2026, 11, 2, 15, 40);
    expect(resetDate(d.getTime() / 1000)?.getTime()).toBe(d.getTime());
    expect(resetDate(d.getTime())?.getTime()).toBe(d.getTime());
    expect(resetDate(undefined)).toBeNull();
  });
  it("builds messages", () => {
    expect(limitMessage(new Date(2026, 11, 2, 15, 40).getTime() / 1000, now)).toContain("comes back at 15:40");
    expect(limitMessage(undefined, now)).toContain("a bit later");
    expect(errorMessage("authentication_failed")).toContain("isn't logged in");
  });
});

describe("add-on tools", () => {
  it("reads the add-on and action from the tool name", () => {
    expect(addOnTool("mcp__claude_ai_Google_Drive__search_files")).toEqual({
      addOn: "Google Drive",
      action: "search files"
    });
    expect(addOnTool("mcp__slack__send-message")).toEqual({ addOn: "Slack", action: "send message" });
    expect(addOnTool("Bash")).toBeNull();
  });
  it("lists the input as readable fields", () => {
    expect(inputFields({ channel_id: "#general", text: "Hi", limit: 5, empty: "", opts: { a: 1 } })).toEqual([
      ["channel id", "#general"],
      ["text", "Hi"],
      ["limit", "5"],
      ["opts", '{\n  "a": 1\n}']
    ]);
  });
});
