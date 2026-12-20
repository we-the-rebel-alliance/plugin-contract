/**
 * `@we-the-rebel-alliance/plugin-contract/sign-in`: the one client every app uses to sign a person in through OpenCode.
 *
 *   const client = createSignIn({ url: "http://127.0.0.1:4096", directory: "/work" })
 *   const ways = await client.methods("slack")           // main first, key last, env/command/external dropped
 *   const started = await client.start({ integration: "slack", method: ways.value[0]! })
 *   const done = await client.wait(started.value.attempt) // settled by status, never by an empty /complete
 *   await client.submit(started.value.attempt, "WDJB-MJHT")
 *   await client.cancel(started.value.attempt)
 *
 * OpenCode owns sign-in and credentials; this module only carries the client's side of `/api/integration`. The plugin
 * declares its methods through `ctx.integration`, OpenCode runs the attempt, and no capability declaration changes.
 *
 * An app's tests use `fakeOpenCode`, which serves the same routes in memory and keeps the 500 an empty `/complete` earns
 * on a pending automatic attempt.
 */
export { createSignIn } from "./sign-in/client.ts"
export { deviceCode, orderMethods, signInMethod } from "./sign-in/methods.ts"
export { fakeOpenCode } from "./sign-in/fake.ts"
export { SIGN_IN_REASONS } from "./sign-in/types.ts"
export type {
  SignInAttempt,
  SignInClient,
  SignInFailure,
  SignInField,
  SignInMethod,
  SignInOptions,
  SignInReason,
  SignInResult,
  SignInStart,
  SignInStartRequest,
  SignInWaitOptions,
} from "./sign-in/types.ts"
export type {
  FakeAttempt,
  FakeCall,
  FakeIntegration,
  FakeKeyMethod,
  FakeMethod,
  FakeOAuthMethod,
  FakeOpenCode,
  FakeOpenCodeOptions,
  FakeOtherMethod,
  FakeSettlement,
} from "./sign-in/fake.ts"
