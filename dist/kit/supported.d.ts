/**
 * `plugin-kit supported`: the `SUPPORTED.md` row for this plugin.
 *
 * The matrix lives in plugin-contract, not in the plugin, so the kit prints the row a maintainer pastes there. Every
 * cell but `Wave` and `Status` comes from the plugin: the repository and the tag, the account mechanism, the sources
 * with their kind and read or output, the write classes, the signals and the suggested cadence. The two that are a
 * programme's decision rather than the plugin's are flags, with `none` and `supported` as their defaults.
 */
import type { Manifest } from "../manifest.js";
import type { CommandContext } from "./types.js";
/** The write classes a SUPPORTED.md row names, in the contract's order. */
export declare function writeClasses(manifest: Manifest): string[];
/** The columns of the data-source table in SUPPORTED.md, in its order. */
export declare const SUPPORTED_HEADERS: readonly string[];
/**
 * The released tag a row names: `beta-v0.0.N` for an exact beta version, and `none` when it has no version. The frozen
 * historical v1 matrix keeps `v<semver>` for its legacy rows; a v2 row never uses that spelling.
 */
export declare function tagCell(version: string | undefined): string;
/** The row's cells, for a test and for the JSON answer. */
export declare function supportedCells(manifest: Manifest, repository: string, version: string | undefined, options?: {
    readonly wave?: string | undefined;
    readonly status?: string | undefined;
}): string[];
/** The accounts column, read from the manifest: the mechanism, and whether it profiles each alias. */
export declare function accountsCell(manifest: Manifest): string;
/** The row as SUPPORTED.md writes it. */
export declare function supportedRow(manifest: Manifest, repository: string, version: string | undefined, options?: {
    readonly wave?: string | undefined;
    readonly status?: string | undefined;
}): string;
/** `plugin-kit supported`: print the row. */
export declare function runSupported(context: CommandContext, options?: {
    readonly wave?: string | undefined;
    readonly status?: string | undefined;
}): Promise<number>;
