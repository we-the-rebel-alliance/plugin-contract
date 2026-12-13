/**
 * `register`: doors 1–3 from one handler table (contract §9; decision 0053 §16).
 */
export { register } from "./register/register.ts"
export type { RegisterContext, RegisterWiring, Registration } from "./register/register.ts"
export type { HostPrincipalSource } from "./register/invoke.ts"
export type { AllowedBy, CallTrace, TelemetryFailClosed, TelemetryWiring } from "./register/telemetry.ts"
export { assertHost } from "./register/host.ts"
export type { HostContext } from "./register/host.ts"
export { methodEntries } from "./register/handlers.ts"
export type { Door, HandlerTable, MethodCall, MethodEntry, MethodHandler } from "./register/handlers.ts"
export { COMMIT_INPUT, PLAN_OUTPUT } from "./register/validate.ts"
export { PLAN_MAX_BYTES } from "./register/plans.ts"
export { refusal, refusalOf, RegisterError, declined, DECLINED_NEXT_STEP } from "./register/errors.ts"
export type { Refusal } from "./register/errors.ts"
export type { GrantWiring } from "./register/rpc.ts"
