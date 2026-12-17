/**
 * Link schemes on events (#202): the allow-list of extra schemes an events source may declare for an event's `url`.
 *
 * `https` is always allowed and is not declared. A source may declare at most `URL_SCHEMES_MAX` other lowercase scheme
 * names in `urlSchemes`, such as `tg`, and never one in `FORBIDDEN_URL_SCHEMES`. The check is the one rule the manifest
 * validator, `makeEvent` and `eventProblems` all use.
 */

/** An RFC 3986 scheme name, lowercase only, at most 32 characters: no colon and no slashes. */
export const URL_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]{0,31}$/

/** The most schemes one source may declare in `urlSchemes`. */
export const URL_SCHEMES_MAX = 8

/**
 * Schemes no source may declare: a client that opens one runs code, reads local data, or reaches a place a link in a
 * feed must never reach.
 */
export const FORBIDDEN_URL_SCHEMES: readonly string[] = Object.freeze([
  "about",
  "afp",
  "applescript",
  "blob",
  "chrome",
  "chrome-devtools",
  "chrome-extension",
  "chrome-search",
  "chrome-untrusted",
  "cifs",
  "content",
  "data",
  "dav",
  "davs",
  "devtools",
  "dict",
  "edge",
  "file",
  "filesystem",
  "ftp",
  "ftps",
  "gopher",
  "hcp",
  "http",
  "intent",
  "itms-services",
  "jar",
  "javascript",
  "jnlp",
  "ldap",
  "ldaps",
  "livescript",
  "mhtml",
  "microsoft-edge",
  "mk",
  "moz-extension",
  "ms-appinstaller",
  "ms-browser-extension",
  "ms-its",
  "ms-msdt",
  "ms-officecmd",
  "ms-search",
  "nfs",
  "rdp",
  "res",
  "resource",
  "rlogin",
  "safari-extension",
  "safari-web-extension",
  "search",
  "search-ms",
  "sftp",
  "shell",
  "shortcuts",
  "smb",
  "ssh",
  "telnet",
  "vbscript",
  "view-source",
  "vnc",
  "vscode",
  "ws",
  "wss",
])

/** Why one declared scheme is refused, or null when it is allowed. */
export function urlSchemeProblem(scheme: unknown): string | null {
  if (typeof scheme !== "string" || !URL_SCHEME_PATTERN.test(scheme)) {
    return "is not a lowercase scheme name such as tg, with no colon and no slashes"
  }
  if (scheme === "https") return "is https, which is always allowed and is not declared"
  if (FORBIDDEN_URL_SCHEMES.includes(scheme)) return "is forbidden and can never be declared"
  return null
}

/** The lowercase scheme of a link, read from the characters before its first `:`, or null when there is none. */
export function urlSchemeOf(url: string): string | null {
  const at = url.indexOf(":")
  if (at <= 0) return null
  const scheme = url.slice(0, at)
  return /^[A-Za-z][A-Za-z0-9+.-]*$/.test(scheme) ? scheme.toLowerCase() : null
}

/**
 * The single rule for an event's `url`, with two branches. True when `url` is a string of at most `maxLength`
 * characters and either an `https` link matching the old rule (`https://` and then no whitespace), with nothing else
 * checked; or a link that starts with a scheme declared in `urlSchemes` followed by `:`, has at least one character
 * after the colon, holds only printable ASCII (`\x21` to `\x7e`, so anything else is percent-encoded by the plugin),
 * and the scheme passes `urlSchemeProblem`. A `urlSchemes` that is not an array is treated as empty, and a non-string
 * entry is skipped.
 */
export function eventUrlAllowed(url: unknown, urlSchemes: readonly string[] = [], maxLength = 2048): boolean {
  if (typeof url !== "string" || url.length > maxLength) return false
  if (/^https:\/\/\S+$/.test(url)) return true
  if (!/^[\x21-\x7e]+$/.test(url)) return false
  if (!Array.isArray(urlSchemes)) return false
  for (const declared of urlSchemes) {
    if (typeof declared !== "string") continue
    if (!url.startsWith(`${declared}:`) || url.length <= declared.length + 1) continue
    if (urlSchemeProblem(declared) === null) return true
  }
  return false
}
