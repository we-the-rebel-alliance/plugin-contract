// @we-the-rebel-alliance/plugin-contract 0.8.5. Built by scripts/build.mjs; do not edit.

// src/presentation/view.ts
var messages = {
  review: ["Connect", "Review the requested access before continuing."],
  waiting: ["Waiting for approval", "Finish the steps in the window you opened."],
  received: ["Approval received", "Return to the app to check the connection."],
  verifying: ["Checking the connection", "Checking the selected account and the access it granted."],
  connected: ["Connected", "The selected account is ready."],
  unavailable: ["Connection unavailable", "Check your workspace settings or ask an administrator for help."],
  cancelled: ["Connection cancelled", "Return to the app to start again."],
  expired: ["This request expired", "Return to the app to start a new request."],
  failed: ["Connection failed", "Return to the app to review the account and try again."],
  ready: ["Ready", "This plugin needs no separate sign-in."]
};
var targetKeys = ["host", "subject", "workspace", "provider", "alias", "attempt"];
function validTarget(target) {
  if (typeof target !== "object" || target === null || Array.isArray(target)) return false;
  const value = target;
  return targetKeys.every((k) => Object.hasOwn(target, k) && typeof value[k] === "string" && value[k].trim() !== "");
}
function exactTarget(target) {
  return validTarget(target) && Object.keys(target).length === targetKeys.length;
}
function sameTarget(left, right) {
  return targetKeys.every((k) => left[k] === right[k]);
}
function hasEvidence(input) {
  const { target, observation } = input;
  if (!validTarget(target) || observation?.state !== "ready" || !validTarget(observation.target) || target.provider !== input.presentation.provider.id) return false;
  if (!Array.isArray(observation.grantedScopes) || !observation.grantedScopes.every((scope) => typeof scope === "string" && scope.trim())) return false;
  return sameTarget(target, observation.target);
}
var display = (value, max) => typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
function selectionFor(input) {
  if (input.selection === void 0) return void 0;
  const { selection, target } = input;
  if (typeof selection !== "object" || selection === null || Array.isArray(selection) || Object.keys(selection).some((key) => !["target", "site", "account"].includes(key)) || !Object.hasOwn(selection, "target") || !Object.hasOwn(selection, "site") || !Object.hasOwn(selection, "account") || !display(selection.site, 200) || !display(selection.account, 200) || !exactTarget(selection.target)) {
    throw new Error("Invalid connection selection");
  }
  if (!validTarget(target) || !sameTarget(target, selection.target)) {
    throw new Error("Connection selection does not match the original target");
  }
  return { site: selection.site, account: selection.account };
}
function connectionView(input) {
  const { connection, provider } = input.presentation;
  let stage = input.stage;
  if (!Object.hasOwn(messages, stage)) throw new Error("Unknown connection stage");
  if (connection === void 0 && stage !== "ready" && stage !== "unavailable") throw new Error("Plugin has no account flow");
  if (connection && stage === "ready") throw new Error("An account requires verification");
  const selection = selectionFor(input);
  if (stage === "connected" && !hasEvidence(input)) stage = input.observation ? "failed" : "verifying";
  const [title, body] = messages[stage];
  const matched = stage === input.stage && stage !== "failed";
  const scopes = stage === "connected" ? input.observation.grantedScopes : stage === "review" ? input.scopes ?? [] : [];
  const labels = connection?.scopeDescriptions ?? {};
  return {
    stage,
    provider: provider.label,
    title: matched && input.title ? input.title : stage === "review" ? title + " " + provider.label : title,
    body: matched && input.body ? input.body : stage === "review" ? connection.instructions : body,
    ...input.account && matched && connection ? { accountLabel: connection.accountLabel, account: input.account } : {},
    ...selection && connection && (stage === "review" || stage === "expired" || stage === "failed") ? { selection } : {},
    access: [...new Set(scopes)].map((scope) => ({
      scope,
      description: Object.hasOwn(labels, scope) ? labels[scope] : scope
    }))
  };
}

// src/presentation/render.ts
var entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
var escape = (value) => value.replace(/[&<>"']/g, (c) => entities[c]);
function png(value) {
  if (!value || value.length > 131072 || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return void 0;
  try {
    const bytes = atob(value.slice(22));
    if (bytes.length < 45 || !bytes.startsWith("\x89PNG\r\n\n\0\0\0\rIHDR") || bytes.slice(-8, -4) !== "IEND") return void 0;
    const size = new DataView(Uint8Array.from(bytes.slice(16, 24), (c) => c.charCodeAt(0)).buffer);
    const w = size.getUint32(0);
    const h = size.getUint32(4);
    if (w && h && w <= 1024 && h <= 1024) return value;
  } catch {
  }
  return void 0;
}
var dark = "--paper:#191a22;--ink:#f6f7fc;--quiet:#bdc0d0;--line:#393a47;--well:#23242e;--ground:#101116";
var css = `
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
`;
function colours(value) {
  const accent = value && /^#[\da-fA-F]{6}$/.test(value) ? value : "#35445f";
  const luminance = [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const n = parseInt(accent.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return sum + weight * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
  }, 0);
  return `--accent:${accent};--on:${luminance > 0.179 ? "#000" : "#fff"}`;
}
function image(icon) {
  return `<img alt="" src="${icon}">`;
}
function card(input, view, action) {
  const icon = png(input.providerIcon);
  const brand = input.brand;
  const mark = png(brand?.icon);
  const plate = (input.providerBackground ?? input.presentation.artwork.find((a) => a.size)?.background) === "dark" ? "dark" : "light";
  const theme = input.theme === "light" || input.theme === "dark" ? input.theme : "auto";
  const selection = view.selection ? `<div class="selection" data-selection="intended"><div class="account"><span>Intended site</span><b>${escape(view.selection.site)}</b></div><div class="account"><span>Intended account</span><b>${escape(view.selection.account)}</b></div></div>` : "";
  const account = view.account ? `<div class="account"><span>${escape(view.accountLabel)}</span><b>${escape(view.account)}</b></div>` : "";
  const list = view.access.map(({ description, scope }) => `<li>${escape(description)}${scope === description ? "" : `<code>${escape(scope)}</code>`}</li>`).join("");
  const access = list ? `<details open><summary>${view.stage === "connected" ? "Granted" : "Requested"} access (${view.access.length})</summary><ul>${list}</ul></details>` : "";
  return `<section class="pc" data-theme="${theme}" data-stage="${view.stage}" style="${colours(brand?.accent)}">
  <div class="panel" part="panel">
  <header><span class="mark" data-plate="${plate}" aria-hidden="true">${icon ? image(icon) : escape(Array.from(view.provider)[0] ?? "?")}</span>
  ${brand ? `<span class="brand">${mark ? image(mark) : ""}${escape(brand.name)}</span>` : ""}</header>
  <div class="point">${escape(view.provider)}</div>
  <div role="status"><h1>${escape(view.title)}</h1><p>${escape(view.body)}</p></div>
  ${selection}${account || access ? `<div class="info">${account}${access}</div>` : ""}
  ${action && view.stage === input.stage && view.stage !== "failed" ? `<button type="button" class="act" part="action">${escape(action)}</button>` : ""}
  </div></section>`;
}
function connectionPage(input) {
  const view = connectionView(input);
  const title = [...new Set([view.title, view.title.endsWith(view.provider) ? void 0 : view.provider, input.brand?.name].filter(Boolean))].join(" \xB7 ");
  const favicon = png(input.brand?.icon) ?? png(input.providerIcon);
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">
<title>${escape(title)}</title>${favicon ? `<link rel="icon" type="image/png" href="${favicon}">` : ""}
<style>${css}
body{margin:0}.pc{min-height:100vh;min-height:100dvh;padding:20px;display:grid;align-items:center;background:var(--ground)}
.pc .panel{width:100%}</style></head>
<body><main>${card(input, view)}</main></body></html>`;
}
function connectionCard(input, action) {
  return `<style>${css}</style>${card(input, connectionView(input), action)}`;
}

// src/presentation/element.ts
function defineConnectionElement() {
  if (customElements.get("plugin-connection")) return;
  customElements.define("plugin-connection", class extends HTMLElement {
    #root = this.attachShadow({ mode: "open" });
    /** Pass reviewed data as a property. Never read credentials or JSON from the element's attributes. */
    set connection(value) {
      this.#root.replaceChildren();
      if (!value) return;
      this.#root.innerHTML = connectionCard(value.input, value.action);
      this.#root.querySelector("button")?.addEventListener("click", () => {
        this.dispatchEvent(new CustomEvent("connection-action", { bubbles: true, composed: true }));
      });
    }
  });
}

export {
  connectionView,
  connectionPage,
  connectionCard,
  defineConnectionElement
};
