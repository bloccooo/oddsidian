import { query } from "@anthropic-ai/claude-agent-sdk";
import { singleLeaf } from "@oddsidian/shared/obsidian";
import { FileSystemAdapter, Notice, Plugin } from "obsidian";
import { ChatSession } from "./chat/session";
import { checkClaude, claudeEnv, type ClaudeStatus } from "./claude/find";
import { AgentSettingTab, loadSettings, saveSettings } from "./settings";
import { AGENT_VIEW_TYPE, AgentView } from "./view/view";

export default class AgentPlugin extends Plugin {
  status: ClaudeStatus = { kind: "checking" };
  session!: ChatSession;
  private vaultRoot = "";
  private checking: Promise<void> | null = null;

  override async onload() {
    const adapter = this.app.vault.adapter;
    this.vaultRoot = adapter instanceof FileSystemAdapter ? adapter.getBasePath() : "";
    this.session = this.newSession();

    this.registerView(AGENT_VIEW_TYPE, (leaf) => new AgentView(leaf, this));
    this.addSettingTab(new AgentSettingTab(this.app, this));
    this.addRibbonIcon("bot", "Chat with Claude", () => void this.openView());
    this.addCommand({ id: "open", name: "Open the Claude chat", callback: () => void this.openView() });
    this.addCommand({ id: "new-chat", name: "Start a new Claude chat", callback: () => this.newChat() });

    this.app.workspace.onLayoutReady(() => void this.checkSetup());
  }

  override onunload() {
    this.session.close();
  }

  /** Looks for Claude Code again (setup card's Check again, settings). */
  checkSetup(): Promise<void> {
    this.checking ??= (async () => {
      this.status = { kind: "checking" };
      this.refreshViews();
      this.status = await checkClaude(loadSettings(this.app).claudePath);
      this.refreshViews();
    })().finally(() => (this.checking = null));
    return this.checking;
  }

  newChat() {
    this.session.close();
    this.session = this.newSession();
    this.refreshViews();
    void this.openView();
  }

  async openView() {
    const leaf = await singleLeaf(this.app, AGENT_VIEW_TYPE);
    if (leaf) await this.app.workspace.revealLeaf(leaf);
  }

  refreshViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(AGENT_VIEW_TYPE)) {
      if (leaf.view instanceof AgentView) leaf.view.refresh();
    }
  }

  private newSession(): ChatSession {
    const session: ChatSession = new ChatSession({
      start: (params) => query(params),
      vaultRoot: this.vaultRoot,
      claudePath: () => (this.status.kind === "ready" || this.status.kind === "logged-out" ? this.status.path : ""),
      env: claudeEnv,
      alwaysAllowed: () => loadSettings(this.app).alwaysAllow,
      rememberAlways: (command) => {
        const list = loadSettings(this.app).alwaysAllow;
        if (!list.includes(command)) saveSettings(this.app, { alwaysAllow: [...list, command] });
        new Notice("This command will now run without asking (Settings → Odd Agent to undo).");
      },
      onChange: () => {
        if (session !== this.session) return;
        if (session.transcript.needsLogin && this.status.kind === "ready") {
          this.status = { ...this.status, kind: "logged-out" };
        }
        this.refreshViews();
      }
    });
    return session;
  }
}
