# Host work

Shared Computer-fetches-work pull wire for Decisions and Artifacts. Neither service calls into a person's Computer: the
Computer fetches pending work over outbound HTTPS, runs it locally through the catalogue broker, and posts one of four
distinct outcomes (`confirmed`, `failed`, `declined`, or `uncertain`) back with an idempotency key.

```ts
import {
  HOST_WORK_ENVELOPE_SCHEMA,
  HOST_WORK_RESULT_SCHEMA,
  isHostWorkEnvelope,
  pressChoiceDigest,
} from "@we-the-rebel-alliance/plugin-contract/host-work"
```

## Compatibility and wake rules

- Decisions `beta.6` keeps its existing `/v1/capabilities`, `/v1/outbox/claim`, `/v1/outbox/{id}/waiting`, and
  `/v1/outbox/{id}/receipt` routes intact (`DECISIONS_PRESS_ROUTES`).
- Every envelope carries lease and attempt fencing (`workerId`, `attemptCount`, `lockedUntil`) so expired leases cannot
  be resurrected or double-executed.
- An optional `waiting` heartbeat extends `lockedUntil` while a confirmation question is open.
- `uncertain` outcomes must carry `reconcileBy: "holder"` and are never blind-retried.
- `act_commit` envelopes require `request.pressProof`, and `pressProof.workId`, `pressProof.action`, and
  `pressProof.account` must match the envelope `id`, `request.action`, and `request.account`. `pressProof` is rejected
  on `read` and `act_preview` envelopes. `pressedBy` identifies the authenticated human principal who pressed the card
  or button (which may differ from `origin.ownerPrincipalId` on a shared item).
- Until two independent reviewers approve press-proof signing and verification, OpenCode's second confirmation question
  stays enabled for every `act_commit`.

## RFC 8785 JCS choice digest

`pressChoiceCanonicalJson` and `pressChoiceDigest` serialise the exact five fields `account`, `action`, `input`,
`plugin`, and `pluginVersion` using UTF-16 code-unit key sorting (RFC 8785 JCS) and compute
`sha256:<64 lowercase hex digits>` over the UTF-8 bytes. Non-finite numbers, `undefined` values, cyclic references,
non-plain objects, and lone UTF-16 surrogates throw.

## Exports

| Export | Does |
|---|---|
| `DECISIONS_PRESS_ROUTES` | existing Decisions `beta.6` route constants kept unchanged for compatibility |
| `HOST_WORK_ROUTES` | shared pull-wire route constants (`/v1/host-work`, `/v1/host-work/{id}/waiting`, `/v1/host-work/{id}/result`) |
| `HOST_WORK_KINDS`, `HostWorkKind` | `"read"`, `"act_preview"`, and `"act_commit"` |
| `HOST_WORK_CONSUMERS`, `HostWorkConsumer` | `"decisions"` and `"artifacts"` |
| `HOST_WORK_ORIGIN_TYPES`, `HostWorkOriginType` | `"card"` and `"page"` |
| `HOST_WORK_OUTCOMES`, `HostWorkOutcome` | `"confirmed"`, `"failed"`, `"declined"`, and `"uncertain"` |
| `HOST_WORK_WAKE_REASONS`, `HostWorkWakeReason` | `"visit"` (short background wake) and `"user"` (person-initiated wake) |
| `PressChoice`, `PressProofClaims`, `PressProofTrustRoot` | choice payload, press-proof claim shape, and explicit trust-root contract |
| `HostWorkOrigin`, `HostWorkRequest`, `HostWorkEnvelope` | work origin, request, and lease-fenced envelope types |
| `HostWorkWaiting`, `HostWorkResult` | waiting heartbeat and four-outcome result union types |
| `pressChoiceCanonicalJson`, `pressChoiceDigest` | strict RFC 8785 JCS canonicaliser and SHA-256 digest helper |
| `HOST_WORK_ENVELOPE_SCHEMA`, `HOST_WORK_WAITING_SCHEMA`, `HOST_WORK_RESULT_SCHEMA` | validators and published JSON Schemas for the envelope, heartbeat, and result |
| `isHostWorkEnvelope`, `isHostWorkWaiting`, `isHostWorkResult` | runtime type guards over the shared wire schemas |
