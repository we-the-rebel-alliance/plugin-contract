import type { Checked } from "../internal/checked.js";
import type { Manifest, MethodItem } from "../manifest.js";
import type { PermissionRule } from "./fences.js";
/** The three levels of the `access` option (contract §6), in the order the table lists them. */
export declare const ACCESS_LEVELS: readonly ["all", "ask-changes", "read-only"];
export type AccessLevel = (typeof ACCESS_LEVELS)[number];
/** The level when the option is absent. */
export declare const DEFAULT_ACCESS: AccessLevel;
/** The `access` option, or `all` when it is absent; refused when it is not one of the three levels. */
export declare function accessLevel(options?: Readonly<Record<string, unknown>>): Checked<AccessLevel>;
/** True for a manifest method that classifies a pass-through MCP tool (`mcp:<tool>` or `mcp:*`). */
export declare function isMcpMethod(method: string): boolean;
/** The permission action of a plugin's own method (contract §3): `<name>.<method>`. */
export declare function methodAction(name: string, method: string): string;
/**
 * OpenCode 2.5.1's tool-name normalisation: every character outside letters, digits, `_` and `-` becomes `_`
 * (`core/src/tool/runtime.ts:300`; the installed core's `chunks/model-resolver-6zneq7kt.js:220-221`).
 */
export declare function normalizeToolName(name: string): string;
/**
 * The permission action of an MCP tool on `server`, exactly as OpenCode builds its effective tool name: the server is
 * the namespace with dots replaced by underscores, then `_` and the normalised tool name
 * (`core/src/tool/runtime.ts:300`). `mcp:*` keeps its wildcard: server `demo-work` yields `demo-work_*`.
 */
export declare function toolAction(server: string, tool: string): string;
/**
 * True for a callable that can change something: any non-`read` class, and a `commits` method even when its class is
 * `read`. Confirmation, read-only refusal, action telemetry and read-only access rules key off this, never class alone.
 */
export declare function isMutatingMethod(method: Pick<MethodItem, "class" | "commits">): boolean;
/**
 * True when Decision 0088 item 6 requires explicit confirmation for one method: a `send`, `share`, `delete`, `admin`
 * or `export` class, or the commit of an action with any effect that is not `local` (`notify`, `spend` or
 * `irreversible`). `effect: deny` is strictly stronger and returns false here (the access rule stays deny); read
 * methods and `plans: true` previews keep their own rules unless they declare `effect: "ask"`.
 */
export declare function methodRequiresAsk(manifest: Manifest, method: string, item: MethodItem): boolean;
/**
 * The effect a method's class, `commits` and `effect` give under `level`, using the class-only part of Decision 0088
 * item 6 (`send`, `share`, `delete`, `admin`, `export` ask under `all` and `ask-changes`, and `deny` under
 * `read-only`). `effectForMethod` adds every non-local action effect. `effect: deny` is strictly stronger than any ask.
 */
export declare function effectFor(method: Pick<MethodItem, "class" | "effect" | "commits">, level: AccessLevel): PermissionRule["effect"];
/** True when a pass-through MCP row names a spending tool: its own name or one of its operations spends money. */
export declare function isMcpSpending(manifest: Manifest, method: string, item: MethodItem, operations?: ReadonlySet<string>): boolean;
/** True when a method spends money through a spending commit or a metered or billed source; a preview is free. */
export declare function methodSpends(manifest: Manifest, method: string, item: MethodItem, operations?: ReadonlySet<string>): boolean;
/** The effect one declared method gives under `level`, including any non-local action effect. */
export declare function effectForMethod(manifest: Manifest, method: string, level: AccessLevel, localMachineMcp?: boolean): PermissionRule["effect"];
/**
 * The integration or MCP server name of `alias` (§3, §5): `<name>` for `default`, `<name>-<alias>` otherwise. Refused
 * when `alias` is not one of the plugin's declared aliases, so a rule can never be derived for an account that does not
 * exist. This is the one per-alias derivation: `operationRule`, the access rules and the conformance kit all use it.
 */
export declare function serverOf(name: string, alias: string, aliases: readonly string[]): Checked<string>;
/** The declared aliases from the plugin's options, or `default` when the plugin has no accounts option. */
export declare function aliasesFrom(options?: Readonly<Record<string, unknown>>): readonly string[];
/**
 * The rules `level` generates for `manifest`, one per method and, for pass-through MCP tools, one per alias: every
 * alias gets its own `<server>_<tool>` rule, so a rule for `work` can never reach another alias's tools.
 *
 * Wildcard rules come first and specific ones after, because OpenCode's last matching rule wins: a later `mcp:*` must
 * never override a `mcp:send_message`. Two declarations of the same action and resource keep the last manifest entry,
 * as the manifest's own order says.
 */
export declare function rulesFor(manifest: Manifest, level: AccessLevel, aliases?: readonly string[], localMachineMcp?: boolean): readonly PermissionRule[];
