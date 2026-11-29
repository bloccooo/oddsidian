/** An error whose `message` is written for non-technical users. */
export class GitSyncError extends Error {
  constructor(
    message: string,
    /** Raw git output, shown under "details" for whoever debugs it. */
    public readonly details = "",
    public readonly conflictedFiles: string[] = []
  ) {
    super(message);
    this.name = "GitSyncError";
  }
}

/** Turn common git failures into plain language. */
export function explainGitFailure(action: string, stderr: string): GitSyncError {
  const s = stderr;
  if (
    /could not read Username|Authentication failed|terminal prompts disabled|Permission denied \(publickey/i.test(s)
  ) {
    return new GitSyncError(
      `Couldn't ${action}: git could not log in to the server. Ask a teammate to check your git credentials.`,
      s
    );
  }
  if (
    /Could not resolve host|unable to access|Connection timed out|Network is unreachable|Operation timed out/i.test(s)
  ) {
    return new GitSyncError(`Couldn't ${action}: the server can't be reached. Check your internet connection.`, s);
  }
  if (/index\.lock/i.test(s)) {
    return new GitSyncError(
      `Couldn't ${action}: another git program is using this vault right now. Wait a moment and try again.`,
      s
    );
  }
  return new GitSyncError(`Couldn't ${action}. Git said: ${firstLine(s) || "unknown error"}`, s);
}

function firstLine(s: string): string {
  return (
    s
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith("hint:")) ?? ""
  );
}
