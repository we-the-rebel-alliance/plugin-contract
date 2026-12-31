import type { ConformanceRunner, Git } from "./types.js";
/** The commands, for help and for a typo's next step. */
export declare const COMMANDS: readonly ["check", "docs", "record", "conformance", "hosts", "release", "supported", "forbidden", "friction", "ship"];
export type Command = (typeof COMMANDS)[number];
/** What a test may replace; everything else comes from the process. */
export interface MainOptions {
    readonly cwd?: string | undefined;
    readonly stdout?: ((text: string) => void) | undefined;
    readonly stderr?: ((text: string) => void) | undefined;
    readonly conformance?: (() => Promise<ConformanceRunner>) | undefined;
    readonly git?: Git | undefined;
    readonly now?: (() => Date) | undefined;
}
/** The help text, also what a missing command prints. */
export declare const HELP = "plugin-kit: the plugin contract's development kit\n\nUsage: plugin-kit <command> [options]\n\nCommands:\n  check                     T0, T1 on every tested host, generated docs, forbidden patterns\n  docs                      write the manifest-driven doc sections\n  record                    record provider fixtures, then redact secrets and personal data\n  conformance               run the whole conformance report\n  hosts                     print the OpenCode release matrix\n  release <version>         checks, changelog section, plain X.Y.Z version and vX.Y.Z tag\n  supported                 print this plugin's SUPPORTED.md row\n  forbidden                 check app names, main-branch links, secrets and grant emails\n  friction                  summarise local plugin.refused@1 and tool.friction@1 spools\n  ship                      ship local telemetry spools to an OTLP/HTTP JSON collector\n\nOptions:\n  --dir <path>              the plugin or spool directory (default: working directory, or XDG plugin-data for ship)\n  --json                    print one JSON object instead of a report\n  --help                    this text, or a command's options\n  --host <release>          a host for check or conformance (repeatable)\n  --entry <path>            entry file for T1 (default: auto-detect dist/plugin.js beside a lazy dist/index.js)\n  --archive-digest <sha256> packed plugin archive digest recorded in evidence, sha256:<64 hex>\n  --ci-run <id-or-url>      CI run identifier or URL recorded in evidence\n  --check                   report drift only (docs, record)\n  --account <alias>         the account a recording belongs to\n  --record                  record while running conformance\n  --dry-run                 write nothing (release, ship)\n  --wave <name>             the SUPPORTED.md wave cell\n  --status <state>          the SUPPORTED.md status cell\n  --endpoint <url>          OTLP collector base or /v1/logs URL for ship (or OTEL_EXPORTER_OTLP_ENDPOINT)\n  --once                    ship once and exit (default for ship)\n  --watch                   poll and ship continuously until SIGINT/SIGTERM (ship)\n  --interval <seconds>      poll interval in seconds for ship --watch (default: 30)\n  --batch <n>               maximum events per OTLP batch for ship (default: 100, max: 1000)\n";
/** Run the command line and answer the process's exit code. */
export declare function main(argv: readonly string[], options?: MainOptions): Promise<number>;
