// The setup card (Claude Code missing, too old, logged out) and the approval card (run a command?).
import { Platform, setIcon } from "obsidian";
import { addOnTool, inputFields } from "../chat/describe";
import type { Approval } from "../chat/session";
import type { ClaudeStatus } from "../claude/find";
import { MIN_VERSION } from "../claude/find";

const INSTALL_MAC = "curl -fsSL https://claude.ai/install.sh | bash";
const INSTALL_WIN = "irm https://claude.ai/install.ps1 | iex";

function codeLine(parent: HTMLElement, code: string) {
  const row = parent.createDiv({ cls: "odd-agent-code" });
  row.createEl("code", { text: code });
  const copy = row.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Copy" } });
  setIcon(copy, "copy");
  copy.onclick = () => {
    void navigator.clipboard.writeText(code);
    setIcon(copy, "check");
    window.setTimeout(() => setIcon(copy, "copy"), 1500);
  };
}

export function renderSetupCard(parent: HTMLElement, status: ClaudeStatus, checkAgain: () => void) {
  const card = parent.createDiv({ cls: "odd-agent-card odd-agent-setup" });
  const terminal = Platform.isWin ? "PowerShell" : "Terminal";
  const steps = (list: (string | ((li: HTMLElement) => void))[]) => {
    const ol = card.createEl("ol");
    for (const step of list) {
      const li = ol.createEl("li");
      if (typeof step === "string") li.setText(step);
      else step(li);
    }
  };

  if (status.kind === "checking") {
    card.createDiv({ cls: "odd-agent-card-title", text: "Looking for Claude Code…" });
    return;
  }
  if (status.kind === "missing") {
    card.createDiv({ cls: "odd-agent-card-title", text: "Install Claude Code" });
    card.createDiv({
      text: "This chat uses Claude Code on your computer, with your own Claude account. It's a one-time setup."
    });
    steps([
      `Open ${terminal}.`,
      (li) => {
        li.setText("Paste this and press Enter:");
        codeLine(li, Platform.isWin ? INSTALL_WIN : INSTALL_MAC);
      },
      (li) => {
        li.appendText("Then type ");
        li.createEl("code", { text: "claude" });
        li.appendText(", press Enter and follow the steps to log in.");
      },
      "Come back here and click Check again."
    ]);
  } else if (status.kind === "old") {
    card.createDiv({ cls: "odd-agent-card-title", text: "Update Claude Code" });
    card.createDiv({ text: `Your Claude Code is version ${status.version}; this chat needs ${MIN_VERSION} or newer.` });
    steps([
      `Open ${terminal}.`,
      (li) => {
        li.setText("Paste this and press Enter:");
        codeLine(li, "claude update");
      },
      "Come back here and click Check again."
    ]);
  } else if (status.kind === "logged-out") {
    card.createDiv({ cls: "odd-agent-card-title", text: "Log in to Claude Code" });
    card.createDiv({ text: "Claude Code is installed but isn't logged in to your Claude account." });
    steps([
      `Open ${terminal}.`,
      (li) => {
        li.appendText("Type ");
        li.createEl("code", { text: "claude" });
        li.appendText(", press Enter and follow the steps to log in.");
      },
      "Come back here and click Check again."
    ]);
  } else return;

  const button = card.createEl("button", { cls: "mod-cta", text: "Check again" });
  button.onclick = () => {
    button.disabled = true;
    button.setText("Checking…");
    checkAgain();
  };
}

export function renderApprovalCard(parent: HTMLElement, approval: Approval) {
  const card = parent.createDiv({ cls: "odd-agent-card odd-agent-approval" });
  const addOn = approval.command ? null : addOnTool(approval.toolName);
  if (addOn) {
    // Add-ons can do anything: show only facts (which add-on, which action, what it gets), plus
    // the one thing that's always true. The details stay folded so the card reads at a glance.
    const title = card.createDiv({ cls: "odd-agent-card-title", text: "Claude wants to use " });
    title.createEl("strong", { text: addOn.addOn });
    title.appendText(`: ${addOn.action}`);
    card.createDiv({
      cls: "odd-agent-approval-note",
      text: "An add-on you connected. It isn't limited to this vault."
    });
    if (approval.description) card.createDiv({ cls: "odd-agent-approval-why", text: approval.description });
    const fields = inputFields(approval.input);
    if (fields.length > 0) {
      const details = card.createEl("details", { cls: "odd-agent-approval-details" });
      details.createEl("summary", { text: "What it sends" });
      const list = details.createEl("dl");
      for (const [label, value] of fields) {
        list.createEl("dt", { text: label });
        list.createEl("dd").createEl("pre", { text: value });
      }
    }
  } else {
    const title = approval.command
      ? "Claude wants to run a command"
      : approval.title || `Claude wants to use ${approval.toolName}`;
    card.createDiv({ cls: "odd-agent-card-title", text: title });
    if (approval.description) card.createDiv({ cls: "odd-agent-approval-why", text: approval.description });
    if (approval.command) card.createEl("pre", { cls: "odd-agent-command", text: approval.command });
  }

  const reason = card.createEl("input", {
    type: "text",
    cls: "odd-agent-reason",
    attr: { placeholder: "If you say no: why? (optional, Claude reads it)" }
  });
  const buttons = card.createDiv({ cls: "odd-agent-approval-buttons" });
  const allow = buttons.createEl("button", { cls: "mod-cta", text: "Allow once" });
  allow.onclick = () => approval.answer({ allow: true });
  if (approval.command) {
    const always = buttons.createEl("button", { text: "Always allow" });
    always.setAttr("aria-label", "Run this exact command without asking, on this computer");
    always.onclick = () => approval.answer({ allow: true, always: true });
  }
  const deny = buttons.createEl("button", { cls: "mod-warning", text: "Deny" });
  deny.onclick = () => approval.answer({ allow: false, reason: reason.value });
  reason.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      approval.answer({ allow: false, reason: reason.value });
    }
  };
}
