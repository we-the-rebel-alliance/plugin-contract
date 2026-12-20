/**
 * The `account` a consumer puts in a method's input, or no key at all (#154).
 *
 * A plugin that declares no accounts signs in to nothing: every call runs as the implicit `default` account, and its
 * register refuses an `account` key in the input (contract §5). A plugin that declares accounts is sent the granted
 * account, exactly as before. `read`, `readDetail` and `act` take this one rule, so a plugin's methods see the same
 * input whichever consumer calls them.
 */
import type { InstalledManifest } from "../manifest.ts"

/** The `account` field for `account`, or an empty object when the installed plugin declares no accounts. */
export function accountInput(installed: Pick<InstalledManifest, "manifest">, account: string): { readonly account?: string } {
  return installed.manifest.accounts === undefined ? {} : { account }
}
