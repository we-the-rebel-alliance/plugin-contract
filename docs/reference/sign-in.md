# Sign-in

One client every app uses to sign a person in through OpenCode's own sign-in (contract §5 and §15). OpenCode owns the
methods a plugin registers, the attempts and the stored credentials; this module only carries the app's side of
`/api/integration`. No plugin declares a sign-in in `capabilities`, and nothing here stores a credential.

```ts
import { createSignIn } from "@we-the-rebel-alliance/plugin-contract/sign-in"

const client = createSignIn({ url: "http://127.0.0.1:4096", directory: "/work" })
const ways = await client.methods("slack")
if (!ways.ok) throw new Error(ways.message)

const started = await client.start({ integration: "slack", method: ways.value[0]! })
if (!started.ok) throw new Error(started.message)
if (started.value.status === "pending") {
  const done = await client.wait(started.value.attempt)
}
```

The five calls are `methods`, `start`, `wait`, `submit` and `cancel`. Every one answers a value; a refusal, a malformed
answer or an unreachable server never throws. `url` is the OpenCode server and `directory` the folder whose engine
answers. `SignInOptions` also accepts optional W3C `traceparent` and `tracestate` headers and forwards them on every
`/api/integration` request.

## Methods

`methods(integration)` lists the ways a person may sign in, in the order OpenCode registered them, with one exception: a
key is last. The first method is the main way in and the rest are the other ways.

- `oauth` methods carry their id, label and form fields.
- A key method has no id in OpenCode. The client gives it the id `key` and the plugin's label, or "API key".
- `env`, `command` and `external` methods are never offered. `env` reads the engine's environment, and the other two are
  not a person's sign-in.
- A method list's `form` is OpenCode's own, passed through for the app's form screen.

`orderMethods(methods)` applies the same order to an app's own list.

## An attempt

`start` answers one of two things:

- `{ status: "complete" }` for a key method, which OpenCode stores at once;
- `{ status: "pending", attempt }` for an OAuth method.

An attempt carries its `integration`, `attemptID`, `url`, `instructions`, `mode` (`auto` or `code`), `paste`, and its
`createdAt` and `expiresAt`. `deviceCode` is present when the page or the instructions name one.

`deviceCode(instructions)` reads the device code OpenCode puts in the instructions: two runs of four or more capitals or
digits around one dash, as in "Enter code WDJB-MJHT on GitHub". The client also takes a `user_code` from the attempt's
URL when its page carries one.

## Waiting and submitting

`wait(attempt)` polls the attempt's status until it is `complete`, `failed` or `expired`, or until the caller's
`AbortSignal` fires. It never calls `/complete` to finish an automatic attempt: that call races a pending `auto`
attempt and answers 500 (2.2.5 through 2.5.1), and it answers 204 even for a failed attempt. An attempt OpenCode
has forgotten answers `expired`.

`submit(attempt, code)` sends a code to a `code` attempt, or the redirect URL a browser landed on to an `auto` attempt
whose `paste` is true. It then reads the attempt's status until it settles. An automatic attempt without `paste` finishes
in the browser, so `submit` refuses rather than call `/complete` for it.

`cancel(attempt)` cancels a pending attempt. Cancelling one OpenCode has already forgotten answers success too.

## Reasons

Every failure has one of four reasons, in `SIGN_IN_REASONS`:

| Reason | Means |
|---|---|
| `NEEDS_SIGN_IN` | OpenCode does not list the integration, or it offers no OAuth and no key. The plugin must be installed, enabled or updated before a person can sign in. |
| `expired` | The attempt expired, or OpenCode no longer holds it. Start the sign-in again. |
| `refused` | OpenCode refused the call or marked the attempt failed, or its answer was not one this client understands. The message carries OpenCode's own line, without control characters and cut to 500 characters. |
| `cancelled` | The caller aborted the wait. The client cancels the attempt before it answers, so a credential cannot be stored after the person has gone. |

Only `NEEDS_SIGN_IN` is a contract error code. The other three describe an attempt, not a plugin's caller, so they are
not added to the error table.

## The fake OpenCode

`fakeOpenCode` serves the same routes in memory for an app's tests:

```ts
import { createSignIn, fakeOpenCode } from "@we-the-rebel-alliance/plugin-contract/sign-in"

const fake = fakeOpenCode({
  integrations: [
    {
      id: "demo",
      methods: [
        { type: "oauth", id: "device", label: "Use a code", instructions: "Enter code WDJB-MJHT" },
        { type: "key", label: "API key" },
      ],
    },
  ],
})
const client = createSignIn({ url: fake.url, fetch: fake.fetch })
const ways = await client.methods("demo")
const started = await client.start({ integration: "demo", method: ways.value[0]! })
if (started.value.status === "pending") fake.settle({ integration: "demo", attemptID: started.value.attempt.attemptID, status: "complete" })
```

- `fake.calls` lists every request, for asserting what the client did and did not send.
- `fake.settle` completes, fails or expires a pending attempt. An automatic attempt stays pending until a test settles
  it.
- A key method can name the key it accepts, a code method the code, and a paste attempt the redirect. Without one, any
  non-empty value is accepted.
- An empty `complete` on a pending `auto` attempt answers 500, as OpenCode 2.5.1 does, so a test proves the client never
  sends one.

## What is proven

The module's tests run against the fake, including malformed answers, a failed attempt, an expired or forgotten
attempt, an aborted wait, a wrong code and a key. A second test runs the same five calls against the real OpenCode 2.5.1
HTTP routes, served in memory by `@opencode/server/fetch` with a fixture plugin loaded through OpenCode's own resolver.
It runs as `npm run test:sign-in-host`, after the unit tests, so one real host does not compete with them. It proves the
method order, the device code, an automatic attempt settling by its status, a code attempt, a pasted redirect, and a
cancel.

## Exports

| Exports | What they are |
|---|---|
| `createSignIn` | `createSignIn(options): SignInClient`, the five-call client. |
| `orderMethods` | `orderMethods(methods)`: the main method first, a key last, order otherwise stable. |
| `deviceCode` | `deviceCode(instructions)`: the device code in OpenCode's instructions, or undefined. |
| `signInMethod` | `signInMethod(value)`: one OpenCode method as a `SignInMethod`, or undefined when it is not a way a person completes. |
| `fakeOpenCode` | `fakeOpenCode(options?)`: the in-memory OpenCode for an app's tests. |
| `SIGN_IN_REASONS` | The four reasons a sign-in stops. |
| `SignInClient`, `SignInOptions`, `SignInMethod`, `SignInField`, `SignInAttempt`, `SignInStartRequest`, `SignInStart`, `SignInWaitOptions` | The client, its options, and an attempt's shapes. |
| `SignInResult`, `SignInFailure`, `SignInReason` | A call's answer and why it stopped. |
| `FakeOpenCode`, `FakeOpenCodeOptions`, `FakeIntegration`, `FakeMethod`, `FakeOAuthMethod`, `FakeKeyMethod`, `FakeOtherMethod`, `FakeSettlement`, `FakeCall`, `FakeAttempt` | The fake and its scenarios. |
