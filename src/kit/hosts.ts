/**
 * `plugin-kit hosts`: the OpenCode release matrix the kit tests on.
 *
 * The matrix is the contract's, not a plugin's: a plugin's `capabilities.plugin.host.tested` lists the releases its CI
 * ran, and every one of them must be in this matrix (D8). `2.5.1` is the primary target and `2.4.5` is retained as a
 * temporary 1-release compatibility floor while host master cuts over to `v0.1.0`.
 */
import { FLOOR_OPENCODE, TESTED_OPENCODE } from "../manifest.ts"
import type { CommandContext } from "./types.ts"

/** Every OpenCode release the kit knows how to load a plugin on. */
export const HOSTS: readonly string[] = Object.freeze([TESTED_OPENCODE, FLOOR_OPENCODE])

/** The matrix as `plugin-kit hosts` prints it: `[2.5.1, 2.4.5]`. */
export function formatHosts(hosts: readonly string[] = HOSTS): string {
  return `[${hosts.join(", ")}]`
}

/** `plugin-kit hosts`: print the matrix. */
export async function runHosts(context: CommandContext): Promise<number> {
  context.io.stdout(context.json ? `${JSON.stringify(HOSTS)}\n` : `${formatHosts()}\n`)
  return 0
}
