import { type Manifest } from "../manifest.js";
/** The subset of a package.json the kit reads. Everything else stays as it was written. */
export interface PackageJson {
    readonly name?: string | undefined;
    readonly version?: string | undefined;
    readonly private?: boolean | undefined;
    readonly repository?: string | {
        readonly url?: string | undefined;
    } | undefined;
    readonly capabilities?: unknown;
    readonly [key: string]: unknown;
}
/** One plugin directory, as a command sees it. */
export interface Plugin {
    /** The absolute directory. */
    readonly dir: string;
    /** The absolute `package.json` path. */
    readonly packageFile: string;
    /** The package.json's own keys. */
    readonly package: PackageJson;
    /** The validated manifest, or undefined when it does not validate. */
    readonly manifest?: Manifest | undefined;
    /** The manifest module's problems, one sentence each; empty when the manifest validates. */
    readonly problems: readonly string[];
    /** The plugin's one name: the manifest's, then the package name's last segment, then the directory's name. */
    readonly name: string;
    /** The repository's name, such as `slack-plugin`; the manifest's name when the package names no repository. */
    readonly repository: string;
}
/** Read a plugin directory. Throws `KIT_NOT_A_PLUGIN` when there is no readable package.json. */
export declare function readPlugin(dir: string): Plugin;
/** The repository's name from a package.json `repository`, in either form npm allows. */
export declare function repositoryName(repository: PackageJson["repository"]): string | undefined;
/**
 * The GitHub owner from a package.json `repository`: `github:owner/repo`,
 * `git+https://github.com/owner/repo.git`, `https://github.com/owner/repo`,
 * `git@github.com:owner/repo.git` or an `ssh://` URL. Any other host has no owner.
 */
export declare function repositoryOwner(repository: PackageJson["repository"]): string | undefined;
/** The hosts a plugin's CI must run T1 on. Absent manifest: the release this contract is tested on. */
export declare function hostsOf(plugin: Plugin): string[];
/** The plugin's manifest, or a `KIT_MANIFEST` error naming every problem. */
export declare function requireManifest(plugin: Plugin): Manifest;
