// @we-the-rebel-alliance/plugin-contract 0.4.0. Built by scripts/build.mjs; do not edit.
import {
  createEvent,
  createEventLog
} from "./chunk-WGFDYKNG.js";
import {
  secretKinds
} from "./chunk-Z7XT3CXX.js";
import {
  fromJSONSchema
} from "./chunk-3PZMFHR5.js";

// src/accounts/brand.ts
var TOQAN_BRAND = Object.freeze({
  name: "toqan",
  markLight: `<svg width="677" height="167" viewBox="0 0 677 167" fill="none" xmlns="http://www.w3.org/2000/svg">
<g>
<g>
<g>
<path d="M0 71.2373L24.4406 24.3855C46.8143 8.03559 69.9957 3.10318 100.57 0L143.686 50.3413L127.389 103.084C105.446 121.638 88.0581 126.883 57.4088 136.608C29.6789 113.217 16.416 99.1845 0 71.2373Z" fill="#FF4D4D"/>
<path d="M116.516 73.128C101.029 91.0842 84.5566 101.809 62.7337 104.537C46.5882 95.3604 30.8943 62.8018 30.8943 62.8018C42.1187 39.5911 58.3983 33.0644 85.1073 24.5084C85.1073 24.5084 121.249 64.9531 116.516 73.128Z" fill="#C20000"/>
</g>
<g>
<path d="M226.257 130.923C211.457 130.923 200.857 122.523 200.857 104.123V34.1231H181.657V26.9231C199.057 25.5231 205.257 21.9231 207.057 0.723145H215.257V25.1231L242.657 23.9231L243.257 34.1231H215.257V104.723C215.257 116.523 221.657 120.923 229.657 120.923C233.857 120.923 237.857 120.323 241.457 117.723L242.257 125.123C239.257 127.923 233.657 130.923 226.257 130.923Z" fill="#211D1D"/>
<path d="M297.423 130.923C268.423 130.923 247.423 108.123 247.423 76.9231C247.423 45.9231 268.423 23.1231 297.423 23.1231C326.623 23.1231 347.623 45.9231 347.623 76.9231C347.623 108.123 326.623 130.923 297.423 130.923ZM297.423 121.923C317.423 121.923 332.223 103.123 332.223 76.9231C332.223 50.5231 317.423 31.9231 297.423 31.9231C277.623 31.9231 262.823 50.7231 262.823 76.9231C262.823 103.323 277.623 121.923 297.423 121.923Z" fill="#211D1D"/>
<path d="M441.909 166.323V107.723C435.709 122.523 421.509 130.923 406.909 130.923C379.509 130.923 360.509 108.523 360.509 76.9231C360.509 45.7232 381.709 23.1231 409.909 23.1231C423.109 23.1231 436.109 28.7231 443.109 37.7231L449.109 24.1231H456.309V155.323L463.309 164.723V166.323H441.909ZM409.509 120.123C426.109 120.123 439.709 107.523 441.909 87.9231V57.1231C439.109 41.9231 426.509 31.9231 410.909 31.9231C390.109 31.9231 376.109 51.1231 376.109 76.7232C376.109 101.723 389.109 120.123 409.509 120.123Z" fill="#211D1D"/>
<path d="M507.743 130.923C488.343 130.923 475.343 119.923 475.343 103.123C475.343 85.7231 488.143 75.7232 510.743 71.1232L543.143 64.9231V57.5231C543.143 40.5231 532.943 31.7231 518.743 31.7231C503.943 31.7231 492.543 41.1231 492.143 58.3231L477.743 54.3231C479.943 36.7231 495.343 23.1231 518.943 23.1231C542.343 23.1231 557.343 36.1231 557.343 58.9231V118.123L564.343 127.323V128.923H543.143V107.723C536.343 122.323 524.143 130.923 507.743 130.923ZM543.143 92.7232V73.1231L515.143 78.7231C499.143 82.3231 490.543 89.7232 490.543 102.123C490.543 113.323 498.543 120.523 511.343 120.523C528.543 120.523 539.543 107.923 543.143 92.7232Z" fill="#211D1D"/>
<path d="M578.715 128.923V127.323L585.715 118.323V39.1231L578.715 29.3231V27.7231L599.915 24.1231V46.3231C606.115 32.1231 618.715 23.1231 634.115 23.1231C654.515 23.1231 669.115 35.7231 669.115 58.3231V118.323L676.115 127.323V128.923H647.715V127.323L654.715 118.323V60.1231C654.715 42.7231 645.115 34.3231 631.115 34.3231C616.315 34.3231 603.515 45.9231 599.915 64.1231V118.323L606.915 127.323V128.923H578.715Z" fill="#211D1D"/>
</g>
</g>
</g>
</svg>`,
  markDark: `<svg width="677" height="167" viewBox="0 0 677 167" fill="none" xmlns="http://www.w3.org/2000/svg">
<g>
<g>
<g>
<path d="M0 71.2373L24.4406 24.3855C46.8143 8.03559 69.9957 3.10318 100.57 0L143.686 50.3413L127.389 103.084C105.446 121.638 88.0581 126.883 57.4088 136.608C29.6789 113.217 16.416 99.1845 0 71.2373Z" fill="#FF4D4D"/>
<path d="M116.516 73.128C101.029 91.0842 84.5566 101.809 62.7337 104.537C46.5882 95.3604 30.8943 62.8018 30.8943 62.8018C42.1187 39.5911 58.3983 33.0644 85.1073 24.5084C85.1073 24.5084 121.249 64.9531 116.516 73.128Z" fill="#C20000"/>
</g>
<g>
<path d="M226.257 130.923C211.457 130.923 200.857 122.523 200.857 104.123V34.1231H181.657V26.9231C199.057 25.5231 205.257 21.9231 207.057 0.723145H215.257V25.1231L242.657 23.9231L243.257 34.1231H215.257V104.723C215.257 116.523 221.657 120.923 229.657 120.923C233.857 120.923 237.857 120.323 241.457 117.723L242.257 125.123C239.257 127.923 233.657 130.923 226.257 130.923Z" fill="#F4F1EC"/>
<path d="M297.423 130.923C268.423 130.923 247.423 108.123 247.423 76.9231C247.423 45.9231 268.423 23.1231 297.423 23.1231C326.623 23.1231 347.623 45.9231 347.623 76.9231C347.623 108.123 326.623 130.923 297.423 130.923ZM297.423 121.923C317.423 121.923 332.223 103.123 332.223 76.9231C332.223 50.5231 317.423 31.9231 297.423 31.9231C277.623 31.9231 262.823 50.7231 262.823 76.9231C262.823 103.323 277.623 121.923 297.423 121.923Z" fill="#F4F1EC"/>
<path d="M441.909 166.323V107.723C435.709 122.523 421.509 130.923 406.909 130.923C379.509 130.923 360.509 108.523 360.509 76.9231C360.509 45.7232 381.709 23.1231 409.909 23.1231C423.109 23.1231 436.109 28.7231 443.109 37.7231L449.109 24.1231H456.309V155.323L463.309 164.723V166.323H441.909ZM409.509 120.123C426.109 120.123 439.709 107.523 441.909 87.9231V57.1231C439.109 41.9231 426.509 31.9231 410.909 31.9231C390.109 31.9231 376.109 51.1231 376.109 76.7232C376.109 101.723 389.109 120.123 409.509 120.123Z" fill="#F4F1EC"/>
<path d="M507.743 130.923C488.343 130.923 475.343 119.923 475.343 103.123C475.343 85.7231 488.143 75.7232 510.743 71.1232L543.143 64.9231V57.5231C543.143 40.5231 532.943 31.7231 518.743 31.7231C503.943 31.7231 492.543 41.1231 492.143 58.3231L477.743 54.3231C479.943 36.7231 495.343 23.1231 518.943 23.1231C542.343 23.1231 557.343 36.1231 557.343 58.9231V118.123L564.343 127.323V128.923H543.143V107.723C536.343 122.323 524.143 130.923 507.743 130.923ZM543.143 92.7232V73.1231L515.143 78.7231C499.143 82.3231 490.543 89.7232 490.543 102.123C490.543 113.323 498.543 120.523 511.343 120.523C528.543 120.523 539.543 107.923 543.143 92.7232Z" fill="#F4F1EC"/>
<path d="M578.715 128.923V127.323L585.715 118.323V39.1231L578.715 29.3231V27.7231L599.915 24.1231V46.3231C606.115 32.1231 618.715 23.1231 634.115 23.1231C654.515 23.1231 669.115 35.7231 669.115 58.3231V118.323L676.115 127.323V128.923H647.715V127.323L654.715 118.323V60.1231C654.715 42.7231 645.115 34.3231 631.115 34.3231C616.315 34.3231 603.515 45.9231 599.915 64.1231V118.323L606.915 127.323V128.923H578.715Z" fill="#F4F1EC"/>
</g>
</g>
</g>
</svg>`
});

// src/accounts/sign-in-page.ts
var HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};
function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}
function markHtml(mark, brand, ground) {
  return `<span class="mark mark-${ground}" role="img" alt="${escapeHtml(brand.name)}" aria-label="${escapeHtml(brand.name)}">${mark}</span>`;
}
var STYLE = `:root{color-scheme:light dark;--ground:#f4f1ec;--ink:#211d1d;--quiet:#6f6862;--line:#d4d0cb}
@media (prefers-color-scheme:dark){:root{--ground:#121110;--ink:#f4f1ec;--quiet:#b7b0a8;--line:#3a3632}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--ground);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:100%;max-width:28rem;padding:36px 32px;border:1px solid var(--line)}
.brand{min-height:44px;margin-bottom:26px}
.mark{display:none}
.mark-light{display:block}
.mark svg,.mark img{display:block;width:190px;height:auto}
@media (prefers-color-scheme:dark){.mark-light{display:none}.mark-dark{display:block}}
h1{margin:0 0 10px;font-size:28px;font-weight:400;line-height:1.2;letter-spacing:-.01em}
p{margin:0;max-width:38ch;color:var(--quiet);white-space:pre-line}
@media (max-width:480px){body{padding:16px;place-items:start center}main{padding:28px 8px;border:0}h1{font-size:24px}}`;
function signInPage(input) {
  const brand = input.brand ?? TOQAN_BRAND;
  const title = escapeHtml(input.title);
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<div class="brand">
${markHtml(brand.markLight, brand, "light")}
${markHtml(brand.markDark, brand, "dark")}
</div>
<h1>${title}</h1>
<p>${escapeHtml(input.body)}</p>
</main>
</body>
</html>
`;
}

// src/accounts/alias.ts
var DEFAULT_ALIAS = "default";
var ALIAS_PATTERN = /^[a-z][a-z0-9]{0,31}$/;
function isAlias(value) {
  return typeof value === "string" && ALIAS_PATTERN.test(value);
}
function aliasProblem(value, where = "the account alias") {
  if (typeof value !== "string") return `${where} must be a string`;
  if (!ALIAS_PATTERN.test(value)) return `${where} must match ${ALIAS_PATTERN.source}: one lowercase letter, then up to 31 lowercase letters or digits`;
  return void 0;
}

// src/accounts/names.ts
function accountName(plugin, alias) {
  if (!isAlias(alias)) throw new Error(`accounts: "${alias}" is not an account alias`);
  return alias === DEFAULT_ALIAS ? plugin : `${plugin}-${alias}`;
}
function accountLabel(title, alias) {
  return alias === DEFAULT_ALIAS ? title : `${title} (${alias})`;
}

// src/accounts/profiles.ts
import { hostname, userInfo } from "node:os";
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function localIdentity(identity = {}) {
  const user = identity.user ?? safeUser();
  const host = identity.host ?? safeHost();
  return `os-user:${user}@${host}`;
}
function safeUser() {
  try {
    const user = userInfo().username;
    if (user) return user;
  } catch {
  }
  return process.env["USER"] ?? "unknown";
}
function safeHost() {
  try {
    const host = hostname();
    if (host) return host;
  } catch {
  }
  return "unknown";
}
function profileSchema(manifest) {
  const properties = manifest.options["properties"];
  if (!plain(properties)) return void 0;
  const accounts = properties["accounts"];
  if (!plain(accounts)) return void 0;
  const additional = accounts["additionalProperties"];
  return plain(additional) || typeof additional === "boolean" ? additional : void 0;
}
function profileProblems(schema, profile, alias) {
  if (schema === void 0) return [`options.accounts.${alias}: the manifest declares no profile schema`];
  let validator;
  try {
    validator = fromJSONSchema(schema);
  } catch {
    return [`options.accounts.${alias}: the manifest's profile schema is not a JSON Schema this package can check`];
  }
  const result = validator.safeParse(profile);
  if (result.success) return [];
  return result.error.issues.flatMap((issue) => {
    if (issue.code === "unrecognized_keys") {
      return issue.keys.map((key) => `options.accounts.${alias}.${[...issue.path, key].join(".")}: is not a profile field the plugin declares`);
    }
    return [`options.accounts.${alias}${issue.path.length === 0 ? "" : `.${issue.path.join(".")}`}: ${issue.message}`];
  });
}
function accountsOf(manifest, options = {}) {
  const declared = manifest.accounts;
  if (declared === void 0) return { ok: true, value: { plugin: manifest.plugin.name, mechanism: void 0, accounts: [] } };
  const problems = [];
  const raw = options["accounts"];
  if (raw !== void 0 && !plain(raw)) return { ok: false, problems: ["options.accounts: must be a map of alias to profile"] };
  const entries = raw === void 0 ? [] : Object.entries(raw);
  if (declared.via === "local" && entries.some(([alias]) => alias !== DEFAULT_ALIAS)) {
    problems.push("options.accounts: a local plugin has one account, named default");
  }
  const profiles = [];
  if (entries.length === 0) {
    profiles.push({ alias: DEFAULT_ALIAS, ...declared.via === "local" ? { identity: localIdentity() } : {} });
  } else {
    const schema = profileSchema(manifest);
    for (const [alias, value] of entries) {
      const bad = aliasProblem(alias, `options.accounts.${alias}`);
      if (bad !== void 0) {
        problems.push(bad);
        continue;
      }
      if (!plain(value)) {
        problems.push(`options.accounts.${alias}: must be an object`);
        continue;
      }
      problems.push(...profileProblems(schema, value, alias));
      profiles.push({ alias, profile: value, ...declared.via === "local" ? { identity: localIdentity() } : {} });
    }
  }
  return problems.length === 0 ? { ok: true, value: { plugin: manifest.plugin.name, mechanism: declared.via, accounts: profiles } } : { ok: false, problems };
}
function hasAccount(plan, alias) {
  return isAlias(alias) && plan.accounts.some((account) => account.alias === alias);
}

// src/accounts/register.ts
var message = (error) => error instanceof Error ? error.message : String(error);
async function registerAccounts(context, request) {
  const plan = accountsOf(request.manifest, request.options ?? {});
  if (!plan.ok) return { mechanism: request.manifest.accounts?.via, accounts: [], problems: plan.problems };
  const { mechanism, accounts } = plan.value;
  if (mechanism === void 0) return { mechanism, accounts: [], problems: [] };
  const registered = accounts.map((account) => ({ alias: account.alias, name: accountName(plan.value.plugin, account.alias) }));
  if (mechanism === "local") return { mechanism, accounts: registered, problems: [] };
  const problems = [];
  if (mechanism === "integration") {
    if (request.auth === void 0) {
      return { mechanism, accounts: registered, problems: ["accounts: the integration mechanism needs auth methods for each alias"] };
    }
    try {
      await context.integration.transform((raw) => {
        const editor = raw;
        for (const account of accounts) {
          const id = accountName(plan.value.plugin, account.alias);
          try {
            editor.update(id, (integration) => {
              integration.name = accountLabel(request.manifest.plugin.title, account.alias);
            });
            for (const method of request.auth?.(account, id) ?? []) {
              editor.method.update({ ...method, integrationID: id });
            }
          } catch (error) {
            problems.push(`accounts.${account.alias}: the integration ${id} could not be registered: ${message(error)}`);
          }
        }
      });
    } catch (error) {
      problems.push(`accounts: the integration transform failed: ${message(error)}`);
    }
    return { mechanism, accounts: registered, problems };
  }
  if (request.server === void 0) {
    return { mechanism, accounts: registered, problems: ["accounts: the mcp mechanism needs a server config for each alias"] };
  }
  try {
    await context.mcp.transform((raw) => {
      const editor = raw;
      for (const account of accounts) {
        const name = accountName(plan.value.plugin, account.alias);
        try {
          editor.set(name, request.server(account, name));
        } catch (error) {
          problems.push(`accounts.${account.alias}: the MCP server ${name} could not be registered: ${message(error)}`);
        }
      }
    });
  } catch (error) {
    problems.push(`accounts: the MCP transform failed: ${message(error)}`);
  }
  return { mechanism, accounts: registered, problems };
}

// src/accounts/resolve.ts
function listOf(aliases) {
  if (aliases.length === 0) return "none";
  if (aliases.length === 1) return aliases[0];
  return `${aliases.slice(0, -1).join(", ")} or ${aliases.at(-1)}`;
}
function resolveAccount(accounts, input = {}) {
  const aliases = accounts.map((account) => account.alias);
  const named = input.account;
  if (named !== void 0 && named !== null) {
    if (typeof named !== "string" || !aliases.includes(named)) {
      return {
        ok: false,
        code: "ACCOUNT_UNKNOWN",
        what: typeof named === "string" ? `this plugin has no account "${named}"` : "account must be an alias, such as work",
        next: aliases.length === 0 ? "Leave account out: this plugin signs in to no accounts." : `Pass account, one of: ${aliases.join(", ")}.`
      };
    }
    return { ok: true, alias: named };
  }
  if (accounts.length === 0) return { ok: true, alias: DEFAULT_ALIAS };
  if (accounts.length === 1) return { ok: true, alias: accounts[0].alias };
  return {
    ok: false,
    code: "ACCOUNT_REQUIRED",
    what: `this plugin has ${accounts.length} accounts and the call names none`,
    next: `Pass account, one of: ${aliases.join(", ")}.`
  };
}
function aliasesSentence(accounts) {
  return `Pass account, one of: ${listOf(accounts.map((account) => account.alias))}.`;
}

// src/accounts/status.ts
var ACCOUNT_STATES = ["ready", "needs_sign_in", "error"];
var SHORTFALL_FIXES = ["sign_in", "settings", "provider_admin", "none"];
var IDENTITY_MAX = 320;
var REASON_MAX = 160;
function redactReason(reason) {
  if (typeof reason !== "string" || reason.length === 0) return "No reason was given.";
  let text = reason.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().replace(/([?&][^=\s&]+)=[^&\s]*/g, "$1=\u2026").replace(/\b(Bearer|Basic)\s+\S+/gi, "$1 \u2026").replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, "\u2026").replace(/\b(?:sk|pk|rk|ghp|gho|ghs|xox[abp])[-_][A-Za-z0-9_-]{12,}\b/g, "\u2026").replace(/\b[A-Za-z0-9_-]{40,}\b/g, "\u2026");
  if (text.length === 0) text = "No reason was given.";
  if (text.length > REASON_MAX) {
    let end = REASON_MAX - 1;
    const code = text.charCodeAt(end - 1);
    if (end > 0 && code >= 55296 && code <= 56319) end--;
    text = `${text.slice(0, end)}\u2026`;
  }
  return text;
}
function statusShortfall(shortfall) {
  return {
    what: redactReason(shortfall.what),
    fix: shortfall.fix,
    ...shortfall.signIn === void 0 ? {} : { signIn: { ...shortfall.signIn } }
  };
}
function accountStatus(alias, signal) {
  if (signal === void 0) return { alias, state: "needs_sign_in", reason: "Not signed in yet." };
  return {
    alias,
    state: signal.state,
    ...signal.integrationID === void 0 ? {} : { integrationID: signal.integrationID },
    ...signal.server === void 0 ? {} : { server: signal.server },
    ...signal.credentials === void 0 || signal.credentials.length === 0 ? {} : {
      credentials: signal.credentials.map((credential) => ({
        credentialID: credential.credentialID,
        active: credential.active,
        ...credential.email === void 0 ? {} : { email: credential.email },
        ...credential.workspace === void 0 ? {} : { workspace: credential.workspace },
        ...credential.user === void 0 ? {} : { user: credential.user }
      }))
    },
    ...signal.owner === void 0 ? {} : { owner: signal.owner },
    ...signal.state === "ready" || signal.reason === void 0 ? {} : { reason: redactReason(signal.reason) },
    ...signal.shortfalls === void 0 || signal.shortfalls.length === 0 ? {} : { shortfalls: signal.shortfalls.map(statusShortfall) }
  };
}
function accountStatuses(accounts, signals = {}) {
  if (accounts.length === 0) return [];
  return accounts.map((account) => accountStatus(account.alias, signals[account.alias]));
}
var NO_ACCOUNTS = [];
var SIGN_IN_NEXT = "Sign in to the account that needs it, then read status again.";
function statusAnswer(input) {
  const problems = [...input.problems ?? []];
  const unguarded = input.unguardedAgents;
  if (!unguarded.ok) problems.push(unguarded.error);
  const needsSignIn = input.accounts.some((account) => account.state === "needs_sign_in");
  return {
    name: input.manifest.plugin.name,
    version: input.version,
    host: { version: input.hostVersion, range: input.manifest.plugin.host.opencode, tested: [...input.manifest.plugin.host.tested] },
    state: problems.length > 0 ? "error" : needsSignIn ? "needs_sign_in" : "ready",
    accounts: [...input.accounts],
    unguardedAgents: unguarded.ok ? [...unguarded.agents] : [],
    nextStep: problems.length > 0 ? redactReason(problems[0]) : needsSignIn ? SIGN_IN_NEXT : null
  };
}
var STATUS_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string", minLength: 1 },
    version: { type: "string", minLength: 1 },
    host: {
      type: "object",
      properties: {
        version: { type: "string", minLength: 1 },
        range: { type: "string", minLength: 1 },
        tested: { type: "array", minItems: 1, items: { type: "string" } }
      },
      required: ["version", "range", "tested"],
      additionalProperties: false
    },
    state: { type: "string", enum: [...ACCOUNT_STATES] },
    accounts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          alias: { type: "string", minLength: 1 },
          state: { type: "string", enum: [...ACCOUNT_STATES] },
          integrationID: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
          server: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
          credentials: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              properties: {
                credentialID: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
                active: { type: "boolean" },
                email: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
                workspace: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
                user: { type: "string", minLength: 1, maxLength: IDENTITY_MAX }
              },
              required: ["credentialID", "active"],
              additionalProperties: false
            }
          },
          owner: { type: "object", additionalProperties: true },
          reason: { type: "string", maxLength: REASON_MAX },
          shortfalls: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              properties: {
                what: { type: "string", minLength: 1, maxLength: REASON_MAX },
                fix: { type: "string", enum: [...SHORTFALL_FIXES] },
                signIn: { type: "object", additionalProperties: true }
              },
              required: ["what", "fix"],
              additionalProperties: false
            }
          }
        },
        required: ["alias", "state"],
        additionalProperties: false
      }
    },
    unguardedAgents: { type: "array", items: { type: "string" } },
    nextStep: {}
  },
  required: ["name", "version", "host", "state", "accounts", "unguardedAgents", "nextStep"],
  additionalProperties: false
};

// src/internal/data-path.ts
import { homedir } from "node:os";
import { join } from "node:path";
function defaultEventLogPath(name) {
  const data = process.env["XDG_DATA_HOME"] || join(homedir(), ".local", "share");
  return join(data, "opencode", "plugin-data", name, "events.jsonl");
}

// src/internal/pseudonym.ts
import { createHash } from "node:crypto";
function pseudonym(kind, value) {
  const text = value.trim() === "" ? "unknown" : value;
  return `${kind}_${createHash("sha256").update(`${kind}\0${text}`).digest("hex").slice(0, 32)}`;
}

// src/accounts/telemetry.ts
var SAFE_TEXT_MAX = 128;
function safeText(value, fallback) {
  const text = value.trim() === "" ? fallback : value;
  if (secretKinds(text).length > 0) return "redacted";
  const plain2 = text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  if (plain2 === "") return fallback;
  return plain2.length > SAFE_TEXT_MAX ? plain2.slice(0, SAFE_TEXT_MAX) : plain2;
}
function reasonOf(status) {
  if (status.state === "ready") return void 0;
  const reason = redactReason(status.reason);
  if (reason === "No reason was given.") return void 0;
  return secretKinds(reason).length > 0 ? "redacted" : reason;
}
function eventType(previous, state) {
  if (state === "ready") return previous === "ready" ? void 0 : "account.signed_in";
  if (state === "needs_sign_in") {
    if (previous === "needs_sign_in") return void 0;
    return previous === "ready" ? "account.signed_out" : "account.needs_sign_in";
  }
  return void 0;
}
function createAccountTelemetry(manifest, wiring) {
  const source = {
    component: manifest.plugin.name,
    version: safeText(wiring?.version ?? "", "unknown"),
    deployment: safeText(wiring?.deployment ?? "", "local")
  };
  let log;
  try {
    log = createEventLog({ path: wiring?.path ?? defaultEventLogPath(manifest.plugin.name) });
  } catch {
    log = void 0;
  }
  const seen = /* @__PURE__ */ new Map();
  return {
    record(statuses) {
      if (log === void 0) return;
      for (const status of statuses) {
        if (!isAlias(status.alias)) continue;
        const previous = seen.get(status.alias);
        if (previous === status.state) continue;
        seen.set(status.alias, status.state);
        const type = eventType(previous, status.state);
        if (type === void 0) continue;
        try {
          const reason = reasonOf(status);
          const owner = status.owner?.id;
          const event = createEvent({
            type,
            source,
            ...typeof owner === "string" && owner.trim() !== "" ? { subject: { person: pseudonym("person", owner) } } : {},
            fields: {
              account: status.alias,
              state: status.state,
              ...reason === void 0 ? {} : { reason }
            }
          });
          log.append(event);
        } catch {
        }
      }
    }
  };
}

export {
  DEFAULT_ALIAS,
  ALIAS_PATTERN,
  isAlias,
  aliasProblem,
  TOQAN_BRAND,
  signInPage,
  accountName,
  accountLabel,
  localIdentity,
  accountsOf,
  hasAccount,
  registerAccounts,
  resolveAccount,
  aliasesSentence,
  ACCOUNT_STATES,
  SHORTFALL_FIXES,
  IDENTITY_MAX,
  REASON_MAX,
  redactReason,
  accountStatus,
  accountStatuses,
  NO_ACCOUNTS,
  statusAnswer,
  STATUS_SCHEMA,
  defaultEventLogPath,
  pseudonym,
  createAccountTelemetry
};
