/**
 * `kit`: the `plugin-kit` binary and the conformance host harness, for a plugin's development and CI.
 *
 * This is a dev export. A plugin installs plugin-contract as a devDependency and runs the binary from
 * `node_modules/.bin/plugin-kit`; it never bundles the kit into its own `dist/`. The runtime modules a plugin imports
 * come from their own entries (`./manifest`, `./events`, `./register`, …).
 *
 * The host harness lives in `src/internal/host/`, beside the conformance host that uses it. The kit re-exports it with
 * the same public names and keeps no second implementation. The binary's commands are documented in `docs/reference/kit.md`.
 */
export { COMMANDS, HELP, main } from "./kit/cli.js";
export { KIT_BUNDLE_MARKER } from "./kit/bundled.js";
export type { Command, MainOptions } from "./kit/cli.js";
export type { ConformanceOptions, ConformanceReport, ConformanceRunner, EvidenceOptions, Finding, Git, GitResult, Io, ProbeEvidence } from "./kit/types.js";
export { KitError } from "./kit/types.js";
export { indexPresentation } from "./kit/presentation.js";
export { checkPlugin } from "./kit/check.js";
export { forbiddenFindings } from "./kit/forbidden.js";
export { SUPPORTED_HEADERS, supportedCells, supportedRow } from "./kit/supported.js";
export { defaultPluginDataDir, formatFrictionSummary, summarizeFriction } from "./kit/friction.js";
export type { FrictionCluster, FrictionSummary, RefusalCluster } from "./kit/friction.js";
export { DEFAULT_SHIP_BATCH, DEFAULT_SHIP_INTERVAL_SEC, encodeOtlpLogs, formatShipSummary, MAX_SHIP_BATCH, parseOtlpHeaders, readShipState, resolveShipConfig, resolveShipEndpoint, runShip, SHIP_STATE_FILENAME, shipSpools, writeShipState, } from "./kit/ship.js";
export type { RunShipOptions, ShipAuthMode, ShipConfig, ShipConfigInput, ShipFileCursor, ShipFileSummary, ShipSpoolsOptions, ShipState, ShipSummary, } from "./kit/ship.js";
export type { ForbiddenOptions } from "./kit/forbidden.js";
export { redactText, redactValue } from "./kit/record.js";
export { loadConformance } from "./kit/conformance.js";
export { isTrustedSyntheticFixture, syntheticProviderFixture, type SyntheticAccountSpec, type SyntheticAsk, type SyntheticAskDecision, type SyntheticAskHandler, type SyntheticAskProbe, type SyntheticEffect, type SyntheticEffectInput, type SyntheticExpectedEffect, type SyntheticStateTransition, type SyntheticFetchRequest, type SyntheticFetchResponse, type SyntheticMcpBackend, type SyntheticMcpCall, type SyntheticMcpCallRecord, type SyntheticMcpStatus, type SyntheticMcpTool, type SyntheticPromptRecord, type SyntheticProviderContext, type SyntheticProviderFixture, type SyntheticProviderFixtureSpec, type SyntheticRequestRecord, type SyntheticRuntimeView, } from "./internal/synthetic.js";
export { automationApi, connectMcpServer, createAutomation, createCodeMode, runAutomation, createHost, mcpAddress, TurnLog, waitForActivation, } from "./internal/host/index.js";
export type { ActivationOptions, AssertResult, AutomationAction, AutomationApi, AutomationClient, AutomationHost, AutomationResult, AutomationRunResult, AutomationSpec, AutomationTrigger, CodeModeHarness, CodeModeSession, HostKind, HostOptions, HostRun, InvokeMcpInput, PromptedAsk, McpConnection, McpProtocol, McpServerConfig, McpTransport, ToolCall, ToolCallInput, ToolCallLike, TurnEvent, } from "./internal/host/index.js";
