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
export { COMMANDS, HELP, main } from "./kit/cli.ts"
export { KIT_BUNDLE_MARKER } from "./kit/bundled.ts"
export type { Command, MainOptions } from "./kit/cli.ts"
export type { ConformanceOptions, ConformanceReport, ConformanceRunner, EvidenceOptions, Finding, Git, GitResult, Io, ProbeEvidence } from "./kit/types.ts"
export { KitError } from "./kit/types.ts"
export { indexPresentation } from "./kit/presentation.ts"
export { checkPlugin } from "./kit/check.ts"
export { forbiddenFindings } from "./kit/forbidden.ts"
export { SUPPORTED_HEADERS, supportedCells, supportedRow } from "./kit/supported.ts"
export { defaultPluginDataDir, formatFrictionSummary, summarizeFriction } from "./kit/friction.ts"
export type { FrictionCluster, FrictionSummary, RefusalCluster } from "./kit/friction.ts"
export {
  DEFAULT_SHIP_BATCH,
  DEFAULT_SHIP_INTERVAL_SEC,
  encodeOtlpLogs,
  formatShipSummary,
  MAX_SHIP_BATCH,
  parseOtlpHeaders,
  readShipState,
  resolveShipConfig,
  resolveShipEndpoint,
  runShip,
  SHIP_STATE_FILENAME,
  shipSpools,
  writeShipState,
} from "./kit/ship.ts"
export type {
  RunShipOptions,
  ShipAuthMode,
  ShipConfig,
  ShipConfigInput,
  ShipFileCursor,
  ShipFileSummary,
  ShipSpoolsOptions,
  ShipState,
  ShipSummary,
} from "./kit/ship.ts"
export type { ForbiddenOptions } from "./kit/forbidden.ts"
export { redactText, redactValue } from "./kit/record.ts"
export { loadConformance } from "./kit/conformance.ts"
export {
  isTrustedSyntheticFixture,
  syntheticProviderFixture,
  type SyntheticAccountSpec,
  type SyntheticAsk,
  type SyntheticAskDecision,
  type SyntheticAskHandler,
  type SyntheticAskProbe,
  type SyntheticEffect,
  type SyntheticEffectInput,
  type SyntheticExpectedEffect,
  type SyntheticStateTransition,
  type SyntheticFetchRequest,
  type SyntheticFetchResponse,
  type SyntheticMcpBackend,
  type SyntheticMcpCall,
  type SyntheticMcpCallRecord,
  type SyntheticMcpStatus,
  type SyntheticMcpTool,
  type SyntheticPromptRecord,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec,
  type SyntheticRequestRecord,
  type SyntheticRuntimeView,
} from "./internal/synthetic.ts"
export {
  automationApi,
  connectMcpServer,
  createAutomation,
  createCodeMode,
  runAutomation,
  createHost,
  mcpAddress,
  TurnLog,
  waitForActivation,
} from "./internal/host/index.ts"
export type {
  ActivationOptions,
  AssertResult,
  AutomationAction,
  AutomationApi,
  AutomationClient,
  AutomationHost,
  AutomationResult,
  AutomationRunResult,
  AutomationSpec,
  AutomationTrigger,
  CodeModeHarness,
  CodeModeSession,
  HostKind,
  HostOptions,
  HostRun,
  InvokeMcpInput,
  PromptedAsk,
  McpConnection,
  McpProtocol,
  McpServerConfig,
  McpTransport,
  ToolCall,
  ToolCallInput,
  ToolCallLike,
  TurnEvent,
} from "./internal/host/index.ts"
