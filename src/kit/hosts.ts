/** The exact beta host matrix. */
import { TESTED_OPENCODE } from "../manifest.ts"
import type { CommandContext } from "./types.ts"

/** Every OpenCode release the kit knows how to load a plugin on. */
export const HOSTS: readonly string[] = Object.freeze([TESTED_OPENCODE])

/** The matrix as `plugin-kit hosts` prints it: `[2.6.6]`. */
export function formatHosts(hosts: readonly string[] = HOSTS): string {
  return `[${hosts.join(", ")}]`
}

/** `plugin-kit hosts`: print the matrix. */
export async function runHosts(context: CommandContext): Promise<number> {
  context.io.stdout(context.json ? `${JSON.stringify(HOSTS)}\n` : `${formatHosts()}\n`)
  return 0
}
