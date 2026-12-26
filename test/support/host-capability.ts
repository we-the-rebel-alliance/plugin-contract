/** Test-only trusted-loader registrar for embedded host cases; never used by production code. */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createHostExecution, openExecutionJournal } from "../../src/execution.ts"
import { createHostRegistration, register as publicRegister, type RegisterContext, type RegisterWiring } from "../../src/register.ts"
import type { HandlerTable } from "../../src/register/handlers.ts"

export interface TestHostRegistrar {
  readonly register: (context: RegisterContext, manifest: Parameters<typeof publicRegister>[1], handlers: HandlerTable, wiring?: RegisterWiring) => ReturnType<typeof publicRegister>
  cleanup(): void
}

export function createTestHostRegistrar(options: { readonly directory?: string | undefined } = {}): TestHostRegistrar {
  const ownsDirectory = options.directory === undefined
  const directory = options.directory ?? mkdtempSync(join(tmpdir(), "plugin-contract-test-host-capability-"))
  const journal = openExecutionJournal({ path: join(directory, "execution.sqlite") })
  const provider = createHostExecution({
    journal,
    authorize(request) {
      return {
        operationId: `op:test-host:${request.method}:${request.planId ?? "call"}`,
        package: request.package,
        principal: { actor: { kind: "person", id: "person:test" } },
        credential: `credential:${request.account}`,
        policyVersion: "policy:test:1",
        authority: { access: "all", grantRev: 1 },
        authorityExpiresAt: 4_102_444_800_000,
        targets: { account: request.account, resource: request.action ?? "plugin" },
      }
    },
  })
  const registrar = createHostRegistration({
    execution: provider,
    authenticateInvocation(request) {
      return {
        sessionID: request.claimedSessionID,
        agent: "build",
        consumer: request.claimedConsumer ?? "build",
        messageID: "msg_rpc",
      }
    },
  })
  return {
    register: (context, manifest, handlers, wiring = {}) => registrar.register(context, manifest, handlers, wiring),
    cleanup() {
      journal.close()
      if (!ownsDirectory) return
      try {
        rmSync(directory, { recursive: true, force: true })
      } catch {
        // The test's assertion is what matters; a leftover temporary directory does not change it.
      }
    },
  }
}
