import { type Scope } from "../cursor.js";
import { type JsonSchema, type Owner } from "../manifest/types.js";
export type { Scope } from "../cursor.js";
export { secretKinds } from "./secrets.js";
/** The tool's and the tools-RPC method's name. */
export declare const EVENTS_LIST = "events_list";
/** The core kinds of an event (contract §7). */
export declare const EVENT_KINDS: readonly ["message", "meeting", "session", "bookmark", "issue", "pr", "commit", "doc", "event", "task", "file", "signal"];
export type CoreKind = (typeof EVENT_KINDS)[number];
/** A plugin's own kind: `x-<plugin>/<kind>`, such as `x-acme/reminder`. */
export type ExtensionKind = `x-${string}/${string}`;
export type EventKind = CoreKind | ExtensionKind;
/** The most characters each segment of an `x-<namespace>/<name>` takes: the namespace, and the name. */
export declare const EXTENSION_SEGMENT_MAX = 32;
/**
 * The one rule for an extension name, an event kind (`x-acme/reminder`) or a snapshot output (`x-acme/receipt`):
 * `x-`, a lowercase namespace word, `/`, a lowercase name word, each of 1 to `EXTENSION_SEGMENT_MAX` characters.
 * The registry and every consumer use this pattern rather than their own.
 */
export declare const EXTENSION_NAME: RegExp;
/** An extension kind: `EXTENSION_NAME`, the one rule for kinds and outputs. */
export declare const EXTENSION_KIND: RegExp;
/** True for an extension name, a kind or an output, by `EXTENSION_NAME`. */
export declare const isExtensionName: (name: unknown) => name is ExtensionKind;
/** True for a core kind, or an extension kind (`EXTENSION_NAME`). */
export declare const isEventKind: (kind: unknown) => kind is EventKind;
/** An extension kind's namespace: `acme` in `x-acme/reminder`; undefined for a core kind or a malformed one. */
export declare function extensionNamespace(kind: string): string | undefined;
/**
 * True for a core kind, or an extension kind in `namespace`: the first segment of the source's id (`acme` for
 * `acme.reminders`). An extension kind of another namespace is refused, so one plugin cannot speak in another's
 * vocabulary.
 */
export declare function isEventKindIn(kind: unknown, namespace: string): kind is EventKind;
/** The namespace of a source id: its first dotted segment (`gws` in `gws.gmail`). */
export declare const sourceNamespace: (sourceId: string) => string;
/** The most characters each field takes, and the most items each list takes. */
export declare const EVENT_LIMITS: {
    readonly source: 64;
    readonly account: 128;
    readonly externalId: 512;
    readonly thread: 512;
    readonly title: 300;
    readonly text: 4096;
    readonly url: 2048;
    readonly actors: 20;
    readonly actorRole: 32;
    readonly actorId: 320;
    readonly actorName: 200;
    readonly labels: 20;
    readonly label: 64;
    readonly ownerId: 320;
    readonly ownerLabel: 200;
    readonly cursor: 1024;
    readonly scopeKeys: 16;
    readonly scopeKey: 64;
    readonly scopeValues: 64;
    readonly scopeValue: 256;
    readonly refused: 500;
    readonly failed: 500;
    readonly detail: 200;
    readonly costUnits: 8;
    /** The identities one actor may carry, and the lengths of each part of one. */
    readonly identities: 10;
    readonly identityBasis: 64;
    /** The identifier map one event may carry: at most 16 identifiers, keys up to 64 characters, string values up to 256. */
    readonly idKeys: 16;
    readonly idKey: 64;
    readonly idValue: 256;
    /** The metadata one event may carry. */
    readonly replyTo: 512;
    readonly domains: 20;
    readonly domain: 253;
    readonly sections: 20;
    readonly sectionHeading: 300;
    readonly parts: 50;
    readonly partId: 512;
    /** The facts one event may carry, and the lengths of their fields. */
    readonly facts: 20;
    readonly factKey: 200;
    readonly factTitle: 300;
    readonly factAttribute: 120;
    /** The structured metadata one `signal` event may carry, and the lengths of its fields. */
    readonly signalSchema: 128;
    readonly signalSubjectType: 64;
    readonly signalSubjectId: 320;
    readonly signalSubjectLabel: 200;
    readonly signalCondition: 300;
    readonly signalMetrics: 20;
    readonly signalMetricName: 64;
    readonly signalMetricValue: 100;
    readonly signalMetricUnit: 20;
    readonly signalMetricWindow: 64;
    readonly signalConfidenceMethod: 64;
    readonly signalConfidenceCalibration: 128;
    readonly signalObjectBytes: 4096;
    readonly signalArtifactId: 320;
    readonly signalArtifactType: 64;
    readonly signalArtifactVersion: 128;
    readonly signalArtifactLabel: 200;
    readonly signalRecipients: 20;
    readonly signalRecipientRole: 32;
};
/** `limit`'s default and inclusive range. */
export declare const PAGE: {
    readonly default: 100;
    readonly min: 1;
    readonly max: 500;
};
/**
 * The most bytes of JSON one result holds when the source declares no `maxBytes`: 64 KB, the manifest's default
 * `maxBytes` and the host's RPC cap. A source that declares a larger `maxBytes` (at most 1 MB) passes it to `fitPage`,
 * and the conformance takes it.
 */
export declare const MAX_PAGE_BYTES = 65536;
/** The manifest's `maxBytes`: its default and its ceiling. */
export declare const MAX_BYTES: {
    readonly default: 65536;
    readonly max: 1048576;
};
/** Where a listing starts when the call has neither cursor nor since: this many hours before now. */
export declare const FIRST_RUN_HOURS = 24;
export declare const TRUST: "untrusted";
/**
 * What kind of actor an actor is: a person, an agent, a bot or a service. Absent means "not known to be one",
 * never a confirmed person. `kind` is required for every agent, bot and service actor a plugin can recognise.
 */
export declare const ACTOR_KINDS: readonly ["person", "agent", "bot", "service"];
export type ActorKind = (typeof ACTOR_KINDS)[number];
/**
 * The roles the contract gives a meaning: `from` is the author, at most one per event, and `author` is read as
 * its alias; `to`, `cc` and `bcc` are recipients, `mentioned` an actor the provider resolves from a mention, and the
 * rest keep their meaning. An unknown role is read as "involved", so a plugin may name its own.
 */
export declare const ACTOR_ROLES: readonly ["from", "author", "to", "cc", "bcc", "mentioned", "assignee", "creator", "reviewer", "organizer", "attendee", "owner", "speaker", "agent"];
export type ActorRole = (typeof ACTOR_ROLES)[number];
/**
 * The roles that name an event's author: `from`, and its alias `author`. A page may list several — a `From`
 * header carries several addresses, and gws lists one `from` actor for each — so a consumer reads the first `from`, or
 * else the first `author`, as the author. The kit's `one-author` is a plugin's authoring-time check, not a page rule.
 */
export declare const AUTHOR_ROLES: readonly ["from", "author"];
/** How strong an identity is: `strong` from an authenticated source, `weak` as observed. */
export declare const IDENTITY_STRENGTHS: readonly ["strong", "weak"];
export type IdentityStrength = (typeof IDENTITY_STRENGTHS)[number];
/**
 * Another id the plugin knows for one actor. `id` is scheme-qualified and never the actor's own `id`;
 * `strength` says whether an authenticated source gave it; `basis` names the provider field it came from, such as
 * `slack.profile.email`. Only a strong identity merges people automatically, and never without the person's word.
 */
export interface EventIdentity {
    readonly id: string;
    readonly strength: IdentityStrength;
    /** The provider field it came from, at most 64 characters, such as `slack.profile.email`. */
    readonly basis: string;
}
/**
 * Someone or something an event involves. `id` is a stable, scheme-qualified id: `mailto:…`, `slack:U…`, `github:…`.
 * `kind` says what it is, `identities` lists every other id the plugin knows for it, and `self` is a hint that it is
 * the signed-in person, which a consumer decides.
 */
export interface EventActor {
    readonly role: string;
    readonly id: string;
    readonly name?: string;
    readonly kind?: ActorKind;
    readonly identities?: EventIdentity[];
    readonly self?: boolean;
}
/** Who an item was for: a direct message, a group, a channel, mail, or a public place. Absent means unknown. */
export declare const AUDIENCES: readonly ["dm", "group", "channel", "email", "public"];
export type Audience = (typeof AUDIENCES)[number];
/** One heading of a long item, such as a meeting's notes. Its `text` is up to 4,096 characters of its own. */
export interface EventSection {
    readonly heading: string;
    readonly text: string;
}
/**
 * One part of a growing item, such as one turn of a session or of a transcript. A part's `id` and `text`
 * never change once listed, so a consumer may add the new parts only. `actor` names an actor id on the same event.
 */
export interface EventPart {
    readonly id: string;
    readonly text: string;
    readonly actor?: string;
}
/** The core fact types. There is no plugin-defined type, and no fact has a field for a sensitive trait. */
export declare const FACT_TYPES: readonly ["commitment", "person.attribute", "meeting.attended"];
export type FactType = (typeof FACT_TYPES)[number];
/** What a commitment is doing. */
export declare const COMMITMENT_STATES: readonly ["open", "done", "cancelled"];
export type CommitmentState = (typeof COMMITMENT_STATES)[number];
/** How someone answered a meeting invitation. */
export declare const ATTENDANCE_RESPONSES: readonly ["accepted", "declined", "tentative", "needs_action"];
export type AttendanceResponse = (typeof ATTENDANCE_RESPONSES)[number];
/**
 * A commitment the source already holds in code: `key` is a stable id within the source and account, so two pages that
 * list one item give one key; `owner` and `counterparty` are actor ids on the same event; `state` is what the provider
 * says now. A consumer stamps the installed package's version on each fact it files, so a fact carries none.
 */
export interface FactCommitment {
    readonly type: "commitment";
    readonly key: string;
    readonly title: string;
    readonly owner: string;
    readonly counterparty?: string;
    /** `YYYY-MM-DD`. */
    readonly due?: string;
    readonly state: CommitmentState;
    readonly url?: string;
}
/** An attribute of a person, from structured profile or directory data only: at least one of the three. */
export interface FactPersonAttribute {
    readonly type: "person.attribute";
    readonly actor: string;
    readonly org?: string;
    readonly team?: string;
    readonly role?: string;
}
/** Who attended a meeting, and how they answered. */
export interface FactMeetingAttended {
    readonly type: "meeting.attended";
    readonly actor: string;
    readonly response: AttendanceResponse;
    readonly organizer: boolean;
}
/** A typed fact on an event: derived in the plugin's code from provider fields, never from free text. */
export type EventFact = FactCommitment | FactPersonAttribute | FactMeetingAttended;
/** How urgent a `signal` event is. */
export declare const SIGNAL_SEVERITIES: readonly ["info", "watch", "act"];
export type SignalSeverity = (typeof SIGNAL_SEVERITIES)[number];
/** What a signal is about: an opaque type and id, and optionally a label a person reads. */
export interface SignalSubject {
    readonly type: string;
    readonly id: string;
    readonly label?: string;
}
/** One measure a signal cites. Values are scalars, never prose. */
export interface SignalMetric {
    readonly name: string;
    readonly value: number | string | boolean | null;
    readonly unit?: string;
    readonly baseline?: number | string;
    readonly delta?: number;
    readonly window?: string;
    /** UTC, as `Date.prototype.toISOString` writes it. */
    readonly at?: string;
}
/** A signal's confidence or calibration metadata. Unknown fields stay opaque to the contract. */
export interface SignalConfidence {
    readonly value?: number;
    readonly lower?: number;
    readonly upper?: number;
    readonly method?: string;
    readonly sampleSize?: number;
    readonly calibration?: string;
    readonly [key: string]: unknown;
}
/** Provenance for a signal. The three named fields match a table snapshot's provenance; other keys stay opaque. */
export interface SignalProvenance {
    readonly manifestSha256?: string;
    readonly sqlHash?: string;
    readonly recipeId?: string;
    readonly [key: string]: unknown;
}
/** A reference to an artifact that holds a signal's evidence. Unknown fields stay opaque to the contract. */
export interface SignalArtifactRef {
    readonly id: string;
    readonly type?: string;
    readonly version?: string;
    readonly url?: string;
    readonly label?: string;
    readonly [key: string]: unknown;
}
/** One recipient of a signal in a shared workspace: a scheme-qualified id, and optionally a role and label. */
export interface SignalRecipient {
    readonly id: string;
    readonly role?: string;
    readonly label?: string;
}
/**
 * Structured metadata on a `kind: "signal"` event. It describes a computed condition and its evidence: never prose
 * instructions and never a domain record. The contract validates the shape and leaves the vocabulary opaque.
 */
export interface EventSignal {
    readonly schema?: string;
    readonly subject: SignalSubject;
    readonly condition: string;
    readonly severity: SignalSeverity;
    readonly metrics?: readonly SignalMetric[];
    readonly confidence?: SignalConfidence;
    readonly provenance?: SignalProvenance;
    readonly artifactRef?: SignalArtifactRef;
    readonly recipients?: readonly SignalRecipient[];
}
/** One normalised event, as a source lists it. A consumer adds its own id. */
export interface SourceEvent {
    readonly source: string;
    readonly account: string;
    readonly external_id: string;
    readonly kind: EventKind;
    /** UTC, as `Date.prototype.toISOString` writes it. */
    readonly occurred_at: string;
    readonly thread: string | null;
    readonly actors: EventActor[];
    readonly title: string;
    readonly text: string;
    /** An https link, or a link with a scheme the source declares in `urlSchemes`, to the thing in the source, or null. */
    readonly url: string | null;
    readonly labels: string[];
    /** `sha256:<hex>` of every other field, from `eventHash`. */
    readonly hash: string;
    /** The parent's `external_id`, or a source-scoped key such as `gmail-message:<Message-ID>`. */
    readonly reply_to?: string;
    /** Who the item was for. Absent means unknown. */
    readonly audience?: Audience;
    /** The recipients' lowercase domains, for mail and shared channels, at most 20. */
    readonly domains?: string[];
    /** A long item by heading, at most 20, each text of its own 4,096 characters. */
    readonly sections?: EventSection[];
    /** A growing item's parts, at most 50, whose ids and texts never change once listed. */
    readonly parts?: EventPart[];
    /** Typed facts the source derives in code, at most 20, each of a type the manifest declares. */
    readonly facts?: EventFact[];
    /** Structured metadata for a `kind: "signal"` event. Outside `eventHash` only when absent. */
    readonly signal?: EventSignal;
    /** #42: the item's https thumbnail, present only when the read asked and the item has one. Outside `eventHash`. */
    readonly thumbnail?: string;
    /** Identifiers its actions need, such as `owner`, `repo` and `number`, or `channel_id` and `ts`; bounded and hashed when present. */
    readonly ids?: Readonly<Record<string, string | number>>;
}
/** The signed-in source account, with the organizations its provider reports (#44 item 2). */
export type EventsOwner = Owner;
/** Why an event is refused for good: instruction-shaped text from someone else, a secret, not the owner's, or permanently unreadable. */
export declare const REFUSAL_REASONS: readonly ["instruction", "secret", "owner", "unreadable"];
export type RefusalReason = (typeof REFUSAL_REASONS)[number];
/** An event the source will never deliver. The consumer may advance its cursor past it. */
export interface RefusedEvent {
    readonly external_id: string;
    readonly reason: RefusalReason;
    /** One line, at most 200 characters, never the event's content: the secret kinds, for example. */
    readonly detail?: string;
}
/**
 * An event the source could not read this time. By default any entry holds the consumer's cursor back.
 * When `kept: true` is set, this page's cursor remembers the failed item and the source retries it by itself, so the
 * consumer may advance its cursor when every entry in `failed` sets `kept: true`.
 */
export interface FailedEvent {
    readonly external_id: string;
    /** An error code (`RATE_LIMITED`, `UNAVAILABLE`, …). */
    readonly code: string;
    readonly retryAfterSec?: number;
    /** True when the page's cursor remembers this failed item and retries it later on its own. */
    readonly kept?: true;
}
/**
 * Why a source no longer stands behind something it listed (#27): `deleted`, the provider's copy is gone; `withheld`,
 * the source may not show it now (a permission lost, a policy, a person's instruction); `expired`, the source no longer
 * keeps it.
 */
export declare const REMOVAL_REASONS: readonly ["deleted", "withheld", "expired"];
export type RemovalReason = (typeof REMOVAL_REASONS)[number];
/**
 * Something the source listed before and no longer stands behind (#27), so a consumer can retract what it derived.
 * `external_id` is the id the source listed, never a hash; `at` is when the source learned of it, UTC, never later
 * than the page's `asOf`. A removal is an answer, not a drop: the page's cursor covers it and it never holds a cursor
 * back, so no id is in both `removals[]` and `failed[]`. It may name an id that is also among the page's events (a
 * tombstone); a consumer applies the events first, then the removals.
 */
export interface EventsRemoval {
    readonly external_id: string;
    readonly at: string;
    readonly reason: RemovalReason;
}
/** Why history was lost: the provider expired it, or the source read only part of the window. */
export declare const GAP_REASONS: readonly ["expired", "window-truncated"];
export type GapReason = (typeof GAP_REASONS)[number];
/** History is lost from `since` (UTC ISO) up to the page's first event. */
export interface EventsGap {
    readonly reason: GapReason;
    readonly since: string;
}
/**
 * Provider-reported measured usage for a completed read: counts per declared price unit, an authoritative USD amount,
 * or both. A paid read policy converts it to exact USD micros against the source's declared price units and bound.
 */
export interface EventsCost {
    readonly units?: readonly {
        readonly per: string;
        readonly count: number;
    }[];
    readonly usd?: number;
    readonly usd_micros?: number;
}
export interface EventsListInput {
    readonly since?: string;
    readonly cursor?: string;
    readonly limit?: number;
    readonly account?: string;
    readonly source?: string;
    readonly scope?: Scope;
}
/**
 * The canonical JSON Schema of one event (contract §7 and §11), published as `events.event`. It names every field the
 * contract defines, `actors[].identities` included, and keeps `additionalProperties: true` so a consumer tolerates a
 * field a later wire version adds. A source uses `makeEvent` and `eventProblems` for the checks a schema cannot state,
 * such as the hash, a source's own kind and its `urlSchemes`.
 */
export declare const EVENT_SCHEMA: JsonSchema;
/**
 * The canonical JSON Schema of one removal (contract §7), published as `events.removal`: what the source listed before
 * and no longer stands behind.
 */
export declare const REMOVAL_SCHEMA: JsonSchema;
/**
 * The canonical JSON Schema of an events page (contract §7 and §11), published as `events.page`: whose page it is, its
 * events oldest first, its removals, the cursor and `more`, and the untrusted trust marker. `additionalProperties: true`
 * lets a page from a later wire version pass. A source reuses this constant for its `events_list` handler's output
 * instead of copying the shape.
 */
export declare const PAGE_SCHEMA: JsonSchema;
/**
 * The base input schema of `events_list`: `source`, `cursor`, `since`, `limit` and `scope`, each optional, and nothing
 * else at the top level. A source plugin reuses it as its handler's `input`; `parseEventsListInput`, with the source's
 * scope keys, is still what checks the values and refuses a scope key the source does not declare.
 */
export declare const EVENTS_LIST_INPUT_SCHEMA: JsonSchema;
export interface EventsListResult {
    /** The source every event names, also on an empty page. */
    readonly source: string;
    /** The account every event names, also on an empty page. */
    readonly account: string;
    readonly owner: EventsOwner;
    readonly events: SourceEvent[];
    readonly cursor: string;
    readonly more: boolean;
    readonly trust: typeof TRUST;
    /** The scope the page was read under, canonical (`canonicalScope`); absent for the whole source. */
    readonly scope?: Record<string, string | string[]>;
    readonly refused?: RefusedEvent[];
    readonly failed?: FailedEvent[];
    /** Things the source listed before and no longer stands behind (#27). */
    readonly removals?: EventsRemoval[];
    readonly gap?: EventsGap;
    readonly cost?: EventsCost;
    /** The plugin's package name or id. */
    readonly plugin?: string;
    /** When the source read the page, UTC ISO. */
    readonly asOf?: string;
}
/** An input after `parseEventsListInput`: `since` in epoch milliseconds, `limit` with its default, `scope` canonical. */
export interface EventsListRequest {
    readonly since?: number;
    readonly cursor?: string;
    readonly limit: number;
    readonly account?: string;
    readonly source?: string;
    readonly scope?: Record<string, string | string[]>;
    /** #42: the read asks for each item's `thumbnail`. Only a source that declares `thumbnails` accepts it. */
    readonly thumbnails?: true;
}
/** The one error table (contract §12). A plugin uses these codes; it does not declare its own. */
export declare const ERROR_CODES: readonly ["NEEDS_SIGN_IN", "SCOPE_MISSING", "ACCOUNT_REQUIRED", "ACCOUNT_UNKNOWN", "ACCOUNT_MISMATCH", "CURSOR_INVALID", "CURSOR_EXPIRED", "RATE_LIMITED", "BUDGET_EXCEEDED", "SOURCE_DISABLED", "TOO_LARGE", "INPUT_INVALID", "SOURCE_UNKNOWN", "NOT_FOUND", "SCHEMA_VIOLATION", "PERMISSION_DENIED", "PLAN_INVALID", "PLAN_USED", "GRANT_INVALID", "HOST_UNTESTED", "OPTIONS_INVALID", "UNAVAILABLE"];
export type ErrorCode = (typeof ERROR_CODES)[number];
/** The table's code for `code`, or undefined for a code the table does not hold. */
export declare function errorCodeOf(code: string): ErrorCode | undefined;
/**
 * A refusal in the contract's form, `CODE: what happened. Next step: what to do.`, with the code and its data. A
 * `RATE_LIMITED` or `BUDGET_EXCEEDED` may carry `retryAfterSec`; a `CURSOR_EXPIRED` carries the `gap`.
 */
export declare class SourceError extends Error {
    readonly code: string;
    readonly what: string;
    readonly next: string;
    readonly retryAfterSec?: number;
    readonly gap?: EventsGap;
    constructor(init: {
        readonly code: string;
        readonly what: string;
        readonly next: string;
        readonly retryAfterSec?: number;
        readonly gap?: EventsGap;
    });
}
/**
 * The code, its canonical code, what happened, the next step, and any valid `retryAfterSec`, read from a refusal: a
 * `SourceError`, or any error carrying those fields or a message in the contract's form. Undefined for an error with
 * no code.
 */
export declare function parseSourceError(error: unknown): {
    code: string;
    canonical?: ErrorCode;
    what: string;
    next?: string;
    retryAfterSec?: number;
} | undefined;
/** An ISO date (a UTC day), or an ISO date-time with seconds optional and `Z` or an offset. */
export declare const SINCE_PATTERN: RegExp;
/** A source's name: a lowercase word such as gmail or history. */
export declare const SOURCE_PATTERN: RegExp;
/** A scope key: a word such as `label`, `channels` or `repositories`. */
export declare const SCOPE_KEY_PATTERN: RegExp;
/** `since` in epoch milliseconds; undefined when it is not one of the accepted forms or not a real time. */
export declare function sinceTime(since: string): number | undefined;
/** A scope's problems against the keys a source declares, one sentence each, naming keys and never values. */
export declare function scopeProblems(scope: unknown, keys: readonly string[]): string[];
/** How a source parses its input: the scope keys it declares (`scope.keys` in its manifest), none by default. */
export interface ParseOptions {
    readonly scopeKeys?: readonly string[];
    /** #42: the source declares `thumbnails: true`, so the read may ask for `thumbnail`s. */
    readonly thumbnails?: boolean;
}
/**
 * The input checked and normalised, or the problems with it, one sentence each, naming fields and never values.
 * `scope` is accepted only when `options.scopeKeys` declares keys: a source that does not read a scope must refuse
 * one rather than ignore it, since ignoring it would read more than the consumer asked for. `thumbnails` is accepted
 * the same way: only from a source that declares it, and only as `true`.
 */
export declare function parseEventsListInput(input: unknown, options?: ParseOptions): {
    ok: true;
    value: EventsListRequest;
} | {
    ok: false;
    problems: string[];
};
/** Where a listing without a cursor starts: `since`, or `FIRST_RUN_HOURS` before `now`. */
export declare function startTime(request: Pick<EventsListRequest, "since">, now: number): number;
/** At most `max` characters, ending in `…` when cut, never splitting a surrogate pair. */
export declare function cut(text: string, max: number): string;
/**
 * `sha256:` and the hex digest of every field but the hash, in a fixed order. An optional field is appended, with its
 * name, only when it is present, so a plugin's metadata and its key order do not change the hash of a plain event.
 */
export declare function eventHash(event: Omit<SourceEvent, "hash">): string;
/** What a source fills in for `makeEvent`; it normalises the rest. */
export interface EventDraft {
    readonly source: string;
    readonly account: string;
    readonly external_id: string;
    readonly kind: EventKind;
    /** A Date, epoch milliseconds, or a string `Date.parse` reads. */
    readonly occurred_at: Date | number | string;
    readonly thread?: string | null;
    readonly actors?: readonly {
        readonly role: string;
        readonly id: string;
        readonly name?: string | null;
        readonly kind?: ActorKind;
        readonly identities?: readonly EventIdentity[];
        readonly self?: boolean;
    }[];
    readonly title?: string | null;
    readonly text?: string | null;
    readonly url?: string | null;
    readonly labels?: readonly string[];
    readonly reply_to?: string | null;
    readonly audience?: Audience | null;
    readonly domains?: readonly string[];
    readonly sections?: readonly {
        readonly heading: string;
        readonly text: string;
    }[];
    readonly parts?: readonly {
        readonly id: string;
        readonly text: string;
        readonly actor?: string;
    }[];
    readonly facts?: readonly EventFact[];
    /** Structured metadata for a `kind: "signal"` event. */
    readonly signal?: EventSignal | null;
    /** #42: present only when the read asked for thumbnails. The field is outside `eventHash`. */
    readonly thumbnail?: string | null;
    /** Identifiers its actions need; omitted from the event and its hash when absent. */
    readonly ids?: Readonly<Record<string, string | number>> | null;
}
/** The options `makeEvent` takes: the source's declared `urlSchemes`. */
export interface MakeEventOptions {
    /** The source's `urlSchemes`: extra link schemes an event's `url` may use besides https. */
    readonly urlSchemes?: readonly string[];
}
/**
 * A `SourceEvent` from a draft: the time in UTC ISO form, the title on one line and cut to 300 characters, the text cut
 * to 4096, actors without blanks or repeats and at most 20, labels likewise, a url only when it is https or has a
 * scheme the source declares in `options.urlSchemes`, the metadata normalised, and the hash. An actor's `kind`,
 * identities and `self` are kept as the plugin gave them, and so are an event's facts: `eventProblems` is where a wrong
 * one is refused. Throws when the time is not a real time.
 */
export declare function makeEvent(draft: EventDraft, options?: MakeEventOptions): SourceEvent;
/** Events oldest first; events at the same time keep their order. */
export declare function oldestFirst<T extends Pick<SourceEvent, "occurred_at">>(events: readonly T[]): T[];
/**
 * How many of `events`, in the order given, fit in one result: at most `limit`, and as many as keep the result's JSON
 * within `maxBytes` (`MAX_PAGE_BYTES` by default; pass the descriptor's `maxBytes`), but always at least one.
 */
export declare function fitPage(events: readonly SourceEvent[], limit: number, maxBytes?: number): number;
/** How `screenEvents` decides. Without predicates, only the secret pattern refuses. */
export interface ScreenOptions {
    /** False when the event is not the signed-in owner's (a shared mailbox, a delegated calendar). */
    readonly ownedBy?: (event: SourceEvent) => boolean;
    /** True when the event is instruction-shaped text from someone else. The library has no default. */
    readonly instruction?: (event: SourceEvent) => boolean;
    /** The secret detector; `secretKinds` by default. */
    readonly secrets?: (text: string) => readonly string[];
}
/**
 * The events a page may carry, and those it refuses for good, in order: not the owner's, then a secret in the title or
 * text, then instruction-shaped. A refusal's detail never holds the content.
 */
export declare function screenEvents(events: readonly SourceEvent[], options?: ScreenOptions): {
    events: SourceEvent[];
    refused: RefusedEvent[];
};
/** The tools-RPC method and tool every source plugin names `probe`: one per plugin, called per source. */
export declare const PROBE = "probe";
/** `probe`'s input: the source (the plugin's first without it) and the account (its default without it). Nothing else. */
export interface ProbeInput {
    readonly source?: string;
    readonly account?: string;
}
/** The provider sign-in scopes a probe may list: at most this many, each at most this long. */
export declare const PROBE_LIMITS: {
    readonly scopes: 64;
    readonly scope: 256;
};
/**
 * What `probe` answers: whose the source is and what its sign-in holds, and nothing it reads. `owner.id` is the id a
 * host keys its cache on and `$me` resolves to. `scopes` are the provider sign-in's scopes, so a Calendar-only sign-in
 * can be told apart. `cost` is what the provider charged for the probe, for a billed source such as X (its own price
 * table, per §2.2 `cost.probe`). `trust` is "untrusted", as on every result.
 */
export interface ProbeResult {
    readonly source: string;
    readonly account: string;
    readonly owner: EventsOwner;
    readonly scopes?: string[];
    readonly cost?: EventsCost;
    readonly trust: typeof TRUST;
}
/**
 * The JSON Schema of a probe answer (contract §11): whose the account is, the sign-in's scopes, what the probe cost, and
 * the untrusted marker. `source` is named by a source's probe and left out by a plugin with no source. It has no field
 * for content, so a probe that returned an event or its text fails. A plugin reuses this constant for its `probe`
 * handler's output instead of copying the shape.
 */
export declare const PROBE_SCHEMA: JsonSchema;
/**
 * The JSON Schema of a list-options answer (contract §11): `{ options: [{ id, label? }] }`, the shape a `list_*`
 * method answers so a person can confirm a scope value. `id` is the value the read takes; `label` is what the person
 * reads, at most 200 characters. A plugin reuses this constant instead of copying the shape.
 */
export declare const LIST_OPTIONS_SCHEMA: JsonSchema;
/** `probe`'s input checked, or its problems, naming fields and never values. Anything but source and account is refused. */
export declare function parseProbeInput(input: unknown): {
    ok: true;
    value: ProbeInput;
} | {
    ok: false;
    problems: string[];
};
/** A probe answer for `identity`, with the sign-in's scopes and the probe's cost when given. */
export declare function probeResult(identity: EventsListIdentity, extras?: {
    readonly scopes?: readonly string[];
    readonly cost?: EventsCost;
}): ProbeResult;
/**
 * A source's probe answer's problems, one sentence each; none when it keeps the contract for a source, so `source` is
 * required here (`read` checks a source's probe with this). A plugin with no source has no source to name: it checks its
 * probe against `PROBE_SCHEMA`, where `source` is optional. Its keys are exactly
 * `source, account, owner, scopes?, cost?, trust`, so a probe that returned content (events, data, text) fails. With
 * `expected`, the source and the account must be the ones asked for.
 */
export declare function probeResultProblems(result: unknown, expected?: {
    readonly source?: string;
    readonly account?: string;
}): string[];
/** Whose a result is: the source and account it lists, and the signed-in owner of that account. */
export interface EventsListIdentity {
    readonly source: string;
    readonly account: string;
    readonly owner: EventsOwner;
}
/** The page result's optional parts; each is written only when given. Empty `refused` and `failed` lists are left out. */
export interface PageExtras {
    readonly scope?: Scope;
    readonly refused?: readonly RefusedEvent[];
    readonly failed?: readonly FailedEvent[];
    readonly removals?: readonly EventsRemoval[];
    readonly gap?: EventsGap;
    readonly cost?: EventsCost;
    readonly plugin?: string;
    readonly asOf?: string;
}
/** A result, with its source, account, owner and trust marker, and the optional parts given. */
export declare function eventsListResult(identity: EventsListIdentity, events: readonly SourceEvent[], cursor: string, more: boolean, extras?: PageExtras): EventsListResult;
/**
 * One fact's problems, one sentence each; none when it keeps the contract. Each actor reference must be an actor id on
 * the same event, which is `actors`. The shape is closed: a fact carries no version (a consumer stamps the installed
 * package's) and no field for a sensitive trait.
 */
export declare function factProblems(fact: unknown, actors: ReadonlySet<string>, where?: string): string[];
/**
 * One `signal` metadata object's problems, one sentence each; none when it keeps the contract. The shape is bounded
 * and closed at the signal and its metric and recipient entries; `confidence`, `provenance` and `artifactRef` keep
 * unknown keys opaque up to their byte cap. The vocabulary is opaque: no field names a domain record.
 */
export declare function signalProblems(signal: unknown, where?: string): string[];
/** The event fields a read may allow beyond the contract's own. */
export interface EventProblemOptions {
    /** #42: the read asked for thumbnails, so `thumbnail` is allowed when the item has one. */
    readonly thumbnails?: boolean;
    /** The source's `urlHosts`: a thumbnail's host must match one. */
    readonly urlHosts?: readonly string[];
    /** The source's `urlSchemes`: extra link schemes an event's `url` may use besides https. */
    readonly urlSchemes?: readonly string[];
}
/** One event's problems, one sentence each; none when it keeps the contract. */
export declare function eventProblems(event: unknown, where?: string, options?: EventProblemOptions): string[];
/**
 * A page's `removals[]` problems (#27), one sentence each; none when it is absent or keeps the contract: at most 500
 * entries of exactly `{ external_id, at, reason }`, each id once, none also in `failed[]`, and no `at` later than the
 * page's `asOf`. An id may also be among the page's events. The conformance kit's `removals-are-final` reports these.
 */
export declare function removalProblems(result: unknown): string[];
/**
 * A result's problems: its shape, every event, the order, the limit and the size, and each optional addition that is
 * present. None when it keeps the contract. `maxBytes` is the source's declared cap, `MAX_PAGE_BYTES` by default.
 */
export declare function resultProblems(result: unknown, limit?: number, maxBytes?: number, options?: EventProblemOptions): string[];
