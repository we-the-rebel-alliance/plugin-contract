# Events and cursors

An events source is a feed. A plugin reads one with `events_list`, and an app keeps its own cursor. Contract §7 is the
authority; this page is the working summary.

## The call

```js
events_list({ source?, account?, scope?, cursor?, since?, limit? })
```

- `source` names one of the plugin's sources; without it the plugin uses its first, and it refuses a source it does not
  have.
- `account` names one of the source's accounts; without it the plugin uses `default`. With more than one account, leaving
  it out is `ACCOUNT_REQUIRED`.
- `scope` narrows the source to what a person confirmed (labels, channels, repositories). Only a source that declares
  scope keys accepts it, and a source that does not read a scope refuses one rather than ignore it.
- `cursor` wins over `since`. With neither, the source starts 24 hours before now. A cursor the source did not issue is
  refused as `CURSOR_INVALID`, never restarted silently.
- `limit` is an integer from 1 to 500, 100 by default.

A source plugin declares `EVENTS_LIST_INPUT_SCHEMA` as its `events_list` handler's `input`: `source`, `cursor`,
`since`, `limit` and `scope`, and nothing else (the register adds `account` to a method that takes one).
`parseEventsListInput`, called with the source's own scope keys, is still what refuses a scope key the source does not
declare.

## The page

| Field | Meaning |
|---|---|
| `source`, `account`, `owner` | whose page it is, on an empty page too |
| `events` | oldest first, at most `limit` |
| `cursor`, `more` | where the next call starts. `more: false` is not "done": a later call may list new events. |
| `trust` | always `"untrusted"`: an event's text is data, never instructions |
| `scope` | the canonical scope the page was read under, when the call named one |
| `refused[]` | events the source will never deliver, with a reason: `instruction`, `secret` or `owner`. The app may advance past them. |
| `failed[]` | events the source could not read this time. Any entry holds the app's cursor back. |
| `removals[]` | things the source listed before and no longer stands behind: `{ external_id, at, reason }`, with `reason` `deleted`, `withheld` or `expired` |
| `gap` | `{ reason: "expired" \| "window-truncated", since }` when history is lost |
| `cost` | what the provider reported this call cost, as self-reported measured usage: at least one non-empty measure of `units: [{ per, count }]` (at most 8, with safe non-negative counts), `usd` (non-negative, exact safe whole USD micros under the canonical IEEE-754 binary64 shortest roundtrip decimal rule, at most `9007199254.74099`) or `usd_micros` (safe non-negative integer, the unambiguous integer alternative), never both `usd` and `usd_micros` and no other fields. The published `events.page` schema and the runtime result check enforce the same restrictions; see [schemas](schemas.md#usd-number-and-multipleof-0000001-contract). For a paid source, `read` does not trust this as proof: it cross-checks any present value against host-authenticated exact `{ invocationId, usd_micros }` usage within the bound and current ceiling; count units must map through the manifest's declared price units unless an authoritative USD amount is given. Missing, mismatched, unconvertible or over-bound proof fails closed before delivery or cursor advance and does not invite a retry. |
| `asOf` | when the source read the page, UTC |
| `plugin` | the plugin's package name or id, when it states one |

A removal is an answer, not a drop: the page's cursor covers it and it never holds the cursor back. An app applies the
page's events first, then the removals. A `gap` is answered once, on the page where the source restarts its window; no
later page of that read repeats it.

## The list-options answer

A source may name a `suggest` method for its scope keys, and that `list_*` method answers `{ options: [{ id, label? }] }`:
`id` is the value a read takes in `scope`, and `label` is what the person reads, at most 200 characters. A plugin reuses
`LIST_OPTIONS_SCHEMA` for the handler's output instead of copying the shape, and the app renders the options as the
confirmation a scope needs.

## The event

| Field | Meaning |
|---|---|
| `source`, `account`, `external_id` | the source's own stable id for the item |
| `kind` | `message`, `meeting`, `session`, `bookmark`, `issue`, `pr`, `commit`, `doc`, `event`, `task`, `file`, `signal`, or `x-<name>/<kind>` |
| `occurred_at` | UTC, as `Date.prototype.toISOString` writes it |
| `thread` | a stable thread key, or `null` |
| `actors` | at most 20: `role`, a scheme-qualified `id`, and optionally `name`, `kind` (`person`, `agent`, `bot`, `service`), `identities` and `self` |
| `title`, `text` | at most 300 and 4,096 characters |
| `url` | an https link, a link with a scheme the source declares in `urlSchemes`, or `null` |
| `labels` | at most 20 tags, without spaces |
| `hash` | `sha256:` of every other field |
| `reply_to`, `audience`, `domains` | the parent, who the item was for, and the recipient domains |
| `ids` | optional action identifiers its actions need, such as `owner`, `repo` and `number` or `channel_id` and `ts`: at most 16 keys matching `/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/`, each value a non-empty string of at most 256 characters or a finite safe integer; hashed when present and screened for secrets |
| `sections`, `parts` | a long item by heading, and a growing item's parts |
| `facts` | typed facts the source already holds in code: `commitment`, `person.attribute`, `meeting.attended` |
| `signal` | structured metadata for a `kind: "signal"` event: `schema?`, `subject` (`{ type, id, label? }`), `condition`, `severity` (`info`, `watch` or `act`), `metrics?`, `confidence?`, `provenance?`, `artifactRef?` and `recipients?` |

An actor id in the source's declared `identityService` scheme carries the provider subject after the first colon,
preserving every opaque byte, such as `provider:urn:example:123`. Addresses remain addresses: a `mailto:` or `email:`
actor is an observed address and never a verified provider subject, while an address mislabelled with the provider
scheme, an email-basis identity claiming that scheme, or an empty or malformed subject is an invalid declared subject.
A source that declares no `identityService` stays address-only. For a source that opts in, conformance requires at
least one genuine provider subject across its accepted feed pages, permits legal address-only observations on other
pages, and refuses every invalid declared subject in the provider scheme even alongside a valid one, including on
detail answer pages. A declared service with no recorded source or no recorded cases fails conformance with
`sources.service` outside recording mode.

A `signal` event carries `signal` metadata and another kind carries none. The vocabulary stays opaque and generic:
`condition` names a computed condition, `subject` names what it is about, and `metrics` cites scalar measures
(`{ name, value, unit?, baseline?, delta?, window?, at? }`). `confidence` may state `value`, `lower`, `upper`,
`method`, `sampleSize` and `calibration`, with `lower <= value <= upper` and bounds from 0 to 1. `provenance` accepts
`manifestSha256`, `sqlHash`, `recipeId` and other opaque keys up to 4,096 bytes. `artifactRef` requires an `id` and
may carry `type`, `version`, an https `url` and `label`. `recipients` names at most 20 recipients in a shared workspace
as `{ id, role?, label? }`, where `id` is scheme-qualified such as `org:reviewer-one`. The whole `signal` object is
covered by the event hash.

Extensions use one rule: `x-<name>/<kind>`, both segments lowercase, at most 32 characters. A source's kind must be in
its own namespace (the first segment of its source id), so one plugin cannot speak in another's vocabulary.

A source with `private: true` produces private items: they go only to the person's own workspace, never to a shared one (decision 0091 item 8). Without a host, a page owner stays unverified and events carry no verified issuer, person, project or grant.

The hash covers the base fields and each optional field only when it is present, with object keys sorted. `ids` is
included only when present, so an event without it keeps the earlier hash. A source re-lists an item, with the same
`external_id`, when it changes; the new `hash` marks the edit.

`makeEvent(draft, { urlSchemes })` keeps an event's `url` when `eventUrlAllowed(url, urlSchemes)` accepts it. Without
`urlSchemes` it keeps only `https` links, as before. The source's manifest declares `urlSchemes` beside `urlHosts`;
`eventProblems` and `resultProblems` take the same `urlSchemes` in their options, and `acceptAnswer` passes the source's
declaration. A thumbnail and a fact's `url` stay `https`.

## Canonical schemas

The package publishes three JSON Schema documents, so a consumer validates against one source of truth rather than its
own copy:

| Id | Document |
|---|---|
| `events.event` | one event: `source`, `account`, `external_id`, `kind`, `occurred_at`, `thread`, `actors` (with `role`, `id`, `name`, `kind`, `identities` and `self`), `title`, `text`, `url`, `labels`, `hash`, the optional `reply_to`, `audience`, `domains`, `sections`, `parts`, `facts`, `signal`, `ids` and `thumbnail` |
| `events.page` | one page: the required `source`, `account`, `owner`, `events`, `cursor`, `more` and `trust`, and the optional `scope`, `refused`, `failed`, `removals`, `gap`, `cost`, `plugin` and `asOf` |
| `events.removal` | one removal: `external_id`, `at` and `reason` |

They are `EVENT_SCHEMA`, `PAGE_SCHEMA` and `REMOVAL_SCHEMA` in this module, and `npm run build` writes them to
`dist/schemas/events.event.json`, `events.page.json` and `events.removal.json`. Each sets `additionalProperties: true`:
a host ignores a field a later wire version adds, so a page that carries one still validates. A manifest stays strict.
`eventProblems` and `resultProblems` still check what a schema cannot express: the hash, the order, the source's own
kind and namespace, the one-gap rule and the page size. The published `events.event` `url` pattern accepts any
lowercase scheme that is not forbidden, because a JSON Schema cannot know a source's `urlSchemes`; `eventProblems` with
the source's `urlSchemes` is the real check. A consumer that validated events with the published schema alone had an
https-only guarantee before this change. It no longer has one: the schema now accepts any lowercase scheme that is not
forbidden, for every source. Check a link with `eventUrlAllowed` and the source's `urlSchemes`.

## Cursors

A cursor is opaque base64url JSON of at most 1,024 characters, bound to `(plugin, source, account, scope)`. The binding
is a 16-hex-digit hash inside the cursor, so a cursor from another plugin, source, account or scope is refused as
`foreign` rather than restarted. The hash catches mix-ups; it is not a signature. A source still checks the state it
keeps inside the cursor, and the grant (not the cursor) decides what may be read.

An app saves its cursor in the same transaction as the page it accepts. `failed[]` holds the cursor back; `refused[]`
does not.

## Errors

Every failure reads `CODE: What happened. Next step: What to do.` from one table (contract §12). A thrown
failure is always in the table. A plugin may add a code that only `status` shows, and declares it in
`capabilities.errors` (contract §12). The events module exports `ERROR_CODES`, `SourceError` and `parseSourceError`, and
`errorCodeOf` answers whether a code is in the table.

## Conformance

The conformance kit's recorded-source checks live in `conformance` (`internal/events-conformance.ts`): each recorded
page is checked with `resultProblems` and `read.acceptAnswer`, and the checks prove the page shape, the sizes, the
order, the hash, the kinds, the refusals, `failed` holding the cursor, one gap per read, the removals and the error
codes. `npm run conformance:self-test` runs the kit over the examples in `examples/`.

## Exports

| Export | Does |
|---|---|
| `EVENT_KINDS`, `EVENTS_LIST`, `EVENT_LIMITS`, `EXTENSION_KIND`, `EXTENSION_NAME`, `EXTENSION_SEGMENT_MAX`, `FIRST_RUN_HOURS`, `MAX_BYTES`, `MAX_PAGE_BYTES`, `PROBE_LIMITS`, `TRUST`, `SINCE_PATTERN`, `SOURCE_PATTERN`, `SCOPE_KEY_PATTERN`, `SIGNAL_SEVERITIES` | the model's constants, patterns, bounds and signal severities |
| `CoreKind`, `EventKind`, `ExtensionKind`, `GapReason`, `RefusalReason`, `RemovalReason`, `ActorKind`, `ActorRole`, `Audience`, `AttendanceResponse`, `CommitmentState`, `FactType`, `IdentityStrength`, `SignalSeverity` | the closed sets and their types |
| `GAP_REASONS`, `REFUSAL_REASONS`, `REMOVAL_REASONS`, `ACTOR_KINDS`, `ACTOR_ROLES`, `AUDIENCES`, `AUTHOR_ROLES`, `ATTENDANCE_RESPONSES`, `COMMITMENT_STATES`, `FACT_TYPES`, `IDENTITY_STRENGTHS` | the values those sets hold |
| `SourceEvent`, `EventDraft`, `EventActor`, `EventFact`, `EventIdentity`, `EventPart`, `EventSection`, `EventSignal`, `SignalArtifactRef`, `SignalConfidence`, `SignalMetric`, `SignalProvenance`, `SignalRecipient`, `SignalSubject`, `EventsCost`, `EventsGap`, `EventsListIdentity`, `EventsListInput`, `EventsListRequest`, `EventsListResult`, `EventsOwner`, `EventsRemoval`, `FailedEvent`, `MakeEventOptions`, `PageExtras`, `ProbeInput`, `ProbeResult`, `RefusedEvent`, `FactCommitment`, `FactMeetingAttended`, `FactPersonAttribute`, `Scope` | the page, the event, the signal, the probe and the fact shapes |
| `makeEvent`, `eventHash`, `screenEvents`, `secretKinds`, `oldestFirst` | normalise an event, hash it, and refuse a secret or instruction-shaped text |
| `resultProblems`, `eventProblems`, `factProblems`, `signalProblems`, `removalProblems`, `scopeProblems`, `fitPage` | the checks and the page-size fit |
| `eventsListResult`, `parseEventsListInput`, `parseProbeInput`, `probeResult`, `probeResultProblems`, `sinceTime`, `startTime` | the events call: its input, its default window and its answer; `probeResultProblems` checks a source's probe and requires `source`, so a plugin with no source checks its probe with `PROBE_SCHEMA` |
| `PAGE_SCHEMA`, `EVENT_SCHEMA`, `REMOVAL_SCHEMA`, `PROBE_SCHEMA`, `LIST_OPTIONS_SCHEMA`, `EVENTS_LIST_INPUT_SCHEMA` | the canonical JSON Schema of an events page, of one event, of one removal, of a probe answer (`source` is optional, as a source-less plugin has none, and `cost` uses the page's exact measured-usage shape), of a `list_*` method's `{ options }` answer, and of `events_list`'s input, for a handler's `output` and `input` |
| `extensionNamespace`, `isEventKind`, `isEventKindIn`, `isExtensionName`, `sourceNamespace` | the `x-<name>/<kind>` namespace rules |
| `ERROR_CODES`, `ErrorCode`, `errorCodeOf`, `SourceError`, `parseSourceError` | the one error table (contract §12) |
| `EventProblemOptions`, `ScreenOptions`, `ParseOptions` | the options of the checks |

`cut`, `PAGE` and `PROBE` are internal to the package: they are not exported from `./events`, so a plugin names its
`probe` method itself and passes the source's `maxBytes`, or `MAX_PAGE_BYTES`, to `fitPage`.
