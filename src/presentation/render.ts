import { connectionView, type ConnectionInput, type ConnectionView } from "./view.ts"

const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }
const escape = (value: string): string => value.replace(/[&<>"']/g, c => entities[c]!)

/** Accept only a bounded PNG data URL. Do not fetch a package URL or insert SVG markup in the page. */
function png(value: string | undefined): string | undefined {
  if (!value || value.length > 131072 || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return undefined
  try {
    const bytes = atob(value.slice(22))
    if (bytes.length < 45 || !bytes.startsWith("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR") || bytes.slice(-8, -4) !== "IEND") return undefined
    const size = new DataView(Uint8Array.from(bytes.slice(16, 24), c => c.charCodeAt(0)).buffer)
    const w = size.getUint32(0)
    const h = size.getUint32(4)
    if (w && h && w <= 1024 && h <= 1024) return value
  } catch {
    // Invalid base64 or an unavailable decoder leaves the text mark visible.
  }
  return undefined
}

const dark = "--paper:#191a22;--ink:#f6f7fc;--quiet:#bdc0d0;--line:#393a47;--well:#23242e;--ground:#101116"
const css = `
.pc{--paper:#fff;--ink:#181c27;--quiet:#566071;--line:#dee1e8;--well:#f6f7fa;--ground:#f0f2f6;
  color:var(--ink);font:15px/1.5 system-ui,sans-serif;overflow-wrap:anywhere;box-sizing:border-box}
.pc[data-theme=dark]{${dark};color-scheme:dark}
@media(prefers-color-scheme:dark){.pc[data-theme=auto]{${dark};color-scheme:dark}}
.pc *{box-sizing:border-box}
.pc .panel{border:1px solid var(--line);border-radius:20px;padding:clamp(18px,5vw,32px);max-width:460px;margin:auto;background:var(--paper);box-shadow:0 10px 38px #191f350a}
.pc header,.pc .brand,.pc .mark,.pc .point{display:flex;align-items:center;gap:10px}
.pc header{justify-content:space-between;flex-wrap:wrap}
.pc .brand{font-weight:620;font-size:17px;letter-spacing:-.03em}
.pc .brand img{width:29px;height:29px;object-fit:contain;border-radius:8px}
.pc .mark{width:54px;height:54px;background:#fff;color:#252836;border:1px solid #e1e4eb;border-radius:15px;justify-content:center;font-size:21px;font-weight:650}
.pc .mark[data-plate=dark]{background:#181b22;color:#fff;border-color:#393c45}
.pc .mark img{width:32px;height:32px;object-fit:contain}
.pc .point{font-size:13px;font-weight:550;margin-top:24px;color:var(--quiet)}
.pc .point:before{content:"";width:8px;height:8px;background:var(--accent);border-radius:50%;flex:none}
.pc h1{font-size:clamp(24px,5vw,30px);line-height:1.13;font-weight:620;letter-spacing:-.04em;margin:10px 0}
.pc p{margin:0;color:var(--quiet);white-space:pre-line}
.pc .info{margin-top:22px;border-radius:12px;background:var(--well);padding:0 16px}
.pc .account,.pc details{font-size:14px;padding:13px 0}
.pc .account{display:flex;flex-wrap:wrap;justify-content:space-between;gap:5px 12px}
.pc .account+details,.pc .selection .account+.account{border-top:1px solid var(--line)}
.pc .selection{margin-top:22px;border:1px solid var(--line);border-radius:12px;padding:0 16px}
.pc .selection+.info{margin-top:12px}
.pc .account span{color:var(--quiet)}
.pc summary{font-weight:570;cursor:pointer}
.pc ul{padding-left:18px;margin:9px 0 0}.pc li+li{margin-top:8px}
.pc code{display:block;color:var(--quiet);font-size:12px}
.pc .act{width:100%;margin-top:18px;border:0;border-radius:10px;padding:13px;background:var(--accent);color:var(--on);font:inherit;font-weight:600;cursor:pointer}
.pc .act:focus-visible,.pc summary:focus-visible{outline:3px solid var(--ink);outline-offset:3px}
`

function colours(value: string | undefined): string {
  const accent = value && /^#[\da-fA-F]{6}$/.test(value) ? value : "#35445f"
  const luminance = [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const n = parseInt(accent.slice(1 + i * 2, 3 + i * 2), 16) / 255
    return sum + weight * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
  }, 0)
  return `--accent:${accent};--on:${luminance > 0.179 ? "#000" : "#fff"}`
}

function image(icon: string): string {
  return `<img alt="" src="${icon}">`
}

function card(input: ConnectionInput, view: ConnectionView, action?: string): string {
  const icon = png(input.providerIcon)
  const brand = input.brand
  const mark = png(brand?.icon)
  const plate = (input.providerBackground ?? input.presentation.artwork.find(a => a.size)?.background) === "dark" ? "dark" : "light"
  const theme = input.theme === "light" || input.theme === "dark" ? input.theme : "auto"
  const selection = view.selection
    ? `<div class="selection" data-selection="intended"><div class="account"><span>Intended site</span><b>${escape(view.selection.site)}</b></div><div class="account"><span>Intended account</span><b>${escape(view.selection.account)}</b></div></div>`
    : ""
  const account = view.account ? `<div class="account"><span>${escape(view.accountLabel!)}</span><b>${escape(view.account)}</b></div>` : ""
  const list = view.access.map(({ description, scope }) =>
    `<li>${escape(description)}${scope === description ? "" : `<code>${escape(scope)}</code>`}</li>`).join("")
  const access = list ? `<details open><summary>${view.stage === "connected" ? "Granted" : "Requested"} access (${view.access.length})</summary><ul>${list}</ul></details>` : ""
  return `<section class="pc" data-theme="${theme}" data-stage="${view.stage}" style="${colours(brand?.accent)}">
  <div class="panel" part="panel">
  <header><span class="mark" data-plate="${plate}" aria-hidden="true">${icon ? image(icon) : escape(Array.from(view.provider)[0] ?? "?")}</span>
  ${brand ? `<span class="brand">${mark ? image(mark) : ""}${escape(brand.name)}</span>` : ""}</header>
  <div class="point">${escape(view.provider)}</div>
  <div role="status"><h1>${escape(view.title)}</h1><p>${escape(view.body)}</p></div>
  ${selection}${account || access ? `<div class="info">${account}${access}</div>` : ""}
  ${action && view.stage === input.stage && view.stage !== "failed" ? `<button type="button" class="act" part="action">${escape(action)}</button>` : ""}
  </div></section>`
}

/** Self-contained, passive browser return page. Only the host decides where a person goes next. */
export function connectionPage(input: ConnectionInput): string {
  const view = connectionView(input)
  const title = [...new Set([view.title, view.title.endsWith(view.provider) ? undefined : view.provider, input.brand?.name].filter(Boolean))].join(" · ")
  const favicon = png(input.brand?.icon) ?? png(input.providerIcon)
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">
<title>${escape(title)}</title>${favicon ? `<link rel="icon" type="image/png" href="${favicon}">` : ""}
<style>${css}
body{margin:0}.pc{min-height:100vh;min-height:100dvh;padding:20px;display:grid;align-items:center;background:var(--ground)}
.pc .panel{width:100%}</style></head>
<body><main>${card(input, view)}</main></body></html>`
}

/** An embeddable fragment. The optional button has no default navigation, form or sign-in behaviour. */
export function connectionCard(input: ConnectionInput, action?: string): string {
  return `<style>${css}</style>${card(input, connectionView(input), action)}`
}
