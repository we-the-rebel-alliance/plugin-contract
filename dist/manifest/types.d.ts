/**
 * The plain types and constants of the v2 manifest: the one top-level `capabilities` key of a plugin's
 * `package.json` (contract §4).
 *
 * A manifest declares what a plugin can do, never where an app should put it. Everything here is JSON: the types
 * below are the value after validation, and nothing in this file imports a host, a schema library or another module.
 */
/** The manifest's wire version. Independent of the package's semver (contract §4). */
export declare const MANIFEST_VERSION: 2;
/** Exact host supported by this wire revision. */
export declare const OPENCODE_RANGE: "2.6.7";
export declare const TESTED_OPENCODE: "2.6.7";
export declare function hostInRange(version: string): boolean;
/** A service audience a plugin requests short-lived resource tokens for (decision 0055). */
export declare const AUDIENCE_NAME: RegExp;
/** The most service audiences one plugin manifest may declare. */
export declare const AUDIENCES_LIMIT: 16;
/** The host-neutral service-embedding declaration protocol version (ADR 0004/0007, #217). */
export declare const SERVICE_PROTOCOL: 1;
/** Capabilities a service plugin may declare for host embedding. */
export declare const SERVICE_CAPABILITIES: readonly ["ticket", "renewal", "wake", "delivery", "narrow", "announcement"];
export type ServiceCapability = (typeof SERVICE_CAPABILITIES)[number];
/** Host capabilities a service plugin may require before it accepts embedded mode. */
export declare const SERVICE_HOST_CAPABILITIES: readonly ["service.ticket@1", "service.renewal@1", "service.wake@1", "service.delivery@1"];
export type HostServiceCapability = (typeof SERVICE_HOST_CAPABILITIES)[number];
/**
 * Host-neutral service-embedding declaration a service plugin puts under `capabilities.service` (#217).
 *
 * It says which protocol version and capabilities the plugin offers and which host capabilities it requires; it names
 * no host product. A host that does not offer a required capability refuses with `HOST_UNTESTED`.
 */
export interface ServiceInfo {
    readonly protocol: typeof SERVICE_PROTOCOL;
    readonly capabilities: readonly ServiceCapability[];
    readonly requires?: readonly HostServiceCapability[] | undefined;
}
/** A plugin's name: 1–31 lowercase letters or digits, no hyphen, which separates an account alias (§3). */
export declare const PLUGIN_NAME: RegExp;
/** An app-only key: `x-<app>`, lowercase, ignored by every other app. */
export declare const EXTENSION_KEY: RegExp;
/** The classes a method may have (§6). */
export declare const METHOD_CLASSES: readonly ["read", "write", "send", "share", "delete", "export", "admin"];
export type MethodClass = (typeof METHOD_CLASSES)[number];
/** Whether a method takes an `account` (§6). */
export declare const METHOD_ACCOUNTS: readonly ["optional", "none"];
export type MethodAccounts = (typeof METHOD_ACCOUNTS)[number];
/** A method's optional narrowing of the access setting (§6): ask or deny, never allow. */
export declare const METHOD_EFFECTS: readonly ["ask", "deny"];
export type MethodEffect = (typeof METHOD_EFFECTS)[number];
/**
 * True when a `share_*` method only previews a share, so it is a read rather than a share mutation (§6). A preview
 * answers a plan and changes no one's access, so `share_preview` and `share_<noun>_preview` declare class `read`, while
 * `share`, `share_commit` and every other `share_*` method stay class `share`. A name may carry the `mcp:` prefix.
 */
export declare function isSharePreview(method: string): boolean;
/** How a plugin signs in to its accounts (§5). */
export declare const ACCOUNT_MECHANISMS: readonly ["integration", "mcp", "local"];
export type AccountMechanism = (typeof ACCOUNT_MECHANISMS)[number];
/** A source reads an events feed or the latest state (§7). */
export declare const SOURCE_KINDS: readonly ["events", "snapshot"];
export type SourceKind = (typeof SOURCE_KINDS)[number];
/**
 * The semantic medium or system a source reads from (§7, #197).
 * Host-neutral and vendor-neutral: consumers map this closed set to their own internal kinds without hardcoding
 * plugin package names or vendor ids.
 */
export declare const SOURCE_CATEGORIES: readonly ["email", "chat", "meeting", "calendar", "session", "document", "file", "web", "work", "code", "social"];
export type SourceCategory = (typeof SOURCE_CATEGORIES)[number];
/** How `resolveSourceCategory` settled a source's category (#197). */
export type SourceCategoryVia = "declared";
/** The result of `resolveSourceCategory`: one settled category with its provenance, or why none could be settled. */
export type SourceCategoryResolution = {
    readonly ok: true;
    readonly category: SourceCategory;
    readonly via: SourceCategoryVia;
} | {
    readonly ok: false;
    readonly reason: "unmatched";
};
/** How a source can nudge a consumer (§7). */
export declare const SOURCE_SIGNALS: readonly ["bus", "mcp-events", "webhook"];
export type SourceSignal = (typeof SOURCE_SIGNALS)[number];
/** What a read costs (§7). */
export declare const COST_CLASSES: readonly ["free", "metered", "billed"];
export type CostClass = (typeof COST_CLASSES)[number];
/** What an action does beyond the person's own machine (§8). */
export declare const ACTION_EFFECTS: readonly ["local", "notify", "spend", "irreversible"];
export type ActionEffect = (typeof ACTION_EFFECTS)[number];
/** Where a plugin's own error code is shown (§12). A code a handler throws is read as `UNAVAILABLE`, so only `status` has one. */
export declare const ERROR_SURFACES: readonly ["status"];
export type ErrorSurface = (typeof ERROR_SURFACES)[number];
/** Bus events a manifest may declare (§10). */
export declare const BUS_EVENTS: readonly ["changed", "status", "account"];
export type BusEvent = (typeof BUS_EVENTS)[number];
/** A plugin's own telemetry catalogue declaration (`decision 0053 §16`). */
export interface TelemetryInfo {
    /** Relative POSIX path inside the installed package to the brick catalogue (such as `telemetry/catalogue.json`). */
    readonly catalogue: string;
    /** Optional SHA-256 hex digest of the catalogue file (64 lower-case hex digits). */
    readonly sha256?: string | undefined;
}
/**
 * The events that may change a plugin's tool list (§4). A plugin declares a closed subset in `toolList.changesOn`, or
 * says the list is stable; an event outside the subset never changes the list, so a host keeps the listing it has.
 */
export declare const TOOL_LIST_EVENTS: readonly ["sign_in", "sign_out", "account_change", "credential_refresh"];
export type ToolListEvent = (typeof TOOL_LIST_EVENTS)[number];
/** The most bytes a source may declare for one answer (1 MB), and the default when it declares none (64 KB). */
export declare const MAX_BYTES_LIMIT = 1048576;
export declare const MAX_BYTES_DEFAULT = 65536;
/** A source's `service` (#44 item 1): the most characters its id and its label may take. */
export declare const SERVICE_ID_MAX = 128;
export declare const SERVICE_LABEL_MAX = 64;
/**
 * The most characters a source's `identityService` name may take: the identity service its actor ids belong to, such as
 * `slack`. The value is open: a plugin names the service its deployment's Identity knows, and this contract does not
 * hold a list.
 */
export declare const SERVICE_NAME_MAX = 64;
/** A probe owner's organizations (#44 item 2): at most five. */
export declare const OWNER_ORGS_LIMIT = 5;
/** The most characters a thumbnail URL may take (#42), the limit of `url` and the registry's `image.url`. */
export declare const THUMBNAIL_URL_MAX = 2048;
/** A JSON Schema object, as a manifest carries one. The package does not generate or rewrite it. */
export type JsonSchema = Readonly<Record<string, unknown>>;
/** A vendor: who makes the provider a plugin talks to. */
export interface Vendor {
    /** A stable lowercase id, such as `google`. */
    readonly id: string;
    /** The name a person sees, such as `Google`. */
    readonly name: string;
    /** The vendor's main domain, such as `google.com`. No scheme, no path. */
    readonly domain: string;
}
/** One icon the package ships. */
export interface Icon {
    /** A path inside the installed package, such as `assets/icon.svg`. */
    readonly src: string;
    /** The image's MIME type, such as `image/svg+xml`. */
    readonly type: string;
}
/** The OpenCode range and the releases the plugin was tested on (§4, D7). */
export interface HostRange {
    /** The exact supported release. */
    readonly opencode: typeof OPENCODE_RANGE;
    /** The releases CI ran. Empty until verified. */
    readonly tested: readonly (typeof TESTED_OPENCODE)[];
}
/** A plugin's identity (§3, §4). */
export interface PluginInfo {
    /** The one name everything derives from: 1–31 lowercase letters or digits, no hyphen. */
    readonly name: string;
    /** The name a person sees, such as `Google Workspace`. */
    readonly title: string;
    /** One sentence on what the plugin does. */
    readonly summary: string;
    readonly vendor: Vendor;
    /** At least one icon; a consumer picks the size it needs. */
    readonly icons: readonly Icon[];
    readonly host: HostRange;
    /** Explicit local-machine opt-in: only send, share and spending tools force a fresh question. */
    readonly localMachine?: true | undefined;
}
/** Per-user write attribution declaration for an account-taking plugin (#172, #186). */
export interface AccountAttribution {
    readonly kind: "none" | "on_behalf_of";
    readonly header?: string | undefined;
}
/** How accounts work for a plugin that signs in (§5). */
export interface AccountsInfo {
    /** Where the credentials live. */
    readonly via: AccountMechanism;
    /** A JSON-Schema `$ref` to the profile schema in `options` (§5). */
    readonly profile?: {
        readonly $ref: string;
    } | undefined;
    /** Optional closed JSON Schema governing runtime-added account profiles (`accounts_add`), separate from static `options.accounts`. */
    readonly dynamicProfile?: Readonly<Record<string, unknown>> | undefined;
    /** The scheme a probe's owner id uses, such as `mailto`. */
    readonly owner: string;
    /** Optional per-user attribution requirement, satisfied strictly by the host-asserted principal. */
    readonly attribution?: AccountAttribution | undefined;
}
/**
 * The hosts a plugin contacts (§4): the endpoints it reads from and acts on, and the OAuth authorisation server and
 * token endpoint a sign-in uses. A host may review the list; this contract does not enforce it.
 */
export interface Egress {
    /** Every host the plugin's code, or a binary it runs, calls to read or act. Lower-case DNS names; `*.` for subdomains. */
    readonly hosts: readonly string[];
    /** The authorisation server and token endpoint hosts a sign-in uses, including one discovered at sign-in. */
    readonly authorization: readonly string[];
}
/**
 * A plugin's declaration about its tool list (§4): the list never changes, or it changes only on the closed list of
 * events named. Absent from a manifest, a host may list again on any event.
 */
export type ToolList = 
/** The list is fixed for the plugin's whole life. */
{
    readonly stable: true;
}
/** The closed list of events that change the list. At least one; an event outside it does not. */
 | {
    readonly changesOn: readonly ToolListEvent[];
};
/** One callable: a contract method, a plugin tool, or a pass-through MCP tool (§6). */
export interface MethodItem {
    /** What the method does: `read`, `write`, `send`, `share`, `delete`, `export` or `admin`. */
    readonly class: MethodClass;
    /** The tool's description. Optional: a plugin fills it from the tool definition at build time. Not on `mcp:*`. */
    readonly description?: string | undefined;
    /** The tool's input, as JSON Schema 2020-12; a register method includes `account` and a commit's `{ planId }`. Not on `mcp:*`. */
    readonly input?: JsonSchema | undefined;
    /** `optional` when it takes an `account`, `none` when it does not. Defaults to `none`. */
    readonly accounts?: MethodAccounts | undefined;
    /** The provider operations it may assert, for grants and session rules. */
    readonly operations?: readonly string[] | undefined;
    /** True for a method that dry-runs a change and answers `{ planId, method }`. */
    readonly plans?: true | undefined;
    /** The planning method this method commits: it then takes only `{ planId }`. */
    readonly commits?: string | undefined;
    /** The optional input field carrying a stable caller operation id for a grantless direct write; requires a bounded non-empty string property in the input schema. */
    readonly operationIdField?: string | undefined;
    /** A narrowing of the `access` setting. */
    readonly effect?: MethodEffect | undefined;
    /** True for the one method Code Mode may send on every turn. None by default, at most one. */
    readonly pinned?: true | undefined;
    /** True for an evidence-gated escape-hatch method (such as SQL, raw HTTP or script_run) that captures `intent` as content. */
    readonly intent?: true | undefined;
}
/**
 * The product a source belongs to (#44 item 1): what a person turns on and off, such as Gmail rather than gws.
 * Sources with the same `id` are one service with one label. The independent identityService names a provider.
 */
export interface Service {
    /** At most 128 characters, such as `gws.gmail`. */
    readonly id: string;
    /** At most 64 characters, such as `Gmail`. Every source of one service uses the same label. */
    readonly label: string;
}
/** A bind-time read that lists the values a person may pick for a scope key. */
export interface Suggest {
    /** The declared read-only method that lists the values. */
    readonly method: string;
    /** The provider operations it asserts, and nothing else. */
    readonly operations?: readonly string[] | undefined;
}
/** How a scope key's restriction is normalised. */
export declare const SCOPE_KEY_KINDS: readonly ["set", "scalar", "opaque"];
export type ScopeKeyKind = (typeof SCOPE_KEY_KINDS)[number];
/** Published cardinality bounds for a set or array scope restriction. */
export interface ScopeCardinality {
    readonly min?: number | undefined;
    readonly max?: number | undefined;
}
/**
 * One scope key a person confirms. A bare key name in `Scope.keys` is the shorthand for an exact, non-independent,
 * non-dynamic set whose `describe` is the scope's own sentence; an object descriptor publishes its assertions.
 */
export interface ScopeKeyDescriptor {
    /** The key name, such as `channels`. */
    readonly key: string;
    /** `set`: a non-empty list of exact strings; `scalar`: one JSON scalar; `opaque`: any JSON value. */
    readonly kind: ScopeKeyKind;
    /** Only on a set: true declares an independent dimension where a request may narrow within the grant. Default false. */
    readonly independent?: boolean | undefined;
    /** True when set membership can change over time; dynamic dimensions require exact equality. Default false. */
    readonly dynamic?: boolean | undefined;
    /** Published cardinality of a set or array. */
    readonly cardinality?: ScopeCardinality | undefined;
    /** Published default value; omission of a request selection still inherits the grant. */
    readonly default?: unknown;
    /** Human meaning shown at consent for this key. */
    readonly describe: string;
}
/** A scope key: a bare name for an exact non-independent set, or a strict descriptor. */
export type ScopeKey = string | ScopeKeyDescriptor;
/** What a person confirms at consent. */
export interface Scope {
    /** The keys a person confirms: labels, channels, repositories. */
    readonly keys: readonly ScopeKey[];
    /** The sentence shown at consent. */
    readonly describe: string;
    /** The read that lists the values a person may pick for a key. */
    readonly suggest?: Suggest | undefined;
}
/** One price unit, from the plugin's own price table. */
export interface Price {
    /** What one unit is, such as `post` or `call`. */
    readonly per: string;
    /** The positive price of one unit, in US dollars. */
    readonly usd: number;
}
/** A source with no provider charge. It states no price units. */
export interface FreeCost {
    readonly class: "free";
    readonly units?: undefined;
}
/** A source with a known provider charge. It states exact nonempty priced units. */
export interface BilledCost {
    readonly class: "billed";
    readonly units: readonly Price[];
}
/**
 * A metered source. Priced units are authoritative when present; omitted `units` mean the unit price is unknown,
 * never free and never zero.
 */
export interface MeteredCost {
    readonly class: "metered";
    readonly units?: readonly Price[] | undefined;
}
/** What one read costs, as the manifest declares it. */
export type Cost = FreeCost | BilledCost | MeteredCost;
/** A provider's own floor and a suggested cadence, in minutes. */
export interface Cadence {
    readonly providerMinMinutes?: number | undefined;
    readonly suggestMinutes?: number | undefined;
}
/** The event fields a detail read may take its input from: identifiers and metadata, never `title` or `text`. */
export declare const DETAIL_FIELDS: readonly ["external_id", "kind", "occurred_at", "url", "thread", "actors", "labels", "hash"];
export type DetailField = (typeof DETAIL_FIELDS)[number];
/**
 * The event fields an action's input mapping may read: the detail fields plus the event's own source identity and
 * reply/audience metadata. Prose fields (`title` and `text`) stay outside every mapping.
 */
export declare const ACTION_EVENT_FIELDS: readonly ["external_id", "kind", "occurred_at", "url", "thread", "actors", "labels", "hash", "source", "account", "reply_to", "audience", "domains"];
export type ActionEventField = (typeof ACTION_EVENT_FIELDS)[number] | `ids.${string}`;
/** One follow-up read of an event's detail. */
export interface Detail {
    /** The detail's id, such as `gws.gmail.message`. */
    readonly id: string;
    /** The declared method that reads it. */
    readonly method: string;
    /** The event fields its input comes from. */
    readonly from: readonly DetailField[];
}
/** A scope-bound param: the value must stay within the named granted scope key. */
export interface ScopeParamBinding {
    readonly kind: "scope";
    /** A scope key the source declares. */
    readonly key: string;
}
/** A trusted param: resolved by host context from `relative: true` or `me: true`. */
export interface TrustedParamBinding {
    readonly kind: "trusted";
}
/** An authority-bound param: requires a host-verified capability. */
export interface AuthorityParamBinding {
    readonly kind: "authority";
    /** The capability the host must verify before accepting the param. */
    readonly capability: string;
}
/** How a read-time param is authorised. A param with `relative: true` or `me: true` and no explicit binding implies `trusted`. */
export type ParamBinding = ScopeParamBinding | TrustedParamBinding | AuthorityParamBinding;
/**
 * One param a snapshot source accepts at read time (§7): its JSON Schema 2020-12, with the annotations this package
 * reads beside it. Every key outside `binding`, `relative`, `me`, `required` and `describe` is part of the schema.
 * A param must publish a binding, or a truthful `trusted` default from `relative: true`/`me: true`.
 */
export interface ParamSpec {
    /** How the param is authorised; `scope` names a declared scope key. */
    readonly binding?: ParamBinding | undefined;
    /** The param takes a relative time or a window, which the library resolves before the plugin sees it. */
    readonly relative?: boolean | undefined;
    /** The param may be `$me`, the signed-in account. */
    readonly me?: boolean | undefined;
    /** True when every read must supply it. A JSON Schema `required` list is passed through to the schema. */
    readonly required?: boolean | readonly string[] | undefined;
    /** The sentence a person reads for this param. */
    readonly describe?: string | undefined;
    readonly [keyword: string]: unknown;
}
/**
 * Per-account, per-UTC-day usage/spending limit declared beside a source's `cost`.
 * Two forms:
 * - A configurable default (`limit` + `unit`) the person can adjust in plugin settings.
 * - Required user configuration (`required: true`, `unit`, optional `fields`) where background reads are refused
 *   immediately until the person configures the required settings (e.g., `databricks.saved`).
 */
export type SourceDailyLimit = {
    /** Positive integer default daily cap per account and UTC day. */
    readonly limit: number;
    /** Unit name (such as `post`, `call`, `credit`, `gib`). */
    readonly unit: string;
} | {
    /** True when there is no safe default and the person must set the limit first. */
    readonly required: true;
    /** Unit name (such as `read`, `call`, `gib`). */
    readonly unit: string;
    /** Optional plugin option field names that must be set before background reads run. */
    readonly fields?: readonly string[] | undefined;
};
/** A source item's fields, whichever kind it is (§7). */
export interface SourceCommon {
    /** `<name>.<capability>`, such as `gws.gmail`. */
    readonly id: string;
    /** The semantic category of what this source reads (§7, #197), such as `email`, `chat` or `document`. */
    readonly category: SourceCategory;
    /** The declared method that reads this source. */
    readonly method: string;
    /** The fixed input that selects this source, such as `{ source: "gmail" }`. */
    readonly input?: Readonly<Record<string, unknown>> | undefined;
    /** The product toggle, independent of provider identity. */
    readonly service?: Service | undefined;
    /** Registered provider namespace. The host verifies the issuer independently. */
    readonly identityService?: string | undefined;
    readonly operations: readonly string[];
    /** What a person confirms at consent. */
    readonly scope?: Scope | undefined;
    /** The provider's floor, and a suggested cadence. */
    readonly cadence?: Cadence | undefined;
    /** How the source can nudge a consumer. */
    readonly signals?: readonly SourceSignal[] | undefined;
    /** True when any result may be personal. Shown at consent. */
    readonly private: boolean;
    /** What one read costs. */
    readonly cost: Cost;
    /** Optional daily cap per account and UTC day, beside `cost`. Required for background reads of metered/billed sources. */
    readonly dailyLimit?: SourceDailyLimit | undefined;
    /** The most bytes one answer may take: default 64 KB, at most 1 MB. */
    readonly maxBytes?: number | undefined;
    /** The follow-up reads of one event's detail. */
    readonly details?: readonly Detail[] | undefined;
    /** The fact types this source's events carry. */
    readonly facts?: readonly string[] | undefined;
    /** The hint files the package ships for this source, relative paths ending in `.md`. */
    readonly hints?: readonly string[] | undefined;
    /** The hosts an event's `url` and `thumbnail` may point at. */
    readonly urlHosts?: readonly string[] | undefined;
}
/** An events source: append-only items read with a cursor. */
export interface SourceEvents extends SourceCommon {
    readonly kind: "events";
    /** The thing it reads: a core kind such as `message`, or `x-<namespace>/<name>`. */
    readonly reads: string;
    /** True when the source can answer an event's `thumbnail` (#42). Requires `urlHosts`. */
    readonly thumbnails?: true | undefined;
    /**
     * The schemes besides `https` that an event's `url` may use, such as `tg`. `urlHosts` covers only `https` links, so
     * a declared scheme is not bound to a host. A thumbnail and a fact's `url` stay `https`.
     */
    readonly urlSchemes?: readonly string[] | undefined;
    /** Not allowed on an events source. */
    readonly output?: undefined;
    /** Not allowed on an events source: `events_list` takes `since`, `cursor` and `limit`. */
    readonly params?: undefined;
}
/** A snapshot source: the latest state, read on demand. */
export interface SourceSnapshot extends SourceCommon {
    readonly kind: "snapshot";
    /** A registry output name such as `agenda`, or `x-<namespace>/<name>`. */
    readonly output: string;
    /**
     * The schema of the output the source answers, stated inline. Optional on an `x-` output, which the registry does not
     * hold: when it is stated, `read` checks the answer against it, and when it is absent the read is unchecked, as
     * before. Refused on a registry output, which keeps the registry's schema (D1494).
     */
    readonly outputSchema?: JsonSchema | undefined;
    /** The params a consumer supplies at read time, each a JSON Schema 2020-12 with optional annotations. */
    readonly params?: Readonly<Record<string, ParamSpec>> | undefined;
    /** Not allowed on a snapshot. */
    readonly reads?: undefined;
    /** Not allowed on a snapshot. */
    readonly thumbnails?: undefined;
    /** Not allowed on a snapshot. */
    readonly urlSchemes?: undefined;
}
/** One source a plugin declares. */
export type SourceItem = SourceEvents | SourceSnapshot;
/**
 * How an event fills an action's input. `kind` names one event kind, such as `message` or `x-<plugin>/<kind>`; the
 * additive `kinds` names one or more specific kinds instead (both may appear together when `kind` is the generic
 * `event` wrapper). `promptField` names the action input property that carries the person's own words; it is not
 * filled from the event.
 */
export interface ActionEventBinding {
    /** An event kind, such as `message` or `x-<plugin>/<kind>`, or a list of specific kinds. */
    readonly kind?: string | readonly string[] | undefined;
    /** One or more specific event kinds the action applies to. */
    readonly kinds?: readonly string[] | undefined;
    /** The action input's field names, each mapped to the event field it comes from. */
    readonly input: Readonly<Record<string, ActionEventField>>;
    /** The action input property the person fills with their own words. */
    readonly promptField?: string | undefined;
}
/**
 * What an action acts on (#159): the source prefixes it writes to, and optionally how an event fills its input. A
 * prefix names one declared source or a dotted prefix of one, such as `gws.gmail`, so an action does not have to share
 * a name with the source it changes.
 */
export interface ActionAppliesTo {
    /** One or more source prefixes, each a declared source id or a dotted prefix of one. */
    readonly sources: readonly string[];
    /** How an event of one kind fills the action's input; absent when the caller supplies it whole. */
    readonly events?: readonly ActionEventBinding[] | undefined;
}
/** One write an app can offer a person (§8). */
export interface ActionItem {
    /** `<name>.<action>`, such as `gws.gmail.send`. */
    readonly id: string;
    /** The name a person reads, such as `Send reply`. */
    readonly title: string;
    /** What the action does, in one sentence. */
    readonly description: string;
    /** True when the action can be undone. Requires an undo action. */
    readonly reversible: boolean;
    readonly undo?: string | undefined;
    /** The sources it writes to, and how an event fills its input. */
    readonly appliesTo?: ActionAppliesTo | undefined;
    /** `local`, or an effect that reaches someone, spends, or cannot be undone. */
    readonly effects: readonly ActionEffect[];
    /** The declared method that previews the action. It writes nothing, and it is not the commit. */
    readonly preview: string;
    /** The declared method that commits the action. */
    readonly commit: string;
    /** JSON Schema 2020-12 for the caller's input. */
    readonly input: JsonSchema;
    /** JSON Schema 2020-12 for the answer's `output`. */
    readonly output: JsonSchema;
}
/** One error code a plugin declares beyond the contract's table (§12). */
export interface ErrorItem {
    /** Where the code is shown: `status`. */
    readonly surface: ErrorSurface;
    /** What the code means, in one line of at most 200 characters. */
    readonly meaning: string;
}
/** The bus events a plugin emits (§10). Each is declared with an empty object. */
export interface ManifestEvents {
    readonly changed?: Readonly<Record<string, never>> | undefined;
    readonly status?: Readonly<Record<string, never>> | undefined;
    readonly account?: Readonly<Record<string, never>> | undefined;
}
/** The one top-level `capabilities` key of a plugin's `package.json` (§4). */
export interface Manifest {
    readonly version: typeof MANIFEST_VERSION;
    readonly plugin: PluginInfo;
    /** How accounts work. Absent: the plugin signs in to nothing. */
    readonly accounts?: AccountsInfo | undefined;
    /** Service audiences this plugin requests short-lived resource tokens for via `resourceToken(audience)`. */
    readonly audiences?: readonly string[] | undefined;
    /** Host-neutral service-embedding declaration for a service plugin (`./service`, #217). */
    readonly service?: ServiceInfo | undefined;
    /** The hosts the plugin calls, and the authorisation server a sign-in uses. Absent: it declares none. */
    readonly egress?: Egress | undefined;
    /** JSON Schema 2020-12 of the plugin's options. It must include `access`. */
    readonly options: JsonSchema;
    /** Every callable, including pass-through MCP tools (`mcp:<tool>` or `mcp:*`). */
    readonly methods: Readonly<Record<string, MethodItem>>;
    /** Whether the tool list is stable, or the closed list of events that change it. Absent: a host may list again on any event. */
    readonly toolList?: ToolList | undefined;
    /** Tools a plugin's helper adds on another machine, such as the guest's `done` tool. Names for T0, not host methods. */
    readonly guestTools?: readonly string[] | undefined;
    readonly sources: readonly SourceItem[];
    readonly actions: readonly ActionItem[];
    /** The plugin's own telemetry catalogue for `plugin.<plugin>.<event>@<version>` events. Absent: uses only `plugin.*` and `account.*`. */
    readonly telemetry?: TelemetryInfo | undefined;
    /** The bus events the plugin emits. */
    readonly events: ManifestEvents;
    /** The plugin's own error codes, beyond the contract's table. Absent: it uses only the contract's. */
    readonly errors?: Readonly<Record<string, ErrorItem>> | undefined;
    /** App-only hints. Never required, never read by another app. */
    readonly [extension: `x-${string}`]: unknown;
}
/** A manifest read from an installed package on disk, with its hash. */
export interface InstalledManifest {
    /** The package's name, from the same package.json. */
    readonly package: string;
    /** The package's version, from the same package.json. */
    readonly version: string;
    /** The package's directory on disk. */
    readonly directory: string;
    /** The validated `capabilities` value. */
    readonly manifest: Manifest;
    /** `sha256:` and the hex digest of the canonical JSON of `capabilities`. */
    readonly hash: string;
}
/** A probe owner: whose an account is, as the provider says. */
export interface Owner {
    /** A scheme-qualified id, such as `mailto:ana@example.com` or `slack:U0123`. */
    readonly id: string;
    /** The name a person sees. */
    readonly label: string;
    /** `false` when the provider does not confirm the owner. It covers `orgs` too. */
    readonly verified?: false | undefined;
    /** The organizations the provider says the account belongs to (#44 item 2), at most five. */
    readonly orgs?: readonly OwnerOrg[] | undefined;
}
/** One organization an account belongs to. */
export interface OwnerOrg {
    /** A scheme-qualified id, such as `domain:example.com` or `slack-team:T0123`. */
    readonly id: string;
    /** The name a person sees. */
    readonly label: string;
}
