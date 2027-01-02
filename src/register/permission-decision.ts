import { refusal, RegisterError } from "./errors.ts"
import { deletePlanSecret, type CallEnvironment, type PreparedCall } from "./invoke.ts"

/** Close a refused plan before returning the host decision. Never release it on a storage failure. */
export function closeRefusedPlan(environment: CallEnvironment, prepared: PreparedCall): void {
  const reservation = prepared.reservation
  if (reservation === undefined || reservation.replay) return
  deletePlanSecret(environment, reservation.planId)
  let closed
  try {
    closed = environment.execution.refuse(reservation)
  } catch {
    throw new RegisterError(refusal("UNAVAILABLE", "the declined plan could not be closed", "Do not retry this plan. Check its execution status before continuing."))
  }
  if (!closed.ok) throw new RegisterError(refusal(closed.code, closed.what, closed.next))
}
