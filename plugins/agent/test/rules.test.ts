import { describe, expect, it } from "vitest";
import { decide, gitViolation, hardRule, splitCommands, vaultRelative } from "../src/chat/rules";

const root = "/vault";

describe("splitCommands", () => {
  it("splits on operators but keeps quotes together", () => {
    expect(splitCommands('ls -la && echo "a; b" | wc -l; git status')).toEqual([
      ["ls", "-la"],
      ["echo", "a; b"],
      ["wc", "-l"],
      ["git", "status"]
    ]);
  });
  it("splits command substitutions", () => {
    expect(splitCommands("echo $(git push)")).toEqual([["echo"], ["git", "push"]]);
  });
});

describe("gitViolation", () => {
  it.each([
    "git status",
    "git diff --stat",
    "git log -5 --oneline",
    "git show HEAD",
    "git -C . status",
    "git --no-pager log"
  ])("allows %s", (cmd) => expect(gitViolation(cmd)).toBe(false));
  it.each([
    "git push",
    "git commit -m x",
    "git status && git pull",
    "ls; git reset --hard",
    "GIT_DIR=x git checkout main",
    "sudo git push",
    "/usr/bin/git push",
    "git -c core.x=y push",
    "git",
    'bash -c "git push"',
    "sh -lc 'git stash'",
    "eval git push",
    "echo `git push`"
  ])("refuses %s", (cmd) => expect(gitViolation(cmd)).toBe(true));
  it("doesn't mistake other commands mentioning git", () => {
    expect(gitViolation('grep -r "git push" notes/')).toBe(false);
    expect(gitViolation("cat .gitignore")).toBe(false);
  });
});

describe("vaultRelative", () => {
  it("gives the vault path or null", () => {
    expect(vaultRelative(root, "/vault/Notes/a.md")).toBe("Notes/a.md");
    expect(vaultRelative(root, "Notes/a.md")).toBe("Notes/a.md");
    expect(vaultRelative(root, "/other/a.md")).toBeNull();
    expect(vaultRelative(root, "/vault/../etc/passwd")).toBeNull();
  });
});

describe("hardRule", () => {
  it("refuses edits in .git and .obsidian", () => {
    expect(hardRule("Edit", { file_path: "/vault/.obsidian/app.json" }, root)?.kind).toBe("deny");
    expect(hardRule("Write", { file_path: "/vault/.git/config" }, root)?.kind).toBe("deny");
    expect(hardRule("Edit", { file_path: "/vault/Notes/.obsidian.md" }, root)).toBeNull();
    expect(hardRule("Read", { file_path: "/vault/.obsidian/app.json" }, root)).toBeNull();
  });
  it("refuses git writes in shell commands", () => {
    expect(hardRule("Bash", { command: "git push" }, root)?.kind).toBe("deny");
    expect(hardRule("Bash", { command: "git status" }, root)).toBeNull();
  });
});

describe("decide", () => {
  const ctx = { vaultRoot: root, alwaysAllowed: ["npm test"] };
  it("allows reads and edits in the vault", () => {
    expect(decide("Edit", { file_path: "/vault/a.md" }, ctx)).toEqual({ kind: "allow" });
    expect(decide("Grep", { pattern: "x" }, ctx)).toEqual({ kind: "allow" });
  });
  it("refuses files outside the vault", () => {
    expect(decide("Read", { file_path: "/Users/me/secret.txt" }, ctx).kind).toBe("deny");
    expect(decide("Write", { file_path: "/tmp/x" }, ctx).kind).toBe("deny");
    expect(decide("Edit", { file_path: "../other/a.md" }, ctx).kind).toBe("deny");
    expect(decide("Grep", { pattern: "x", path: "/etc" }, ctx).kind).toBe("deny");
    expect(decide("Glob", { pattern: "/Users/*/notes/*.md" }, ctx).kind).toBe("deny");
    expect(decide("Glob", { pattern: "~/x/*" }, ctx).kind).toBe("deny");
    expect(decide("Glob", { pattern: "Notes/**/*.md" }, ctx)).toEqual({ kind: "allow" });
    expect(decide("Grep", { pattern: "x", path: "/vault/Notes" }, ctx)).toEqual({ kind: "allow" });
  });
  it("refuses commands that point outside the vault, even when always allowed", () => {
    const always = { vaultRoot: root, alwaysAllowed: ["cat /etc/hosts"] };
    expect(decide("Bash", { command: "cat /etc/hosts" }, always).kind).toBe("deny");
    for (const command of [
      "ls ~",
      "cp a.md ../elsewhere/",
      "cd && ls",
      "cd -",
      "echo $HOME",
      "tar czf --file=/tmp/x.tgz .",
      "echo hi >~/x",
      'bash -c "cat /etc/passwd"',
      "python3 -c 'print(open(\"/etc/hosts\").read())'",
      "cat Notes/../../secret"
    ]) {
      expect(decide("Bash", { command }, ctx).kind, command).toBe("deny");
    }
    for (const command of [
      "ls Notes",
      "cat /vault/a.md",
      "grep -r x . 2>/dev/null",
      "cd Notes/../Ideas",
      "curl -s https://example.com/a/b"
    ]) {
      expect(decide("Bash", { command }, ctx).kind, command).toBe("ask");
    }
  });
  it("asks for commands unless always allowed", () => {
    expect(decide("Bash", { command: "rm -rf build" }, ctx)).toEqual({ kind: "ask" });
    expect(decide("Bash", { command: " npm test " }, ctx)).toEqual({ kind: "allow" });
    expect(decide("Bash", { command: "git push" }, ctx).kind).toBe("deny");
  });
  it("asks for unknown tools", () => {
    expect(decide("mcp__x__y", {}, ctx)).toEqual({ kind: "ask" });
  });
});
