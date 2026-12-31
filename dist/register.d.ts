/**
 * `register`: doors 1–3 from one handler table (contract §9; decision 0053 §16).
 */
export { createHostRegistration, register } from "./register/register.js";
export { createMcpActionAllowance } from "./register/mcp-guard.js";
export type { McpActionAllowance, McpActionAllowanceOptions, McpActionRoute, McpActionRouteInput, McpCallClassification, McpCallClassifier, McpGuardWiring } from "./register/mcp-guard.js";
export type { DirectBindingContext, DirectBindingContextCall, ExecutionWiring, HostCapability, HostInvocationMetadata, HostInvocationRequest, HostRegistration, RegisterContext, RegisterWiring, Registration } from "./register/register.js";
export type { HostPrincipalSource } from "./register/invoke.js";
export type { AllowedBy, CallTrace, TelemetryFailClosed, TelemetryWiring } from "./register/telemetry.js";
export { assertHost, hostTestStatus, hostInRange, missingHostApis } from "./register/host.js";
export type { HostContext, HostTestStatus } from "./register/host.js";
export { methodEntries } from "./register/handlers.js";
export type { Door, HandlerTable, MethodCall, MethodEntry, MethodHandler } from "./register/handlers.js";
export { COMMIT_INPUT, PLAN_OUTPUT } from "./register/validate.js";
export { PLAN_MAX_BYTES } from "./execution.js";
export { refusal, refusalOf, RegisterError, declined, DECLINED_NEXT_STEP } from "./register/errors.js";
export type { Refusal } from "./register/errors.js";
export type { GrantWiring } from "./register/rpc.js";
