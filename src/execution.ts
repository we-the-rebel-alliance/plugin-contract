/**
 * `execution`: the durable action execution record, status lookup and host-side action adapter (contract §8, C3).
 *
 * `openExecutionJournal({ path })` opens one SQLite file (Node's built-in `node:sqlite`, no hidden dependency and no
 * in-memory fallback) holding plans and executions in `planned → reserved → executing → succeeded | failed | uncertain`,
 * plus the single-use grant ledger. `executeAct(host, request)` binds a logical authorisation across distinct fenced
 * preview and commit sessions with fresh per-session authentication and verified grants; `executionStatus` is its
 * authorised read-only lookup.
 */
export { defaultExecutionPath } from "./internal/data-path.ts"
export { parseCostBoundMicros, parseHostCostCeiling, parseMeasuredAmountMicros, parseSpendCostBound, parseUnknownUnitCost } from "./internal/execution/cost.ts"
export type { CostOutcome, CostRefusal, SpendCostOutcome, UnknownCost, UnknownCostOutcome, UsdMicros } from "./internal/execution/cost.ts"
export type { HostExecutionMeasurement, HostMeasurementCall, HostMeasurementCapability, HostMeasurementRequest } from "./internal/execution/measurement.ts"
export {
  checkEffects,
  confirmationRule,
  DEFAULT_TOMBSTONE_MS,
  digestValue,
  effectsForMethod,
  EXECUTION_AUTHORITY_SOURCES,
  EXECUTION_EFFECTS,
  EXECUTION_STATES,
  mintPlanId,
  openExecutionJournal,
  PLAN_ID_BYTES,
  PLAN_MAX_BYTES,
  PLAN_TTL_MS,
  previewDigestOf,
  RESULT_MAX_BYTES,
} from "./internal/execution/journal.ts"
export type {
  ExecutionAuthoritySource,
  ExecutionBinding,
  ExecutionClaim,
  ExecutionClaimContext,
  ExecutionClaimOutcome,
  ExecutionConfirmationRule,
  ExecutionEffect,
  ExecutionFailure,
  ExecutionJoinOutcome,
  ExecutionJournal,
  ExecutionJournalOptions,
  ExecutionOk,
  ExecutionOwner,
  ExecutionRecordOutcome,
  ExecutionRefusal,
  ExecutionReservation,
  ExecutionReserveOutcome,
  ExecutionState,
  ExecutionStatus,
  ExecutionStatusOutcome,
  NewDirectExecution,
  NewExecutionPlan,
} from "./internal/execution/journal.ts"
export { authenticatedFromHostExecution, executeAct, executionStatus } from "./internal/execution/adapter.ts"
export type {
  AuthenticatedActHost,
  AuthenticatedExecution,
  AuthenticationRequest,
  ExecuteActRequest,
  ExecutionGrantWiring,
  ExecutionStatusRequest,
} from "./internal/execution/adapter.ts"
export { createHostExecution } from "./internal/execution/host.ts"
export type {
  HostExecution,
  HostExecutionGrant,
  HostExecutionProvider,
  HostExecutionRequest,
} from "./internal/execution/host.ts"
