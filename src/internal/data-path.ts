/**
 * Where a plugin writes its local event log when the host gives no path.
 *
 * `XDG_DATA_HOME` is respected, as OpenCode respects it; otherwise the root is `~/.local/share`. The one rule serves
 * `register` and `accounts`, so a plugin that wires both writes one log.
 */
import { homedir } from "node:os"
import { join } from "node:path"

/** The default JSON Lines log for a plugin: `<data root>/opencode/plugin-data/<name>/events.jsonl`. */
export function defaultEventLogPath(name: string): string {
  const data = process.env["XDG_DATA_HOME"] || join(homedir(), ".local", "share")
  return join(data, "opencode", "plugin-data", name, "events.jsonl")
}

/** The default durable execution journal for a plugin: `<data root>/opencode/plugin-data/<name>/execution.sqlite`. */
export function defaultExecutionPath(name: string): string {
  const data = process.env["XDG_DATA_HOME"] || join(homedir(), ".local", "share")
  return join(data, "opencode", "plugin-data", name, "execution.sqlite")
}
