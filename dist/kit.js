// @we-the-rebel-alliance/plugin-contract 0.8.4. Built by scripts/build.mjs; do not edit.
import {
  isReleaseVersion,
  releaseTagOf
} from "./chunks/chunk-SCMDOZ45.js";
import {
  parsePresentation
} from "./chunks/chunk-BAER5QII.js";
import "./chunks/chunk-5MUHJSGO.js";
import {
  DOC_FILES,
  TurnLog,
  automationApi,
  connectMcpServer,
  createAutomation,
  createCodeMode,
  createHost,
  docsFindings,
  isTrustedSyntheticFixture,
  mcpAddress,
  readSyntheticFixtureOption,
  renderGeneratedDocs,
  runAutomation,
  syntheticProviderFixture,
  waitForActivation
} from "./chunks/chunk-2LC3AS3H.js";
import "./chunks/chunk-TG33T56H.js";
import "./chunks/chunk-5AR5FGK4.js";
import "./chunks/chunk-PKCVU5OW.js";
import "./chunks/chunk-YY7HMINI.js";
import "./chunks/chunk-VQQMBJLM.js";
import "./chunks/chunk-XKOAA2UF.js";
import "./chunks/chunk-5E4HDGAO.js";
import "./chunks/chunk-GDK5LUBN.js";
import "./chunks/chunk-GROS6JRZ.js";
import "./chunks/chunk-KLDYWWE6.js";
import {
  TELEMETRY_EVENT_SCHEMA,
  toOtlpExportRequest,
  toOtlpLogRecord,
  validateCollectorAddress
} from "./chunks/chunk-2HYOMBZT.js";
import {
  checkManifest,
  readInstalledManifest
} from "./chunks/chunk-V3T7KZXA.js";
import "./chunks/chunk-6IW6MCE7.js";
import "./chunks/chunk-D2G3UR3D.js";
import "./chunks/chunk-OEGEIO4J.js";
import "./chunks/chunk-L5LIVR7G.js";
import "./chunks/chunk-APLWWAYC.js";
import {
  eventHash
} from "./chunks/chunk-LIVEREO5.js";
import {
  TESTED_OPENCODE
} from "./chunks/chunk-IGIPZYRA.js";
import {
  secretFindings,
  secretKinds
} from "./chunks/chunk-C5BCA6AI.js";
import "./chunks/chunk-6KQAGICJ.js";
import {
  manifestHash
} from "./chunks/chunk-CNJQ3PVG.js";
import "./chunks/chunk-X56YRRWL.js";
import "./chunks/chunk-2UPJXCU7.js";
import "./chunks/chunk-YDSBVU62.js";

// src/kit/cli.ts
import { execFile } from "node:child_process";
import { resolve as resolve2 } from "node:path";

// src/kit/bundled.ts
import { existsSync, readFileSync as readFileSync2, statSync as statSync2 } from "node:fs";
import { join as join2 } from "node:path";

// src/kit/files.ts
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
var SKIP_DIRECTORIES = [".git", ".hg", ".svn", "node_modules", "dist", "coverage", "release", "vendor", ".opencode", ".cache"];
var BINARY = /* @__PURE__ */ new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".ico",
  ".webp",
  ".avif",
  ".pdf",
  ".zip",
  ".gz",
  ".tgz",
  ".tar",
  ".wasm",
  ".node",
  ".so",
  ".dylib",
  ".dll",
  ".exe",
  ".mp4",
  ".mov",
  ".mp3",
  ".wav",
  ".ogg",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".jar",
  ".class",
  ".pyc"
]);
var TEXT_NAMES = /* @__PURE__ */ new Set(["AGENTS.md", "LICENSE", "LICENCE", "CODEOWNERS", "Dockerfile", "Makefile", "Procfile", "VERSION"]);
var TEXT_EXTENSIONS = /* @__PURE__ */ new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".json",
  ".jsonc",
  ".md",
  ".mdx",
  ".txt",
  ".yml",
  ".yaml",
  ".toml",
  ".ini",
  ".cfg",
  ".conf",
  ".sh",
  ".bash",
  ".zsh",
  ".fish",
  ".ps1",
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".svg",
  ".xml",
  ".env",
  ".example",
  ".lock"
]);
function isTextFile(path) {
  const name = path.slice(path.lastIndexOf(sep) + 1);
  if (TEXT_NAMES.has(name)) return true;
  if (name.startsWith(".env")) return true;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return false;
  const extension = name.slice(dot).toLowerCase();
  return TEXT_EXTENSIONS.has(extension) && !BINARY.has(extension);
}
function walkFiles(root, options = {}) {
  const skip = new Set(options.skip ?? SKIP_DIRECTORIES);
  const maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
  const found = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(path);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        if (statSync(path).size > maxBytes) continue;
      } catch {
        continue;
      }
      found.push(path);
    }
  };
  visit(root);
  return found.sort();
}
function relativePath(root, path) {
  return relative(root, path).split(sep).join("/");
}
function readText(path, maxBytes = 8 * 1024 * 1024) {
  try {
    if (statSync(path).size > maxBytes) return void 0;
    return readFileSync(path, "utf8");
  } catch {
    return void 0;
  }
}
function writeTextIfChanged(path, text) {
  try {
    if (readFileSync(path, "utf8") === text) return false;
  } catch {
  }
  writeFileSync(path, text);
  return true;
}
function readJson(path) {
  const text = readText(path);
  if (text === void 0) return void 0;
  try {
    return JSON.parse(text);
  } catch {
    return void 0;
  }
}
function writeJsonIfChanged(path, value) {
  return writeTextIfChanged(path, `${JSON.stringify(value, null, 2)}
`);
}

// src/kit/bundled.ts
var KIT_BUNDLE_MARKER = "plugin-kit:dev-only";
var KIT_IMPORTS = ["@we-the-rebel-alliance/plugin-contract/kit", "plugin-contract/kit"];
function runtimeFiles(directory) {
  const found = /* @__PURE__ */ new Set();
  let pkg = {};
  try {
    pkg = JSON.parse(readFileSync2(join2(directory, "package.json"), "utf8"));
  } catch {
  }
  const consider = (value) => {
    if (typeof value === "string") {
      const path = join2(directory, value);
      if (existsSync(path) && statSync2(path).isFile()) found.add(path);
      return;
    }
    if (value === null || typeof value !== "object") return;
    const record = value;
    for (const key of ["default", "node", "module", "require", "types", "browser"]) consider(record[key]);
  };
  const exportsValue = pkg["exports"];
  if (typeof exportsValue === "object" && exportsValue !== null) {
    const map = exportsValue;
    consider(map["./server"]);
    consider(map["."]);
    consider(map["./tui"]);
  } else consider(exportsValue);
  for (const key of ["module", "main"]) consider(pkg[key]);
  const dist = join2(directory, "dist");
  if (existsSync(dist) && statSync2(dist).isDirectory()) {
    for (const path of walkFiles(dist, { skip: [] })) if (path.endsWith(".js") || path.endsWith(".mjs") || path.endsWith(".cjs")) found.add(path);
  }
  for (const name of ["index.js", "index.mjs", "index.cjs"]) {
    const path = join2(directory, name);
    if (existsSync(path) && statSync2(path).isFile()) found.add(path);
  }
  return [...found];
}
function bundledFindings(directory) {
  const findings = [];
  for (const path of runtimeFiles(directory)) {
    if (!isTextFile(path)) continue;
    const text = readFileSync2(path, "utf8");
    const specifier = KIT_IMPORTS.find((entry) => text.includes(entry));
    if (specifier === void 0 && !text.includes(KIT_BUNDLE_MARKER)) continue;
    findings.push({
      id: "KIT_BUNDLED",
      level: "error",
      path: relativePath(directory, path),
      message: `the runtime build includes plugin-kit (${specifier ?? KIT_BUNDLE_MARKER}); the kit is a devDependency and is never bundled into a plugin`,
      fix: "Remove the kit from the server entry and runtime imports; use it only from scripts, tests and CI."
    });
  }
  return findings;
}

// src/kit/contract-links.ts
import { existsSync as existsSync2, readFileSync as readFileSync3, readdirSync as readdirSync2 } from "node:fs";
import { dirname, join as join3, relative as relative2, sep as sep2 } from "node:path";
import { fileURLToPath } from "node:url";
var PAGES_FILE = "contract-pages.json";
var CONTRACT_LINK = /\b(?:https?:\/\/)?(?:www\.)?github\.com\/we-the-rebel-alliance\/plugin-contract\/blob\/[^\s)"'<>\]]+/gi;
function walkPages(root) {
  const found = [];
  const visit = (at) => {
    for (const entry of readdirSync2(at, { withFileTypes: true })) {
      const path = join3(at, entry.name);
      if (entry.isDirectory()) {
        visit(path);
        continue;
      }
      if (entry.isFile()) found.push(relative2(root, path).split(sep2).join("/"));
    }
  };
  visit(join3(root, "docs"));
  return found.sort();
}
function readPages(file2) {
  try {
    const value = JSON.parse(readFileSync3(file2, "utf8"));
    return Array.isArray(value) && value.every((entry) => typeof entry === "string") ? value : void 0;
  } catch {
    return void 0;
  }
}
function contractPages() {
  let at = dirname(fileURLToPath(import.meta.url));
  for (let level = 0; level < 5; level++) {
    if (existsSync2(join3(at, "src", "kit", "contract-links.ts")) && existsSync2(join3(at, "docs", "reference", "contract.md"))) return walkPages(at);
    for (const file2 of [join3(at, PAGES_FILE), join3(at, "dist", PAGES_FILE)]) {
      const pages = readPages(file2);
      if (pages !== void 0) return pages;
    }
    const parent = dirname(at);
    if (parent === at) break;
    at = parent;
  }
  return [];
}
function linkedPath(link) {
  const marker = link.toLowerCase().indexOf("/blob/");
  if (marker === -1) return void 0;
  const rest = link.slice(marker + "/blob/".length);
  const match = /(?:^|\/)docs\//i.exec(rest);
  if (match === null) return void 0;
  const start = match.index + (match[0].startsWith("/") ? 1 : 0);
  const path = rest.slice(start).split(/[?#]/, 1)[0]?.replace(/[.,;:]+$/, "");
  return path === void 0 || path === "" ? void 0 : path;
}
function nextStep(path, pages) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const elsewhere = pages.filter((page) => page.slice(page.lastIndexOf("/") + 1) === name);
  if (elsewhere.length === 1) return `Next step: change the link to ${elsewhere[0]}, where the page lives now.`;
  if (elsewhere.length > 1) return `Next step: change the link to one of ${elsewhere.join(", ")}.`;
  return "Next step: remove the link, or point it at a page the contract ships under docs/.";
}
function contractLinkFindings(dir, pages = contractPages()) {
  const text = readText(join3(dir, "AGENTS.md"));
  if (text === void 0 || pages.length === 0) return [];
  const known = new Set(pages);
  const findings = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    for (const match of line.matchAll(CONTRACT_LINK)) {
      const path = linkedPath(match[0]);
      if (path === void 0 || known.has(path)) continue;
      findings.push({
        id: "DOCS.contract-link",
        level: "error",
        path: "AGENTS.md",
        message: `line ${index + 1} links to ${path}, which plugin-contract does not ship.`,
        fix: nextStep(path, pages)
      });
    }
  }
  return findings;
}

// src/kit/docs.ts
import { join as join5 } from "node:path";

// src/kit/plugin.ts
import { basename, join as join4 } from "node:path";

// src/kit/types.ts
var KitError = class extends Error {
  code;
  /** What happened, without the code and next step. */
  what;
  /** What to do about it. */
  next;
  constructor(code2, what, next) {
    const said = what.replace(/[.\s]+$/, "");
    super(`${code2}: ${said}. Next step: ${next}`);
    this.name = "KitError";
    this.code = code2;
    this.what = said;
    this.next = next;
  }
};
function hasError(findings) {
  return findings.some((finding) => finding.level === "error");
}
function sortFindings(findings) {
  return [...findings].sort((a, b) => (a.path ?? "").localeCompare(b.path ?? "") || a.id.localeCompare(b.id) || a.message.localeCompare(b.message));
}

// src/kit/plugin.ts
function readPlugin(dir) {
  const packageFile = join4(dir, "package.json");
  const raw = readJson(packageFile);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new KitError("KIT_NOT_A_PLUGIN", `${dir} has no readable package.json`, "run plugin-kit from a plugin's root directory, or pass --dir <plugin>");
  }
  const pkg = raw;
  const checked = checkManifest(pkg.capabilities);
  const manifest = checked.ok ? checked.value : void 0;
  const packageName = typeof pkg.name === "string" ? pkg.name.split("/").at(-1) : void 0;
  return {
    dir,
    packageFile,
    package: pkg,
    ...manifest === void 0 ? {} : { manifest },
    problems: checked.ok ? [] : checked.problems,
    name: manifest?.plugin.name ?? packageName ?? basename(dir),
    repository: repositoryName(pkg.repository) ?? `${manifest?.plugin.name ?? packageName ?? basename(dir)}-plugin`
  };
}
function repositoryUrl(repository) {
  const url = typeof repository === "string" ? repository : repository?.url;
  return typeof url === "string" ? url.trim() : void 0;
}
function repositoryName(repository) {
  const url = repositoryUrl(repository);
  if (url === void 0) return void 0;
  const trimmed = url.replace(/\.git$/, "").replace(/\/+$/, "");
  const segment = trimmed.slice(trimmed.lastIndexOf("/") + 1);
  return segment === "" ? void 0 : segment;
}
function repositoryOwner(repository) {
  const url = repositoryUrl(repository);
  if (url === void 0) return void 0;
  const shorthand = /^github:([^/\s]+)\//i.exec(url);
  if (shorthand !== null) return shorthand[1];
  const scp = /^git@github\.com:([^/\s]+)\//i.exec(url);
  if (scp !== null) return scp[1];
  const hosted = /^(?:git\+)?(?:https?|git|ssh):\/\/(?:[^@/\s]+@)?(?:www\.)?github\.com\/([^/\s]+)\//i.exec(url);
  return hosted?.[1];
}
function requireManifest(plugin) {
  if (plugin.manifest !== void 0) return plugin.manifest;
  throw new KitError(
    "KIT_MANIFEST",
    `${plugin.name}'s capabilities manifest does not validate:
- ${plugin.problems.join("\n- ")}`,
    "fix capabilities in package.json; docs/contract.md \xA74 is the shape"
  );
}

// src/kit/output.ts
function printFinding(context, finding) {
  const where = finding.path === void 0 ? "" : ` ${finding.path}`;
  context.io.stderr(`${finding.level.toUpperCase()} ${finding.id}${where}: ${finding.message}${finding.fix === void 0 ? "" : ` ${finding.fix}`}
`);
}
function print(context, findings, summary) {
  if (context.json) {
    context.io.stdout(`${JSON.stringify({ findings: sortFindings(findings), ok: !hasError(findings) }, null, 2)}
`);
    return;
  }
  for (const finding of sortFindings(findings)) printFinding(context, finding);
  const errors = findings.filter((finding) => finding.level === "error").length;
  const warnings = findings.filter((finding) => finding.level === "warning").length;
  context.io.stdout(`${summary}${findings.length === 0 ? "" : ` (${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"})`}
`);
}

// src/kit/docs.ts
var generatedMarkers = (section) => ({
  start: `<!-- generated:${section} -->`,
  end: `<!-- /generated:${section} -->`
});
function applies(manifest, section) {
  if (section === "accounts") return manifest.accounts !== void 0;
  if (section === "automations") return manifest.sources.some((source) => source.kind === "events");
  return true;
}
function applySection(text, section, body) {
  const { start, end } = generatedMarkers(section);
  const startAt = text.indexOf(start);
  if (startAt === -1) return { text, missing: "start" };
  const endAt = text.indexOf(end, startAt + start.length);
  if (endAt === -1) return { text, missing: "end" };
  return { text: `${text.slice(0, startAt + start.length)}
${body.trim()}
${text.slice(endAt)}`, missing: void 0 };
}
function missingDocFiles(dir) {
  return DOC_FILES.filter((doc) => readText(join5(dir, doc.file)) === void 0).map((doc) => ({
    id: "DOCS.missing-file",
    level: "error",
    path: doc.file,
    message: `${doc.file} is missing, so its generated sections cannot be checked`,
    fix: `create ${doc.file} with the generated blocks docs/kit.md lists`
  }));
}
function docsFindings2(dir, manifest) {
  return sortFindings([...missingDocFiles(dir), ...docsFindings(dir, manifest)]);
}
function rendered(dir, manifest) {
  const sections = renderGeneratedDocs(manifest);
  const files = /* @__PURE__ */ new Map();
  const findings = [];
  for (const doc of DOC_FILES) {
    const text = readText(join5(dir, doc.file));
    if (text === void 0) {
      findings.push({ id: "DOCS.missing-file", level: "error", path: doc.file, message: `${doc.file} is missing, so its generated sections cannot be written`, fix: `create ${doc.file} with the generated blocks docs/kit.md lists` });
      continue;
    }
    let next = text;
    for (const section of doc.sections) {
      if (!applies(manifest, section)) continue;
      const applied = applySection(next, section, sections[section]);
      if (applied.missing !== void 0) {
        const { start, end } = generatedMarkers(section);
        findings.push({
          id: "DOCS.missing-marker",
          level: "error",
          path: doc.file,
          message: `${doc.file} has no "${start}" \u2026 "${end}" pair, so the ${section} section cannot be written`,
          fix: `add the pair to ${doc.file}, then run plugin-kit docs`
        });
        continue;
      }
      next = applied.text;
    }
    files.set(doc.file, next);
  }
  return { files, findings };
}
async function runDocs(context, options) {
  const plugin = readPlugin(context.dir);
  if (plugin.manifest === void 0) {
    const findings = [{ id: "DOCS.manifest", level: "error", message: "the capabilities manifest does not validate, so no generated section can be checked", fix: "fix capabilities in package.json; docs/contract.md \xA74 is the shape" }];
    print(context, findings, "docs: not current");
    return 1;
  }
  if (options.check) {
    const findings = docsFindings2(context.dir, plugin.manifest);
    print(context, findings, findings.length === 0 ? "docs: current" : "docs: not current");
    return hasError(findings) ? 1 : 0;
  }
  const result = rendered(context.dir, plugin.manifest);
  const changed = [];
  if (!hasError(result.findings)) {
    for (const [file2, text] of result.files) if (writeTextIfChanged(join5(context.dir, file2), text)) changed.push(file2);
  }
  if (context.json) {
    context.io.stdout(`${JSON.stringify({ command: "docs", ok: !hasError(result.findings), changed, findings: result.findings }, null, 2)}
`);
  } else {
    for (const finding of sortFindings(result.findings)) printFinding(context, finding);
    context.io.stdout(result.findings.length === 0 ? `docs: ${changed.length === 0 ? "up to date" : `${changed.length} file${changed.length === 1 ? "" : "s"} updated`} (${DOC_FILES.length} files)
` : `docs: ${result.findings.length} problem${result.findings.length === 1 ? "" : "s"}
`);
  }
  return hasError(result.findings) ? 1 : 0;
}

// src/kit/forbidden.ts
import { basename as basename2, join as join6 } from "node:path";

// src/kit/forbidden-apps.ts
var J_LOWER = ["jel", "ly"].join("");
var J_TITLE = ["Jel", "ly"].join("");
var T_LOWER = ["to", "qan"].join("");
var T_TITLE = ["To", "qan"].join("");
var FORBIDDEN_APPS = Object.freeze([
  { name: J_TITLE, pattern: new RegExp(`\\b${J_LOWER}\\b`, "gi") },
  { name: J_TITLE, pattern: new RegExp(`hey-${J_LOWER}\\b`, "gi") },
  { name: J_TITLE, pattern: new RegExp(`${J_LOWER}-(?:ops|rpc|plugin|models|family)\\b`, "gi") },
  { name: T_TITLE, pattern: new RegExp(`\\b${T_LOWER}\\b`, "gi") }
]);

// src/kit/grant-token.ts
import { createPublicKey, verify } from "node:crypto";
function isEd25519PublicKey(value) {
  if (typeof value !== "string") return false;
  try {
    return createPublicKey(value).asymmetricKeyType === "ed25519";
  } catch {
    return false;
  }
}
function verifiesGrantToken(token, publicKey) {
  if (typeof token !== "string" || typeof publicKey !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) return false;
  try {
    const key = createPublicKey(publicKey);
    const signature2 = Buffer.from(parts[2], "base64url");
    return verify(null, Buffer.from(`${parts[0]}.${parts[1]}`, "utf8"), key, signature2);
  } catch {
    return false;
  }
}
function verifiedGrantTokens(value) {
  const grants = typeof value === "object" && value !== null ? value["grants"] : void 0;
  if (typeof grants !== "object" || grants === null) return /* @__PURE__ */ new Set();
  const record = grants;
  const publicKey = record["publicKey"];
  const cases = record["cases"];
  if (!isEd25519PublicKey(publicKey) || !Array.isArray(cases)) return /* @__PURE__ */ new Set();
  const verified = /* @__PURE__ */ new Set();
  for (const entry of cases) {
    if (typeof entry !== "object" || entry === null) continue;
    const token = entry["token"];
    if (typeof token === "string" && verifiesGrantToken(token, publicKey)) verified.add(token);
  }
  return verified;
}
function fixturePublicKey(value) {
  const grants = typeof value === "object" && value !== null ? value["grants"] : void 0;
  if (typeof grants !== "object" || grants === null) return void 0;
  const key = grants["publicKey"];
  return isEd25519PublicKey(key) ? key : void 0;
}

// src/kit/secret-scan.ts
var DECLARATION = /\b(?:const|let|var|val|final)\s+(?:[\w$<>[\].?]+\s+)?$/;
var FUNCTION_START = /^\s*(?:(?:export|default|public|private|protected|static|abstract|async|override|declare|pub)\s+)*(?:function\*?|def|fn|func|fun|constructor)\b/;
var AFTER_SIGNATURE = /^\s*(?::|=>|->|\{)/;
var EXPRESSION = /^(?:\+\+|--|!)?[A-Za-z_$][\w$.<>[\]|?]*$/;
var OPERAND = /^[^\s,;)]*/;
var FORMAT_PARTS = /^(?:header|payload|claims|body|signature|sig)(?:\.(?:header|payload|claims|body|signature|sig))+$/;
function enclosingParenthesis(line, offset) {
  const open = [];
  for (let index = 0; index < offset; index++) {
    const char = line[index];
    if (char === "(" || char === "[" || char === "{") open.push(index);
    else if (char === ")" || char === "]" || char === "}") open.pop();
  }
  const innermost = open.pop();
  return innermost !== void 0 && line[innermost] === "(" ? innermost : void 0;
}
function signature(line, open, valueOffset) {
  if (!/[\w$>]/.test(line[open - 1] ?? "")) return false;
  if (FUNCTION_START.test(line.slice(0, open))) return true;
  let depth = 0;
  for (let index = valueOffset; index < line.length; index++) {
    const char = line[index];
    if (char === "(") depth++;
    else if (char === ")") {
      if (depth === 0) return AFTER_SIGNATURE.test(line.slice(index + 1));
      depth--;
    }
  }
  return false;
}
function setAside(text, finding) {
  const site = finding.assignment;
  if (site === void 0) return false;
  if (site.quote === "`") return FORMAT_PARTS.test(site.value);
  if (site.quote !== void 0) return false;
  const lineStart = text.lastIndexOf("\n", finding.index - 1) + 1;
  const lineEnd = text.indexOf("\n", site.valueIndex);
  const line = text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd);
  const rest = line.slice(site.valueIndex - lineStart);
  const operand = OPERAND.exec(rest)[0];
  if (!EXPRESSION.test(operand) || /^\s+[\w$'"`]/.test(rest.slice(operand.length))) return false;
  const keyOffset = finding.index - lineStart;
  if (site.separator.includes("=")) return DECLARATION.test(line.slice(0, keyOffset));
  const open = enclosingParenthesis(line, keyOffset);
  return open !== void 0 && signature(line, open, site.valueIndex - lineStart);
}
function forbiddenSecretKinds(text) {
  return [...new Set(secretFindings(text).filter((finding) => !setAside(text, finding)).map((finding) => finding.kind))];
}

// src/kit/forbidden.ts
var SKIPPED_FILES = /* @__PURE__ */ new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb", "composer.lock", "Cargo.lock"]);
var MAIN_LINK = /\bhttps?:\/\/(?:www\.)?github\.com\/([^/\s)"'<>]+)\/[^\s)"'<>]*\/(?:blob|tree|raw)\/main(?:[/#?]|\b)/gi;
var RAW_MAIN_LINK = /\bhttps?:\/\/raw\.githubusercontent\.com\/([^/\s)"'<>]+)\/[^\s)"'<>]*\/main(?:[/#?]|\b)/gi;
var SHORT_MAIN_LINK = /\bgithub\.com\/([^/\s)"'<>]+)\/[^\s)"'<>]*\/(?:blob|tree|raw)\/main(?:[/#?]|\b)/gi;
var ALLOW_FILE = ".plugin-kit/forbidden-allow";
var PATTERNS = ["app-name", "main-branch", "secret", "grant-email"];
function allowances(dir) {
  const text = readText(join6(dir, ALLOW_FILE));
  if (text === void 0) return [];
  const found = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const match = /^(.*):(app-name|main-branch|secret|grant-email|FORBIDDEN\.(?:app-name|main-branch|secret|grant-email))\s+(.+)$/.exec(trimmed);
    if (match === null) continue;
    const reason = match[3].trim();
    if (reason === "") continue;
    found.push({ path: normalizePath(match[1]), pattern: match[2].replace(/^FORBIDDEN\./, ""), reason });
  }
  return found;
}
var normalizePath = (path) => path.replace(/\\/g, "/").replace(/^\.\//, "");
function add(findings, used, allowances2, finding) {
  const pattern = finding.id.replace(/^FORBIDDEN\./, "");
  const allow = allowances2.find((entry) => entry.pattern === pattern && entry.path === finding.path);
  if (allow !== void 0 && PATTERNS.includes(allow.pattern)) {
    used.set(allow, (used.get(allow) ?? 0) + 1);
    return;
  }
  findings.push(finding);
}
function grantTokens(text) {
  try {
    return [...verifiedGrantTokens(JSON.parse(text))];
  } catch {
    return [];
  }
}
var EMAIL = /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+)/g;
function exampleDomain(domain) {
  const lower = domain.toLowerCase();
  return lower === "example.test" || lower === "example.com" || lower.endsWith(".example.test") || lower.endsWith(".example.com");
}
function grantClaimText(token) {
  if (typeof token !== "string") return void 0;
  const parts = token.split(".");
  if (parts.length !== 3) return void 0;
  const payload = parts[1];
  if (payload === void 0 || payload === "") return void 0;
  try {
    return Buffer.from(payload, "base64url").toString("utf8");
  } catch {
    return void 0;
  }
}
function grantClaimFindings(relative3, text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const grants = typeof value === "object" && value !== null ? value["grants"] : void 0;
  if (typeof grants !== "object" || grants === null) return [];
  const cases = grants["cases"];
  if (!Array.isArray(cases)) return [];
  const findings = [];
  for (const [index, entry] of cases.entries()) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry;
    const where = typeof record["name"] === "string" ? record["name"] : `case ${index + 1}`;
    const claims = grantClaimText(record["token"]);
    if (claims !== void 0) {
      for (const kind of secretKinds(claims)) {
        findings.push({
          id: "FORBIDDEN.secret",
          level: "error",
          path: relative3,
          message: `the signed grant claim in ${where} holds a credential (${kind}); a committed fixture never carries one`,
          fix: "remove it, rotate it with the provider, and record the fixture again through plugin-kit record"
        });
      }
    }
    const expect = typeof record["expect"] === "object" && record["expect"] !== null ? record["expect"] : {};
    if (expect["ok"] !== true) continue;
    const scanned = [claims ?? "", JSON.stringify(record["input"] ?? ""), JSON.stringify(record["request"] ?? "")];
    let outside = false;
    for (const candidate of scanned) {
      for (const match of candidate.matchAll(new RegExp(EMAIL.source, EMAIL.flags))) if (!exampleDomain(match[1])) outside = true;
    }
    if (outside) {
      findings.push({
        id: "FORBIDDEN.grant-email",
        level: "error",
        path: relative3,
        // The address is personal data: name the case, never the mailbox or its domain.
        message: `verified grant case ${where} carries an address outside example.test and example.com; a fixture uses invented addresses only`,
        fix: "replace the address with one on example.test or example.com, and record the fixture again"
      });
    }
  }
  return findings;
}
function packageOwner(dir) {
  const raw = readJson(join6(dir, "package.json"));
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return void 0;
  return repositoryOwner(raw.repository);
}
function forbiddenFindings(dir, options = {}) {
  const apps = options.apps ?? FORBIDDEN_APPS;
  const findings = [];
  const allowed = allowances(dir);
  const owner = packageOwner(dir);
  const used = /* @__PURE__ */ new Map();
  for (const path of walkFiles(dir, options.skip === void 0 ? {} : { skip: options.skip })) {
    const name = basename2(path);
    if (SKIPPED_FILES.has(name) || !isTextFile(path)) continue;
    const relative3 = relativePath(dir, path);
    if (relative3 === ALLOW_FILE) continue;
    const text = readText(path);
    if (text === void 0) continue;
    const exempt = relative3.endsWith("fixtures/conformance.json") ? grantTokens(text) : [];
    const withoutGrants = exempt.reduce((value, token) => value.split(token).join("<grant-token>"), text);
    if (relative3.endsWith("fixtures/conformance.json")) for (const finding of grantClaimFindings(relative3, text)) add(findings, used, allowed, finding);
    const lines = text.split(/\r?\n/);
    const scanLines = withoutGrants.split(/\r?\n/);
    const seen = /* @__PURE__ */ new Set();
    const reportedKinds = /* @__PURE__ */ new Set();
    for (const [index, line] of lines.entries()) {
      const lineNumber = index + 1;
      for (const app of apps) {
        for (const match of line.matchAll(app.pattern)) {
          const at = match.index ?? 0;
          if (line.slice(Math.max(0, at - 2), at).toLowerCase() === "x-") continue;
          const key = `app:${lineNumber}:${app.name}`;
          if (seen.has(key)) continue;
          seen.add(key);
          add(findings, used, allowed, {
            id: "FORBIDDEN.app-name",
            level: "error",
            path: relative3,
            message: `line ${lineNumber} names the ${app.name} app; a plugin is host-neutral, and an app-only hint belongs in an x-<app> key`,
            fix: "remove the app name, or move the hint under an x-<app> key in capabilities"
          });
        }
      }
      for (const pattern of [MAIN_LINK, RAW_MAIN_LINK, SHORT_MAIN_LINK]) {
        const regex = new RegExp(pattern.source, pattern.flags);
        for (const match of line.matchAll(regex)) {
          if (owner === void 0 || match[1].toLowerCase() !== owner.toLowerCase()) continue;
          const key = `main:${lineNumber}`;
          if (seen.has(key)) continue;
          seen.add(key);
          add(findings, used, allowed, {
            id: "FORBIDDEN.main-branch",
            level: "error",
            path: relative3,
            message: `line ${lineNumber} links to the main branch of a repository under this plugin's owner; every repository in the org uses master`,
            fix: "point the link at master, not main"
          });
        }
      }
      const kinds = forbiddenSecretKinds(scanLines[index] ?? line);
      for (const kind of kinds) {
        reportedKinds.add(kind);
        const key = `secret:${lineNumber}:${kind}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({
          id: "FORBIDDEN.secret",
          level: "error",
          path: relative3,
          message: `line ${lineNumber} holds what looks like a ${kind}; a committed file never carries one`,
          fix: "remove it, rotate it with the provider, and record the fixture again through plugin-kit record"
        });
      }
    }
    for (const kind of forbiddenSecretKinds(withoutGrants)) {
      const key = `whole:${kind}`;
      if (seen.has(key) || reportedKinds.has(kind)) continue;
      seen.add(key);
      add(findings, used, allowed, {
        id: "FORBIDDEN.secret",
        level: "error",
        path: relative3,
        message: `the file holds what looks like a ${kind}; a committed file never carries one`,
        fix: "remove it, rotate it with the provider, and record the fixture again through plugin-kit record"
      });
    }
  }
  for (const [allow, count] of used) {
    findings.push({
      id: "FORBIDDEN.suppressed",
      level: "warning",
      path: allow.path,
      message: `${allow.pattern} is suppressed for ${allow.path}${count > 1 ? ` (${count} matches)` : ""}: ${allow.reason}`
    });
  }
  return sortFindings(findings);
}
async function runForbidden(context) {
  const findings = forbiddenFindings(context.dir);
  print(context, findings, findings.length === 0 ? "forbidden: ok" : "forbidden: patterns found");
  return hasError(findings) ? 1 : 0;
}

// src/kit/package-rules.ts
import { readdirSync as readdirSync3 } from "node:fs";
import { dirname as dirname2, join as join7 } from "node:path";
var SUM_LINE = /^([0-9a-f]{64}) [ *](.+)$/;
var NPM_PUBLISH = /\bnpm\s+publish\b/;
var NPM_TOKEN = /\bNPM_TOKEN\b/;
var NPMRC_AUTH = /^\s*(?:\/\/registry\.npmjs\.org\/:_authToken|_authToken)\s*=/m;
var MINISIG = ".minisig";
function workflowFiles(dir) {
  try {
    return readdirSync3(join7(dir, ".github", "workflows"), { withFileTypes: true }).filter((entry) => entry.isFile() && /\.ya?ml$/i.test(entry.name)).map((entry) => join7(dir, ".github", "workflows", entry.name)).sort();
  } catch {
    return [];
  }
}
function packageFindings(dir, pkg) {
  const findings = [];
  if (pkg.private !== true) {
    findings.push({
      id: "KIT_PACKAGE.private",
      level: "error",
      path: "package.json",
      message: 'package.json is not "private": true',
      fix: 'Set "private": true; a plugin publishes a GitHub Release, never an npm package.'
    });
  }
  if (Object.hasOwn(pkg, "publishConfig")) {
    findings.push({
      id: "KIT_PACKAGE.publish-config",
      level: "error",
      path: "package.json",
      message: "package.json carries publishConfig, which exists to publish to a registry",
      fix: "Remove publishConfig; a plugin publishes a GitHub Release, never an npm package."
    });
  }
  const scripts = typeof pkg.scripts === "object" && pkg.scripts !== null && !Array.isArray(pkg.scripts) ? pkg.scripts : {};
  for (const [name, command] of Object.entries(scripts)) {
    if (typeof command === "string" && NPM_PUBLISH.test(command)) {
      findings.push({
        id: "KIT_PACKAGE.publish",
        level: "error",
        path: "package.json",
        message: `the "${name}" script runs npm publish`,
        fix: "Remove the publish step; a plugin publishes a GitHub Release, never an npm package."
      });
    }
  }
  const npmrc = readText(join7(dir, ".npmrc"));
  if (npmrc !== void 0 && NPMRC_AUTH.test(npmrc)) {
    findings.push({
      id: "KIT_PACKAGE.npmrc",
      level: "error",
      path: ".npmrc",
      message: "the .npmrc authenticates against the npm registry",
      fix: "Remove the registry token; a plugin publishes a GitHub Release, never an npm package."
    });
  }
  for (const file2 of workflowFiles(dir)) {
    const text = readText(file2);
    if (text === void 0) continue;
    const path = relativePath(dir, file2);
    if (NPM_PUBLISH.test(text)) {
      findings.push({
        id: "KIT_PACKAGE.publish",
        level: "error",
        path,
        message: "the workflow runs npm publish",
        fix: "Remove the publish step; a plugin publishes a GitHub Release, never an npm package."
      });
    }
    if (NPM_TOKEN.test(text)) {
      findings.push({
        id: "KIT_PACKAGE.npm-token",
        level: "error",
        path,
        message: "the workflow names NPM_TOKEN",
        fix: "Remove it; a plugin publishes a GitHub Release, never an npm package."
      });
    }
  }
  return findings;
}
var SUMS_FILES = ["SHA256SUMS", join7("release", "SHA256SUMS")];
function minisigFiles(directory) {
  try {
    return readdirSync3(directory, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(MINISIG)).map((entry) => entry.name).sort();
  } catch {
    return [];
  }
}
function sumsFindings(dir) {
  const findings = [];
  for (const relative3 of SUMS_FILES) {
    const file2 = join7(dir, relative3);
    const text = readText(file2);
    if (text === void 0) continue;
    const listed = /* @__PURE__ */ new Set();
    let entries = 0;
    const lines = text.split("\n");
    for (const [index, line] of lines.entries()) {
      if (line === "") continue;
      const at = `line ${index + 1}`;
      const match = SUM_LINE.exec(line);
      if (match === null) {
        findings.push({
          id: "KIT_SUMS.line",
          level: "error",
          path: relative3,
          message: `${at} is not a sha256sum line: 64 lowercase hex digits, two spaces, then the file's bare name`,
          fix: "Write each line as sha256sum writes it, then run sha256sum -c SHA256SUMS in the download folder."
        });
        continue;
      }
      entries += 1;
      const name = match[2];
      if (name.startsWith("./")) {
        findings.push({
          id: "KIT_SUMS.prefix",
          level: "error",
          path: relative3,
          message: `${at} names "./${name.slice(2)}", which sha256sum -c cannot find in the download folder`,
          fix: "Write the bare file name, with no ./ prefix."
        });
        continue;
      }
      if (name.includes("/") || name.includes("\\") || name === "." || name === ".." || name.trim() !== name) {
        findings.push({
          id: "KIT_SUMS.name",
          level: "error",
          path: relative3,
          message: `${at} names "${name}", not a bare file name in the download folder`,
          fix: "Write the bare file name, with no directory or trailing space."
        });
        continue;
      }
      if (listed.has(name)) {
        findings.push({
          id: "KIT_SUMS.duplicate",
          level: "error",
          path: relative3,
          message: `${at} lists "${name}" again`,
          fix: "Name each released file once."
        });
        continue;
      }
      listed.add(name);
    }
    if (entries === 0) {
      findings.push({
        id: "KIT_SUMS.empty",
        level: "error",
        path: relative3,
        message: "SHA256SUMS lists no file",
        fix: "List every released file by its bare name."
      });
    }
    for (const signature2 of minisigFiles(dirname2(file2))) {
      if (listed.has(signature2)) continue;
      findings.push({
        id: "KIT_SUMS.minisig",
        level: "error",
        path: relative3,
        message: `${signature2} is beside SHA256SUMS and is not listed`,
        fix: "List the signature by its bare name, or do not ship the signature."
      });
    }
  }
  return findings;
}

// src/kit/presentation.ts
import { createHash } from "node:crypto";
import { lstatSync, readFileSync as readFileSync4 } from "node:fs";
import { join as join8 } from "node:path";
var file = "presentation.v1.json";
var subpath = "./" + file;
var digest = (data) => "sha256:" + createHash("sha256").update(data).digest("hex");
function localFile(dir, src, maxBytes) {
  let path = dir;
  for (const segment of src.split("/")) {
    path = join8(path, segment);
    if (lstatSync(path).isSymbolicLink()) throw new Error("Presentation files cannot be links");
  }
  const stat = lstatSync(path);
  if (!stat.isFile() || !stat.size || stat.size > maxBytes) throw new Error("Invalid presentation file or size");
  return readFileSync4(path);
}
function validate(plugin) {
  const { name, version, exports } = plugin.package;
  if (typeof name !== "string" || !name || typeof version !== "string" || !version) throw new Error("Missing package identity");
  if (exports !== void 0 && (!exports || typeof exports !== "object" || Reflect.get(exports, subpath) !== subpath || Reflect.get(exports, "./package.json") !== "./package.json")) throw new Error("Missing presentation or package export");
  const manifest = requireManifest(plugin);
  const raw = localFile(plugin.dir, file, 65536);
  const presentation = parsePresentation(JSON.parse(raw.toString("utf8")), manifest);
  const artwork = presentation.artwork.map((art) => {
    const { src, type } = manifest.plugin.icons[art.iconIndex];
    if (exports && !Object.entries(exports).some(([key, path]) => key.startsWith("./") && !key.includes("*") && path === "./" + src)) {
      throw new Error("Missing artwork export");
    }
    const data = localFile(plugin.dir, src, 96 * 1024 - 24);
    if (type === "image/png") {
      if (data.length < 45 || data.toString("hex", 0, 16) !== "89504e470d0a1a0a0000000d49484452" || data.toString("ascii", data.length - 8, data.length - 4) !== "IEND" || data.readUInt32BE(16) !== art.size || data.readUInt32BE(20) !== art.size) {
        throw new Error("Invalid PNG header, dimensions or trailer");
      }
    } else if (!/^\s*<svg[\s>]/i.test(data.toString("utf8"))) {
      throw new Error("Expected an SVG asset");
    }
    return { ...art, src, type, bytes: data.length, hash: digest(data) };
  });
  return { name, version, manifestHash: manifestHash(manifest), presentationHash: digest(raw), presentation, artwork };
}
function indexPresentation(dir) {
  localFile(dir, "package.json", 4 * 1024 * 1024);
  return validate(readPlugin(dir));
}
function presentationFindings(plugin) {
  const exports = plugin.package.exports;
  if (!(exports && typeof exports === "object" && Object.hasOwn(exports, subpath)) && !lstatSync(join8(plugin.dir, file), { throwIfNoEntry: false })) return [];
  try {
    validate(plugin);
    return [];
  } catch {
    return [{
      id: "KIT_PRESENTATION",
      level: "error",
      path: file,
      message: "Invalid presentation, package exports or referenced artwork",
      fix: "check the sidecar, manifest, exports and local icon files against docs/reference/presentation.md"
    }];
  }
}

// src/kit/check.ts
async function checkPluginDetailed(context, options = {}) {
  const fixtureOption = readSyntheticFixtureOption(options);
  const fixtureValue = fixtureOption.problem === void 0 ? fixtureOption.fixture : void 0;
  const plugin = readPlugin(context.dir);
  const hosts2 = options.hosts === void 0 || options.hosts.length === 0 ? [] : [...options.hosts];
  const findings = [];
  const unproven = [];
  const evidence = [];
  try {
    if (fixtureOption.problem !== void 0) {
      findings.push({
        id: "T1.synthetic-fixture",
        level: "error",
        message: fixtureOption.problem,
        path: "fixtures/conformance.json",
        fix: "Pass syntheticProviderFixture(...) as the own data fixture option."
      });
    } else {
      const runner = await context.conformance();
      const report = await runner.runConformance(context.dir, {
        ...hosts2.length === 0 ? {} : { hosts: hosts2 },
        ...options.entry === void 0 ? {} : { entry: options.entry },
        ...fixtureValue === void 0 ? {} : { fixture: fixtureValue },
        ...options.evidence === void 0 ? {} : { evidence: options.evidence }
      });
      findings.push(...report.findings);
      unproven.push(...report.unproven ?? []);
      evidence.push(...report.evidence ?? []);
    }
  } catch (error) {
    findings.push({
      id: "KIT_CONFORMANCE",
      level: "error",
      message: `conformance did not run: ${error instanceof Error ? error.message : String(error)}`,
      fix: "fix the plugin or the installed plugin-contract, then run plugin-kit check again"
    });
  }
  if (plugin.manifest !== void 0) findings.push(...missingDocFiles(context.dir));
  findings.push(...contractLinkFindings(context.dir));
  findings.push(...forbiddenFindings(context.dir));
  findings.push(...packageFindings(context.dir, plugin.package));
  findings.push(...presentationFindings(plugin));
  findings.push(...sumsFindings(context.dir));
  findings.push(...bundledFindings(context.dir));
  return { findings: sortFindings(findings), unproven, evidence };
}
async function checkPlugin(context, options = {}) {
  return (await checkPluginDetailed(context, options)).findings;
}
async function runCheck(context, options = {}) {
  const { findings, unproven, evidence } = await checkPluginDetailed(context, options);
  if (context.json) {
    context.io.stdout(`${JSON.stringify({ command: "check", ok: !hasError(findings), unproven, evidence, findings }, null, 2)}
`);
    return hasError(findings) ? 1 : 0;
  }
  const suffix = unproven.length > 0 ? ` (${unproven.length} unproven without syntheticProviderFixture)` : "";
  print(context, findings, `${hasError(findings) ? "check: failed" : "check: ok"}${suffix}`);
  return hasError(findings) ? 1 : 0;
}

// src/kit/conformance.ts
var REQUIRED = ["runConformance", "t0", "t1"];
async function loadConformance(importModule = () => import("./conformance.js")) {
  const module = await importModule();
  const runner = typeof module === "object" && module !== null ? module : {};
  const missing = REQUIRED.filter((name) => typeof runner[name] !== "function");
  if (missing.length > 0) {
    throw new KitError(
      "KIT_CONFORMANCE",
      `the installed plugin-contract publishes no ${missing.join(", ")} in its conformance module`,
      "install the plugin-contract version this plugin declares (a plain vX.Y.Z release), which publishes runConformance, t0 and t1"
    );
  }
  return module;
}
async function runConformance(context, options = {}) {
  const runner = await context.conformance();
  const report = await runner.runConformance(context.dir, {
    ...options.hosts === void 0 || options.hosts.length === 0 ? {} : { hosts: options.hosts },
    ...options.entry === void 0 ? {} : { entry: options.entry },
    ...options.record === true ? { record: true } : {},
    ...options.evidence === void 0 ? {} : { evidence: options.evidence }
  });
  if (context.json) {
    context.io.stdout(`${JSON.stringify(report, null, 2)}
`);
  } else {
    for (const finding of report.findings) printFinding(context, finding);
    const unprovenCount = report.unproven?.length ?? 0;
    const unprovenSuffix = unprovenCount > 0 ? `, ${unprovenCount} unproven without syntheticProviderFixture` : "";
    context.io.stdout(`conformance: ${report.ok ? "ok" : "failed"} (${report.findings.length} finding${report.findings.length === 1 ? "" : "s"}${unprovenSuffix})
`);
  }
  return report.ok ? 0 : 1;
}

// src/kit/friction.ts
import { existsSync as existsSync3, readdirSync as readdirSync4, readFileSync as readFileSync5 } from "node:fs";
import { homedir } from "node:os";
import { join as join9 } from "node:path";
var MAX_CLUSTER_ROWS = 20;
var SAFE_CELL_MAX = 64;
function defaultPluginDataDir() {
  const data = process.env["XDG_DATA_HOME"] || join9(homedir(), ".local", "share");
  return join9(data, "opencode", "plugin-data");
}
function safeCell(value, fallback = "-") {
  if (typeof value !== "string") return fallback;
  const trimmed = value.replace(/[\u0000-\u001f\u007f|]+/g, " ").trim();
  if (trimmed === "") return fallback;
  if (secretKinds(trimmed).length > 0) return "redacted";
  return trimmed.length > SAFE_CELL_MAX ? trimmed.slice(0, SAFE_CELL_MAX) : trimmed;
}
function pluginFromSource(source, fallbackDir) {
  const match = /^(?:plugin|host|service|client):\/\/([^/]+)/.exec(source);
  if (match?.[1] !== void 0) {
    try {
      return safeCell(decodeURIComponent(match[1]), fallbackDir);
    } catch {
      return safeCell(match[1], fallbackDir);
    }
  }
  return safeCell(fallbackDir, "unknown");
}
function summarizeFriction(dataDir = defaultPluginDataDir()) {
  if (!existsSync3(dataDir)) {
    return { filesRead: 0, refusalEvents: 0, frictionEvents: 0, refusals: [], friction: [] };
  }
  const refusalMap = /* @__PURE__ */ new Map();
  const frictionMap = /* @__PURE__ */ new Map();
  let filesRead = 0;
  let refusalEvents = 0;
  let frictionEvents = 0;
  let entries;
  try {
    entries = readdirSync4(dataDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  } catch {
    return { filesRead: 0, refusalEvents: 0, frictionEvents: 0, refusals: [], friction: [] };
  }
  for (const dirName of entries) {
    const spoolPath = join9(dataDir, dirName, "events.jsonl");
    if (!existsSync3(spoolPath)) continue;
    let raw;
    try {
      raw = readFileSync5(spoolPath, "utf8");
    } catch {
      continue;
    }
    filesRead += 1;
    const lines = raw.split("\n");
    for (const line of lines) {
      if (line.trim() === "") continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const checked = TELEMETRY_EVENT_SCHEMA.check(parsed);
      if (!checked.ok) continue;
      const event = checked.value;
      if (event.type === "plugin.refused@1") {
        refusalEvents += 1;
        const plugin = pluginFromSource(event.source, dirName);
        const method = safeCell(event.data["method"]);
        const outcome = safeCell(event.data["outcome"]);
        const problem_code = safeCell(event.data["problem_code"]);
        const problem_path = safeCell(event.data["problem_path"]);
        const key = `${plugin}\0${method}\0${outcome}\0${problem_code}\0${problem_path}`;
        const existing = refusalMap.get(key);
        if (existing !== void 0) existing.count += 1;
        else refusalMap.set(key, { plugin, method, outcome, problem_code, problem_path, count: 1 });
      } else if (event.type === "tool.friction@1") {
        frictionEvents += 1;
        const plugin = safeCell(event.data["plugin"], safeCell(event.data["service"], pluginFromSource(event.source, dirName)));
        const tool = safeCell(event.data["tool"]);
        const category = safeCell(event.data["category"]);
        const operation = safeCell(event.data["operation"]);
        const param = safeCell(event.data["param"]);
        const error_code = safeCell(event.data["error_code"]);
        const key = `${plugin}\0${tool}\0${category}\0${operation}\0${param}\0${error_code}`;
        const existing = frictionMap.get(key);
        if (existing !== void 0) existing.count += 1;
        else frictionMap.set(key, { plugin, tool, category, operation, param, error_code, count: 1 });
      }
    }
  }
  const refusals = [...refusalMap.values()].sort((a, b) => b.count - a.count || a.plugin.localeCompare(b.plugin) || a.method.localeCompare(b.method) || a.outcome.localeCompare(b.outcome) || a.problem_code.localeCompare(b.problem_code) || a.problem_path.localeCompare(b.problem_path)).slice(0, MAX_CLUSTER_ROWS);
  const friction = [...frictionMap.values()].sort((a, b) => b.count - a.count || a.plugin.localeCompare(b.plugin) || a.tool.localeCompare(b.tool) || a.category.localeCompare(b.category) || a.operation.localeCompare(b.operation) || a.param.localeCompare(b.param) || a.error_code.localeCompare(b.error_code)).slice(0, MAX_CLUSTER_ROWS);
  return { filesRead, refusalEvents, frictionEvents, refusals, friction };
}
function formatFrictionSummary(summary) {
  if (summary.refusals.length === 0 && summary.friction.length === 0) {
    return `No plugin.refused@1 or tool.friction@1 clusters found (${summary.filesRead} spool file(s) scanned).
`;
  }
  const lines = [
    `Local tool friction summary (${summary.filesRead} spool file(s), ${summary.refusalEvents} refusal(s), ${summary.frictionEvents} friction report(s)):`
  ];
  if (summary.refusals.length > 0) {
    lines.push(
      "",
      "### Top plugin.refused@1 clusters",
      "",
      "| Plugin | Method | Outcome | Problem code | Problem path | Count |",
      "|---|---|---|---|---|---:|"
    );
    for (const row of summary.refusals) {
      lines.push(`| ${row.plugin} | ${row.method} | ${row.outcome} | ${row.problem_code} | ${row.problem_path} | ${row.count} |`);
    }
  }
  if (summary.friction.length > 0) {
    lines.push(
      "",
      "### Top tool.friction@1 clusters",
      "",
      "| Plugin | Tool | Category | Operation | Param | Error code | Count |",
      "|---|---|---|---|---|---|---:|"
    );
    for (const row of summary.friction) {
      lines.push(`| ${row.plugin} | ${row.tool} | ${row.category} | ${row.operation} | ${row.param} | ${row.error_code} | ${row.count} |`);
    }
  }
  lines.push("");
  return lines.join("\n");
}
async function runFriction(context, options = {}) {
  const summary = summarizeFriction(options.dataDir);
  context.io.stdout(context.json ? `${JSON.stringify(summary, null, 2)}
` : formatFrictionSummary(summary));
  return 0;
}

// src/kit/hosts.ts
var HOSTS = Object.freeze([TESTED_OPENCODE]);
function formatHosts(hosts2 = HOSTS) {
  return `[${hosts2.join(", ")}]`;
}
async function runHosts(context) {
  context.io.stdout(context.json ? `${JSON.stringify(HOSTS)}
` : `${formatHosts()}
`);
  return 0;
}

// src/kit/record.ts
import { join as join10 } from "node:path";
var PLACEHOLDER = {
  secret: "<redacted:secret>",
  email: "<redacted:email>",
  phone: "<redacted:phone>",
  home: "<redacted:home>",
  personal: "<redacted:personal>",
  query: "<redacted>"
};
var SECRET_KEY = /(?:(?:^|[_.-])(?:token|secret|password|passwd|pwd|apikey|api_key|api-key|authorization|cookie|credential|credentials|private_key|private-key|client_secret|client-secret|access_token|refresh_token)(?:$|[_.-])|^(?:accessToken|refreshToken|idToken|apiKey|clientSecret|privateKey|sessionToken|botToken)$)/i;
var PERSONAL_KEY = /^(?:e?mail|phone|phone_number|phoneNumber|mobile|address|username|user_name|login|display_name|displayName|real_name|realName|full_name|fullName|first_name|firstName|name)$/i;
function redactText(text) {
  if (secretKinds(text).length > 0) return PLACEHOLDER.secret;
  let result = text.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, PLACEHOLDER.email).replace(/(?<![\w+])\+\d[\d ().-]{5,}\d(?![\w])/g, (match) => {
    const digits = match.replace(/\D/g, "").length;
    return digits >= 8 && digits <= 15 ? PLACEHOLDER.phone : match;
  }).replace(/\/(?:home|Users)\/[A-Za-z0-9._/-]+/g, PLACEHOLDER.home);
  result = result.replace(/([?&](?:access_token|refresh_token|token|key|api_key|apikey|secret|client_secret|signature|sig|password|email|code)=)[^&#\s]+/gi, `$1${PLACEHOLDER.query}`);
  return result;
}
function isEvent(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) && typeof value["external_id"] === "string" && typeof value["hash"] === "string" && Array.isArray(value["actors"]);
}
var withoutHash = (event) => Object.fromEntries(Object.entries(event).filter(([key]) => key !== "hash"));
function redactFixture(value, options) {
  const redacted = redactValue(value, [], { publicKey: options.publicKey, verifiedTokens: options.verifiedTokens, isIdentifier: options.isIdentifier });
  const findings = [];
  const walk = (before, after, path) => {
    if (Array.isArray(before) && Array.isArray(after)) return after.map((item, index) => walk(before[index], item, path));
    if (typeof before !== "object" || before === null || Array.isArray(before)) return after;
    if (typeof after !== "object" || after === null || Array.isArray(after)) return after;
    const source = before;
    const result = after;
    for (const key of Object.keys(source)) result[key] = walk(source[key], result[key], [...path, key]);
    if (!isEvent(source) || !isEvent(result)) return result;
    const changed = JSON.stringify(withoutHash(source)) !== JSON.stringify(withoutHash(result));
    let valid = true;
    try {
      valid = eventHash(source) === source["hash"];
    } catch {
    }
    if (!valid) {
      findings.push({
        id: "RECORD.hash-mismatch",
        level: "error",
        path: options.display,
        message: `the event ${source["external_id"]} records a hash that does not match its pre-redaction content`,
        fix: "Record the fixture again from the provider; a wrong hash is not something redaction can repair."
      });
    }
    if (changed) {
      try {
        result["hash"] = eventHash(result);
      } catch {
      }
    }
    return result;
  };
  return { value: walk(value, redacted, []), findings };
}
function declaredInput(schema, path) {
  let current = schema;
  for (const key of path) {
    if (typeof current !== "object" || current === null || Array.isArray(current)) return void 0;
    const properties = current["properties"];
    if (typeof properties !== "object" || properties === null || Array.isArray(properties)) return void 0;
    current = properties[key];
  }
  return typeof current === "object" && current !== null && !Array.isArray(current) ? current : void 0;
}
function namedBySchema(manifest, method, path, value) {
  const schema = declaredInput(manifest.methods[method]?.input, path);
  if (schema === void 0) return false;
  if (schema["const"] === value) return true;
  const values = schema["enum"];
  return Array.isArray(values) && values.includes(value);
}
var identifierKey = (method, path) => JSON.stringify([method, ...path]);
function fixtureIdentifiers(value) {
  const identifiers = /* @__PURE__ */ new Set();
  const rpc = value["rpc"];
  if (typeof rpc !== "object" || rpc === null || Array.isArray(rpc)) return identifiers;
  const declared = rpc["identifiers"];
  if (!Array.isArray(declared)) return identifiers;
  for (const entry of declared) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const method = entry["method"];
    const path = entry["path"];
    if (typeof method !== "string" || !Array.isArray(path) || !path.every((part) => typeof part === "string")) continue;
    identifiers.add(identifierKey(method, path));
  }
  return identifiers;
}
function identifiersOf(directory, fixture) {
  const declared = fixtureIdentifiers(fixture);
  const installed = readInstalledManifest(directory);
  const manifest = installed.ok ? installed.value.manifest : void 0;
  if (manifest === void 0 && declared.size === 0) return void 0;
  return (method, path, value) => declared.has(identifierKey(method, path)) || manifest !== void 0 && namedBySchema(manifest, method, path, value);
}
function redactValue(value, path = [], context = {}) {
  if (path.length === 2 && path[0] === "grants" && path[1] === "cases" && typeof value === "object" && value !== null && !Array.isArray(value)) {
    const token = value["token"];
    if (typeof token === "string" && context.verifiedTokens?.has(token) === true) return value;
  }
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, path, context));
  if (typeof value !== "object" || value === null) return value;
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    const keepsPublicKey = key === "publicKey" && path.length === 1 && path[0] === "grants" && item === context.publicKey;
    const keepsVerifiedToken = key === "token" && path.length === 2 && path[0] === "grants" && path[1] === "cases" && typeof item === "string" && context.verifiedTokens?.has(item) === true;
    if (keepsPublicKey || keepsVerifiedToken) {
      result[key] = item;
      continue;
    }
    const keepsStatusCredentials = key === "credentials" && path.length === 3 && path[0] === "events" && path[1] === "status" && path[2] === "accounts";
    if (keepsStatusCredentials) {
      result[key] = redactValue(item, [...path, key], context);
      continue;
    }
    if (SECRET_KEY.test(key)) {
      result[key] = PLACEHOLDER.secret;
      continue;
    }
    const keepsStatusName = key === "name" && path.length === 2 && path[0] === "events" && path[1] === "status";
    if (PERSONAL_KEY.test(key) && !keepsStatusName) {
      const replayMethod = path.length >= 3 && path[0] === "rpc" && path[1] === "inputs" ? path[2] : void 0;
      const isReplayIdentifier = replayMethod !== void 0 && typeof item === "string" && redactText(item) === item && context.isIdentifier?.(replayMethod, [...path.slice(3), key], item) === true;
      if (isReplayIdentifier) {
        result[key] = item;
        continue;
      }
      result[key] = PLACEHOLDER.personal;
      continue;
    }
    result[key] = redactValue(item, [...path, key], context);
  }
  return result;
}
var HOST_UNAVAILABLE = "T1.host-unavailable";
function recordReport(report) {
  const host = report.findings.filter((finding) => finding.id === HOST_UNAVAILABLE);
  if (host.length === 0) return { ok: report.ok, findings: [...report.findings] };
  const findings = report.findings.filter((finding) => finding.id !== HOST_UNAVAILABLE);
  findings.push({
    id: "RECORD.host-unavailable",
    level: "warning",
    path: "package.json",
    message: "the real host cannot run on this runtime (T1 needs Node 24 or Bun); the fixture was still recorded and redacted",
    fix: "Run plugin-kit check on Node 24 or Bun; record does not need the real host."
  });
  return { ok: !hasError(findings), findings };
}
var FIXTURE_FILE = "fixtures/conformance.json";
function fixtureAt(path, display) {
  const text = readText(path);
  if (text === void 0) {
    return { finding: { id: "RECORD.missing-file", level: "error", path: display, message: `${display} is missing`, fix: "the plugin's recorder must write fixtures/conformance.json before record can redact it" } };
  }
  try {
    const value = JSON.parse(text);
    if (typeof value === "object" && value !== null && !Array.isArray(value)) return { text, value };
  } catch {
  }
  return { finding: { id: "RECORD.invalid-json", level: "error", path: display, message: `${display} is not a JSON object`, fix: "record the fixture again; a recording writes a JSON object" } };
}
function fixtureAliases(value) {
  const accounts = value["accounts"];
  if (typeof accounts !== "object" || accounts === null) return [];
  const aliases = accounts["aliases"];
  return Array.isArray(aliases) ? aliases.filter((alias) => typeof alias === "string") : [];
}
async function runRecord(context, options) {
  const file2 = join10(context.dir, FIXTURE_FILE);
  const report = recordReport(options.check ? { ok: true, findings: [] } : await (await context.conformance()).runConformance(context.dir, { record: true }));
  const display = relativePath(context.dir, file2);
  const read = fixtureAt(file2, display);
  if ("finding" in read) {
    const findings2 = [...report.findings, read.finding];
    printResult(context, findings2, options, file2, 0, report, "missing");
    return 1;
  }
  const aliases = fixtureAliases(read.value);
  if (options.account !== void 0 && !aliases.includes(options.account)) {
    throw new KitError("KIT_ACCOUNT_UNKNOWN", `the fixture records no account alias ${JSON.stringify(options.account)}`, `record one of ${aliases.length === 0 ? "the fixture's aliases" : aliases.join(", ")}, or pass --account with one of them`);
  }
  const redaction = redactFixture(read.value, { display, publicKey: fixturePublicKey(read.value), verifiedTokens: verifiedGrantTokens(read.value), isIdentifier: identifiersOf(context.dir, read.value) });
  const redacted = redaction.value;
  const output = `${JSON.stringify(redacted, null, 2)}
`;
  const changed = output !== read.text;
  if (changed && !options.check) writeJsonIfChanged(file2, redacted);
  const findings = [...report.findings, ...redaction.findings, ...changed && options.check ? [{ id: "RECORD.unredacted", level: "error", path: display, message: "the fixture still holds a secret or personal data", fix: "run plugin-kit record without --check and commit the redacted fixture" }] : []];
  printResult(context, findings, options, file2, changed ? 1 : 0, report, changed ? options.check ? "needs redaction" : "redacted" : "unchanged");
  return report.ok && !hasError(findings) ? 0 : 1;
}
function printResult(context, findings, options, file2, changed, report, state) {
  if (context.json) {
    context.io.stdout(`${JSON.stringify({ command: "record", ok: report.ok && !hasError(findings), account: options.account, fixture: relativePath(context.dir, file2), changed, state, report, findings }, null, 2)}
`);
    return;
  }
  for (const finding of sortFindings(findings)) printFinding(context, finding);
  context.io.stdout(`record: ${relativePath(context.dir, file2)} ${options.check ? "checked" : "written"}, ${state}; conformance ${options.check ? "not run (--check)" : report.ok ? "ok" : "failed"}
`);
}

// src/kit/release.ts
import { join as join11 } from "node:path";
function tagOf(version) {
  if (!isReleaseVersion(version)) {
    throw new KitError("KIT_VERSION", `"${version}" is not a release version`, "pass a plain version X.Y.Z such as 0.0.1 or 0.0.12 (no -beta suffix); its tag is vX.Y.Z");
  }
  return releaseTagOf(version);
}
function isReleaseVersion2(version) {
  return isReleaseVersion(version);
}
function hasChangelogSection(text, version) {
  return new RegExp(`^## \\[?${version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]?(?:\\s|$)`, "m").test(text);
}
function prepared(plugin, version) {
  const findings = [];
  if (plugin.package.version !== version) {
    findings.push({
      id: "KIT_RELEASE.version",
      level: "error",
      path: "package.json",
      message: `package.json is version ${JSON.stringify(plugin.package.version)}, not the release version ${version}`,
      fix: `Prepare the release in its pull request: set package.json and package-lock.json to ${version}, then run release again.`
    });
  }
  const changelog = readText(join11(plugin.dir, "CHANGELOG.md"));
  if (changelog === void 0) {
    findings.push({ id: "KIT_RELEASE.changelog", level: "error", path: "CHANGELOG.md", message: "CHANGELOG.md is missing", fix: `Add a "## [${version}]" section in the release pull request.` });
  } else if (!hasChangelogSection(changelog, version)) {
    findings.push({ id: "KIT_RELEASE.changelog", level: "error", path: "CHANGELOG.md", message: `CHANGELOG.md has no "## [${version}]" section`, fix: `Add the section in the release pull request; release never invents one.` });
  }
  const lockText = readText(join11(plugin.dir, "package-lock.json"));
  if (lockText !== void 0) {
    let lock;
    try {
      lock = JSON.parse(lockText);
    } catch (error) {
      findings.push({ id: "KIT_RELEASE.lockfile", level: "error", path: "package-lock.json", message: `package-lock.json is not readable JSON: ${error instanceof Error ? error.message : String(error)}`, fix: `Set the root version in package-lock.json to ${version}.` });
      lock = void 0;
    }
    if (lock !== void 0) {
      const record = typeof lock === "object" && lock !== null && !Array.isArray(lock) ? lock : void 0;
      if (record === void 0) {
        findings.push({ id: "KIT_RELEASE.lockfile", level: "error", path: "package-lock.json", message: "package-lock.json is not a JSON object", fix: `Set the root version in package-lock.json to ${version}.` });
      } else {
        if (record["version"] !== version) {
          findings.push({ id: "KIT_RELEASE.lockfile", level: "error", path: "package-lock.json", message: `package-lock.json is version ${JSON.stringify(record["version"])}, not the release version ${version}`, fix: `Set package-lock.json and its root package entry to ${version}, then run release again.` });
        }
        const packages = record["packages"];
        const root = typeof packages === "object" && packages !== null && !Array.isArray(packages) ? packages[""] : void 0;
        if (typeof root === "object" && root !== null && !Array.isArray(root) && root["version"] !== void 0 && root["version"] !== version) {
          findings.push({ id: "KIT_RELEASE.lockfile", level: "error", path: "package-lock.json", message: `package-lock.json packages[""].version is ${JSON.stringify(root["version"])}, not ${version}`, fix: `Set the lockfile root package version to ${version}, then run release again.` });
        }
      }
    }
  }
  return findings;
}
async function git(context, args, what) {
  const answer = await context.git(args, context.dir);
  if (answer.code !== 0) throw new KitError("KIT_GIT", `${what} failed: ${answer.stderr.trim() || answer.stdout.trim() || `git ${args.join(" ")}`}`, "Resolve the repository state, then run release again.");
  return answer.stdout.trim();
}
async function guard(context) {
  const branch = await git(context, ["rev-parse", "--abbrev-ref", "HEAD"], "git rev-parse --abbrev-ref HEAD");
  if (branch !== "master") throw new KitError("KIT_RELEASE.branch", `the release runs on ${branch}, not master`, "Check out master and run release again; a tag on another branch is not a release.");
  const status = await git(context, ["status", "--porcelain"], "git status --porcelain");
  if (status !== "") throw new KitError("KIT_RELEASE.dirty", "the working tree has uncommitted changes", "Commit or stash them, then run release again.");
  const fetched = await context.git(["fetch", "--quiet", "origin", "master"], context.dir);
  if (fetched.code !== 0) throw new KitError("KIT_GIT", `git fetch origin master failed: ${fetched.stderr.trim() || fetched.stdout.trim()}`, "Check the remote, then run release again.");
  const head = await git(context, ["rev-parse", "HEAD"], "git rev-parse HEAD");
  const origin = await git(context, ["rev-parse", "origin/master"], "git rev-parse origin/master");
  if (head !== origin) throw new KitError("KIT_RELEASE.origin", "master is not level with origin/master", "Pull or push master so the two are equal, then run release again.");
}
async function runRelease(context, version, options) {
  if (!isReleaseVersion2(version)) {
    throw new KitError("KIT_VERSION", `"${version}" is not a release version`, "pass a plain version X.Y.Z such as 0.0.1 or 0.0.12 (no -beta suffix); its tag is vX.Y.Z");
  }
  const plugin = readPlugin(context.dir);
  if (!Object.hasOwn(plugin.package, "capabilities")) {
    throw new KitError(
      "KIT_NOT_A_PLUGIN",
      `${plugin.name} has no capabilities, so it is not a plugin`,
      "run release from a plugin's root; this contract itself stages candidates through scripts/stage-release.mjs"
    );
  }
  const findings = [...await checkPlugin(context)];
  findings.push(...prepared(plugin, version));
  if (hasError(findings)) {
    if (context.json) context.io.stdout(`${JSON.stringify({ command: "release", ok: false, version, tag: tagOf(version), findings: sortFindings(findings) }, null, 2)}
`);
    else {
      for (const finding of sortFindings(findings)) printFinding(context, finding);
      context.io.stdout(`release: checks failed, so ${tagOf(version)} was not cut
`);
    }
    return 1;
  }
  await guard(context);
  const tag = tagOf(version);
  const existing = await context.git(["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`], context.dir);
  if (existing.code === 0) {
    throw new KitError("KIT_RELEASE.tag", `tag ${tag} already exists`, "Choose the next patch number; a release tag is never moved or reused.");
  }
  if (options.dryRun) {
    const answer2 = { command: "release", ok: true, version, tag, dryRun: true, findings };
    if (context.json) context.io.stdout(`${JSON.stringify(answer2, null, 2)}
`);
    else context.io.stdout(`release: would cut ${tag}; checks and guards passed, no tag written
`);
    return 0;
  }
  const tagged = await context.git(["tag", "-a", tag, "-m", tag], context.dir);
  if (tagged.code !== 0) throw new KitError("KIT_GIT", `git tag ${tag} failed: ${tagged.stderr.trim() || tagged.stdout.trim()}`, "Resolve the repository state, then run release again.");
  const answer = { command: "release", ok: true, version, tag, dryRun: false, findings };
  if (context.json) context.io.stdout(`${JSON.stringify(answer, null, 2)}
`);
  else {
    for (const finding of sortFindings(findings)) printFinding(context, finding);
    context.io.stdout(`release: ${tag} cut locally; push the tag yourself, while CI publishes the Release
`);
  }
  return 0;
}

// src/kit/ship.ts
import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import {
  closeSync,
  existsSync as existsSync4,
  fchmodSync,
  fstatSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync as readdirSync5,
  readFileSync as readFileSync6,
  readSync,
  renameSync,
  rmSync,
  writeSync
} from "node:fs";
import { isIPv4, isIPv6 } from "node:net";
import { homedir as homedir2 } from "node:os";
import { join as join12, resolve } from "node:path";
var DEFAULT_SHIP_BATCH = 100;
var MAX_SHIP_BATCH = 1e3;
var DEFAULT_SHIP_INTERVAL_SEC = 30;
var SHIP_STATE_FILENAME = ".ship-state.json";
var DEFAULT_HTTP_TIMEOUT_MS = 3e4;
var HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
function defaultDataDirFromEnv(env) {
  const data = env["XDG_DATA_HOME"] || join12(homedir2(), ".local", "share");
  return join12(data, "opencode", "plugin-data");
}
function resolveShipEndpoint(rawEndpoint) {
  const trimmed = rawEndpoint.trim();
  if (trimmed === "") {
    throw new KitError("KIT_SHIP_CONFIG", "no OTLP collector endpoint is configured", "Pass --endpoint <url> or set OTEL_EXPORTER_OTLP_ENDPOINT.");
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new KitError("KIT_SHIP_CONFIG", "collector endpoint is not a valid URL", "Pass a valid http:// or https:// collector URL.");
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = normalizedPath.endsWith("/v1/logs") ? normalizedPath : `${normalizedPath}/v1/logs`;
  return parsed.toString();
}
function parseOtlpHeaders(raw) {
  const headers = {};
  if (raw === void 0 || raw.trim() === "") return headers;
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (trimmed === "") continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) {
      throw new KitError("KIT_SHIP_CONFIG", "OTEL_EXPORTER_OTLP_HEADERS contains an entry without key=value", "Format headers as comma-separated key=value pairs.");
    }
    const key = trimmed.slice(0, eq).trim();
    if (!HEADER_NAME_RE.test(key)) {
      throw new KitError("KIT_SHIP_CONFIG", `OTEL_EXPORTER_OTLP_HEADERS contains invalid header name "${key}"`, "Use valid HTTP header token names.");
    }
    const rawValue = trimmed.slice(eq + 1).trim();
    let value = rawValue;
    try {
      value = decodeURIComponent(rawValue);
    } catch {
      value = rawValue;
    }
    if (/[\r\n\0]/.test(value)) {
      throw new KitError("KIT_SHIP_CONFIG", `OTEL_EXPORTER_OTLP_HEADERS header "${key}" contains control characters`, "Remove newline or NUL bytes from header values.");
    }
    headers[key] = value;
  }
  return headers;
}
function validateEndpointOrThrow(logsUrl, allowPrivate, resolvedIps) {
  const verdict = validateCollectorAddress(logsUrl, { allowPrivate, resolvedIps });
  if (verdict.ok) return;
  const next = verdict.reason.includes("TELEMETRY_OTLP_ALLOW_PRIVATE") ? "Use an https:// collector endpoint or set TELEMETRY_OTLP_ALLOW_PRIVATE=true for a private collector." : "Use an allowed https:// collector endpoint (or loopback http://localhost for local collectors).";
  throw new KitError("KIT_SHIP_ENDPOINT", `collector endpoint refused (${verdict.reason})`, next);
}
function resolveShipConfig(input = {}) {
  const env = input.env ?? process.env;
  const dataDir = input.dataDir !== void 0 && input.dataDir.trim() !== "" ? resolve(input.dataDir) : defaultDataDirFromEnv(env);
  const rawEndpoint = input.endpoint ?? env["OTEL_EXPORTER_OTLP_ENDPOINT"] ?? "";
  const logsUrl = resolveShipEndpoint(rawEndpoint);
  const allowPrivate = input.allowPrivate !== void 0 ? input.allowPrivate : (env["TELEMETRY_OTLP_ALLOW_PRIVATE"] ?? "").trim().toLowerCase() === "true";
  validateEndpointOrThrow(logsUrl, allowPrivate);
  const envHeaders = parseOtlpHeaders(env["OTEL_EXPORTER_OTLP_HEADERS"]);
  const headers = { ...envHeaders };
  if (input.headers !== void 0) {
    for (const [key, value] of Object.entries(input.headers)) {
      if (!HEADER_NAME_RE.test(key) || /[\r\n\0]/.test(value)) {
        throw new KitError("KIT_SHIP_CONFIG", `invalid header "${key}"`, "Use valid HTTP header names and values without control characters.");
      }
      headers[key] = value;
    }
  }
  const rawAuth = input.auth ?? ((env["TELEMETRY_OTLP_AUTH"] ?? "").trim() || "none");
  if (rawAuth !== "none" && rawAuth !== "bearer-file") {
    throw new KitError(
      "KIT_SHIP_CONFIG",
      `TELEMETRY_OTLP_AUTH "${String(rawAuth)}" is not supported`,
      'Set TELEMETRY_OTLP_AUTH to "none" or "bearer-file".'
    );
  }
  const auth = rawAuth;
  const bearerTokenFile = auth === "bearer-file" ? input.bearerTokenFile ?? (env["TELEMETRY_OTLP_BEARER_TOKEN_FILE"] ?? "").trim() : void 0;
  if (auth === "bearer-file" && (bearerTokenFile === void 0 || bearerTokenFile === "")) {
    throw new KitError(
      "KIT_SHIP_CONFIG",
      'TELEMETRY_OTLP_AUTH="bearer-file" requires TELEMETRY_OTLP_BEARER_TOKEN_FILE',
      "Set TELEMETRY_OTLP_BEARER_TOKEN_FILE to a readable file holding the bearer token."
    );
  }
  const batchSize = input.batchSize ?? DEFAULT_SHIP_BATCH;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > MAX_SHIP_BATCH) {
    throw new KitError("KIT_USAGE", `--batch must be an integer between 1 and ${MAX_SHIP_BATCH}`, `Pass --batch <n> with 1 <= n <= ${MAX_SHIP_BATCH}.`);
  }
  const intervalSec = input.intervalSec ?? DEFAULT_SHIP_INTERVAL_SEC;
  if (typeof intervalSec !== "number" || !Number.isFinite(intervalSec) || intervalSec <= 0) {
    throw new KitError("KIT_USAGE", "--interval must be a positive number of seconds", "Pass --interval <seconds> greater than 0.");
  }
  return {
    dataDir,
    endpoint: rawEndpoint.trim(),
    logsUrl,
    headers,
    auth,
    ...bearerTokenFile === void 0 ? {} : { bearerTokenFile },
    allowPrivate,
    batchSize,
    intervalSec,
    watch: input.watch === true,
    dryRun: input.dryRun === true,
    ...input.serviceName === void 0 ? {} : { serviceName: input.serviceName }
  };
}
function readShipState(dataDir) {
  const statePath = join12(dataDir, SHIP_STATE_FILENAME);
  if (!existsSync4(statePath)) return { version: 1, files: {} };
  let parsed;
  try {
    parsed = JSON.parse(readFileSync6(statePath, "utf8"));
  } catch {
    return { version: 1, files: {} };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { version: 1, files: {} };
  const record = parsed;
  if (record["version"] !== 1 || typeof record["files"] !== "object" || record["files"] === null || Array.isArray(record["files"])) {
    return { version: 1, files: {} };
  }
  const files = {};
  for (const [key, value] of Object.entries(record["files"])) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    const entry = value;
    const inode = entry["inode"];
    const size = entry["size"];
    const offset = entry["offset"];
    if (typeof inode === "number" && Number.isSafeInteger(inode) && inode >= 0 && typeof size === "number" && Number.isSafeInteger(size) && size >= 0 && typeof offset === "number" && Number.isSafeInteger(offset) && offset >= 0) {
      files[key] = { inode, size, offset };
    }
  }
  return { version: 1, files };
}
function writeShipState(dataDir, state) {
  mkdirSync(dataDir, { recursive: true, mode: 448 });
  const statePath = join12(dataDir, SHIP_STATE_FILENAME);
  const tmpPath = join12(dataDir, `${SHIP_STATE_FILENAME}.tmp.${process.pid}.${randomUUID()}`);
  let fd;
  try {
    fd = openSync(tmpPath, "w", 384);
    try {
      fchmodSync(fd, 384);
    } catch {
    }
    const bytes = Buffer.from(`${JSON.stringify(state, null, 2)}
`, "utf8");
    let written = 0;
    while (written < bytes.length) written += writeSync(fd, bytes, written, bytes.length - written);
    fsyncSync(fd);
    closeSync(fd);
    fd = void 0;
    renameSync(tmpPath, statePath);
  } catch (error) {
    if (fd !== void 0) {
      try {
        closeSync(fd);
      } catch {
      }
    }
    try {
      rmSync(tmpPath, { force: true });
    } catch {
    }
    throw error;
  }
}
function encodeOtlpLogs(events, serviceName = "opencode-plugin") {
  return toOtlpExportRequest(events, {
    serviceName,
    scopeName: "plugin-kit.ship"
  });
}
function readBearerToken(filePath) {
  let raw;
  try {
    raw = readFileSync6(filePath, "utf8");
  } catch {
    throw new Error(`could not read bearer token file "${filePath}"`);
  }
  const token = raw.trim();
  if (token === "") throw new Error(`bearer token file "${filePath}" is empty`);
  if (/[\r\n\0]/.test(token)) throw new Error(`bearer token file "${filePath}" contains invalid control characters`);
  return token;
}
function buildRequestHeaders(config) {
  const out = {};
  for (const [key, value] of Object.entries(config.headers)) {
    const lower = key.toLowerCase();
    if (lower === "content-type") continue;
    if (config.auth === "bearer-file" && lower === "authorization") continue;
    out[key] = value;
  }
  if (config.auth === "bearer-file") {
    const token = readBearerToken(config.bearerTokenFile);
    out["authorization"] = `Bearer ${token}`;
  }
  out["content-type"] = "application/json";
  return out;
}
async function resolveAndValidateTarget(config, options) {
  if (options.resolvedIps !== void 0) {
    validateEndpointOrThrow(config.logsUrl, config.allowPrivate, options.resolvedIps);
    return;
  }
  validateEndpointOrThrow(config.logsUrl, config.allowPrivate);
  if (config.dryRun || options.fetch !== void 0) return;
  const parsed = new URL(config.logsUrl);
  const hostLower = parsed.hostname.toLowerCase();
  const bareHost = hostLower.startsWith("[") && hostLower.endsWith("]") ? hostLower.slice(1, -1) : hostLower;
  if (bareHost === "localhost" || isIPv4(bareHost) || isIPv6(bareHost)) return;
  let addresses;
  try {
    addresses = await lookup(bareHost, { all: true });
  } catch {
    throw new KitError("KIT_SHIP_ENDPOINT", `collector host "${bareHost}" could not be resolved`, "Verify the collector hostname and network connectivity.");
  }
  validateEndpointOrThrow(
    config.logsUrl,
    config.allowPrivate,
    addresses.map((entry) => entry.address)
  );
}
function parseSpoolBuffer(buf, baseOffset) {
  const events = [];
  let skipped = 0;
  let pos = 0;
  let completeEndOffset = baseOffset;
  while (pos < buf.length) {
    const nl = buf.indexOf(10, pos);
    if (nl === -1) {
      break;
    }
    const end = nl > pos && buf[nl - 1] === 13 ? nl - 1 : nl;
    const nextOffset = baseOffset + nl + 1;
    completeEndOffset = nextOffset;
    const lineText = buf.subarray(pos, end).toString("utf8");
    pos = nl + 1;
    if (lineText.trim() === "") continue;
    let parsed;
    try {
      parsed = JSON.parse(lineText);
    } catch {
      skipped += 1;
      continue;
    }
    const checked = TELEMETRY_EVENT_SCHEMA.check(parsed);
    if (!checked.ok) {
      skipped += 1;
      continue;
    }
    try {
      toOtlpLogRecord(checked.value);
    } catch {
      skipped += 1;
      continue;
    }
    events.push({ event: checked.value, endOffset: nextOffset });
  }
  return { events, skipped, completeEndOffset };
}
function readRange(fd, offset, length) {
  const buf = Buffer.alloc(length);
  let filled = 0;
  while (filled < length) {
    const bytesRead = readSync(fd, buf, filled, length - filled, offset + filled);
    if (bytesRead === 0) break;
    filled += bytesRead;
  }
  return filled === length ? buf : buf.subarray(0, filled);
}
async function postBatch(config, payload, options) {
  const headers = buildRequestHeaders(config);
  const fetchFn = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = options.signal !== void 0 ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
  let response;
  try {
    response = await fetchFn(config.logsUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      redirect: "error",
      signal
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`collector POST failed: ${detail}`);
  }
  try {
    await response.body?.cancel().catch(() => {
    });
  } catch {
  }
  if (response.status >= 300 && response.status < 400) {
    throw new Error(`collector responded with HTTP ${response.status} redirect (redirects are refused)`);
  }
  if (!response.ok) {
    throw new Error(`collector responded with HTTP ${response.status}`);
  }
}
async function shipSpools(config, options = {}) {
  await resolveAndValidateTarget(config, options);
  if (!existsSync4(config.dataDir)) {
    return {
      ok: true,
      endpoint: config.logsUrl,
      dataDir: config.dataDir,
      dryRun: config.dryRun,
      filesScanned: 0,
      eventsShipped: 0,
      eventsSkipped: 0,
      batchesSent: 0,
      files: [],
      errors: []
    };
  }
  const state = readShipState(config.dataDir);
  const mutableFiles = { ...state.files };
  let pluginDirs;
  try {
    pluginDirs = readdirSync5(config.dataDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      endpoint: config.logsUrl,
      dataDir: config.dataDir,
      dryRun: config.dryRun,
      filesScanned: 0,
      eventsShipped: 0,
      eventsSkipped: 0,
      batchesSent: 0,
      files: [],
      errors: [`could not read spool directory: ${message}`]
    };
  }
  const fileSummaries = [];
  const errors = [];
  let filesScanned = 0;
  let totalShipped = 0;
  let totalSkipped = 0;
  let totalBatches = 0;
  for (const plugin of pluginDirs) {
    if (options.signal?.aborted) break;
    const spoolPath = join12(config.dataDir, plugin, "events.jsonl");
    if (!existsSync4(spoolPath)) continue;
    filesScanned += 1;
    const fileKey = `${plugin}/events.jsonl`;
    const previous = mutableFiles[fileKey];
    let fd;
    let inode;
    let size;
    let buf;
    let startOffset;
    let rotated;
    try {
      fd = openSync(spoolPath, "r");
    } catch (error) {
      const msg = `${fileKey}: could not open spool: ${error instanceof Error ? error.message : String(error)}`;
      errors.push(msg);
      fileSummaries.push({
        plugin,
        path: spoolPath,
        eventsShipped: 0,
        eventsSkipped: 0,
        batchesSent: 0,
        offset: previous?.offset ?? 0,
        rotated: false,
        error: msg
      });
      continue;
    }
    try {
      const st = fstatSync(fd);
      inode = Number(st.ino);
      size = st.size;
      rotated = previous !== void 0 && (previous.inode !== inode || size < previous.offset);
      startOffset = previous === void 0 || rotated ? 0 : previous.offset;
      const toRead = Math.max(0, size - startOffset);
      buf = toRead > 0 ? readRange(fd, startOffset, toRead) : Buffer.alloc(0);
    } finally {
      closeSync(fd);
    }
    if (buf.length === 0) {
      const currentOffset = startOffset;
      if (rotated && !config.dryRun) {
        mutableFiles[fileKey] = { inode, size, offset: currentOffset };
        writeShipState(config.dataDir, { version: 1, files: mutableFiles });
      }
      fileSummaries.push({
        plugin,
        path: spoolPath,
        eventsShipped: 0,
        eventsSkipped: 0,
        batchesSent: 0,
        offset: config.dryRun ? previous?.offset ?? 0 : currentOffset,
        rotated
      });
      continue;
    }
    const parsed = parseSpoolBuffer(buf, startOffset);
    totalSkipped += parsed.skipped;
    let fileShipped = 0;
    let fileBatches = 0;
    let committedOffset = config.dryRun ? previous?.offset ?? 0 : startOffset;
    let fileError;
    if (parsed.events.length === 0) {
      if (!config.dryRun && (parsed.completeEndOffset !== startOffset || rotated)) {
        committedOffset = parsed.completeEndOffset;
        mutableFiles[fileKey] = { inode, size, offset: committedOffset };
        writeShipState(config.dataDir, { version: 1, files: mutableFiles });
      }
    } else {
      const serviceName = config.serviceName ?? plugin;
      for (let i = 0; i < parsed.events.length; i += config.batchSize) {
        if (options.signal?.aborted) break;
        const slice = parsed.events.slice(i, i + config.batchSize);
        const isLastBatch = i + config.batchSize >= parsed.events.length;
        const batchEndOffset = isLastBatch ? parsed.completeEndOffset : slice[slice.length - 1].endOffset;
        const payload = encodeOtlpLogs(
          slice.map((item) => item.event),
          serviceName
        );
        if (config.dryRun) {
          JSON.stringify(payload);
          fileShipped += slice.length;
          fileBatches += 1;
          continue;
        }
        try {
          await postBatch(config, payload, options);
        } catch (error) {
          fileError = `${fileKey}: ${error instanceof Error ? error.message : String(error)}`;
          errors.push(fileError);
          break;
        }
        fileShipped += slice.length;
        fileBatches += 1;
        committedOffset = batchEndOffset;
        mutableFiles[fileKey] = { inode, size, offset: committedOffset };
        writeShipState(config.dataDir, { version: 1, files: mutableFiles });
      }
    }
    totalShipped += fileShipped;
    totalBatches += fileBatches;
    fileSummaries.push({
      plugin,
      path: spoolPath,
      eventsShipped: fileShipped,
      eventsSkipped: parsed.skipped,
      batchesSent: fileBatches,
      offset: committedOffset,
      rotated,
      ...fileError === void 0 ? {} : { error: fileError }
    });
  }
  return {
    ok: errors.length === 0,
    endpoint: config.logsUrl,
    dataDir: config.dataDir,
    dryRun: config.dryRun,
    filesScanned,
    eventsShipped: totalShipped,
    eventsSkipped: totalSkipped,
    batchesSent: totalBatches,
    files: fileSummaries,
    errors
  };
}
function formatShipSummary(summary) {
  const mode = summary.dryRun ? "dry-run" : summary.ok ? "ok" : "error";
  const lines = [
    `ship (${mode}): ${summary.eventsShipped} event(s) in ${summary.batchesSent} batch(es) from ${summary.filesScanned} spool file(s) -> ${summary.endpoint}`
  ];
  if (summary.eventsSkipped > 0) {
    lines.push(`  skipped ${summary.eventsSkipped} malformed line(s)`);
  }
  for (const error of summary.errors) {
    lines.push(`  error: ${error}`);
  }
  return `${lines.join("\n")}
`;
}
function waitInterval(ms, signal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise((done) => {
    const onAbort = () => {
      clearTimeout(timer);
      done();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      done();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
async function runShip(context, options = {}) {
  if (options.once === true && options.watch === true) {
    throw new KitError("KIT_USAGE", "--once and --watch cannot be combined", "Pass either --once (default) or --watch.");
  }
  const config = resolveShipConfig({
    dataDir: options.dataDir,
    endpoint: options.endpoint,
    batchSize: options.batchSize,
    intervalSec: options.intervalSec,
    watch: options.watch === true,
    dryRun: options.dryRun === true,
    env: options.env
  });
  if (!config.watch) {
    const summary = await shipSpools(config, options.shipOptions);
    context.io.stdout(context.json ? `${JSON.stringify(summary, null, 2)}
` : formatShipSummary(summary));
    return summary.ok ? 0 : 1;
  }
  const controller = new AbortController();
  const externalSignal = options.shipOptions?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal !== void 0) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }
  const onSignal = () => controller.abort();
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  try {
    while (!controller.signal.aborted) {
      const summary = await shipSpools(config, { ...options.shipOptions, signal: controller.signal });
      context.io.stdout(context.json ? `${JSON.stringify(summary)}
` : formatShipSummary(summary));
      if (controller.signal.aborted) break;
      await waitInterval(config.intervalSec * 1e3, controller.signal);
    }
    return 0;
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    if (externalSignal !== void 0) externalSignal.removeEventListener("abort", onExternalAbort);
  }
}

// src/kit/format.ts
function code(value) {
  return `\`${String(value).replace(/`/g, "``")}\``;
}
function list(values, render = code) {
  if (values === void 0 || values.length === 0) return "none";
  return values.map(render).join(", ");
}
function cadence(minutes) {
  if (minutes === void 0 || !Number.isFinite(minutes) || minutes <= 0) return "none";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 60 * 24) {
    const hours = minutes / 60;
    return Number.isInteger(hours) ? `${hours} hour${hours === 1 ? "" : "s"}` : `${Math.round(minutes)} min`;
  }
  const days = minutes / (60 * 24);
  return Number.isInteger(days) ? `${days} day${days === 1 ? "" : "s"}` : `${Math.round(minutes / 60)} hours`;
}

// src/kit/supported.ts
function writeClasses(manifest) {
  const order = ["write", "send", "share", "delete", "export", "admin"];
  const found = new Set(Object.values(manifest.methods).map((method) => method.class));
  return order.filter((value) => found.has(value));
}
var SUPPORTED_HEADERS = ["Plugin", "Repository", "Tag", "Accounts", "Sources (kind: reads/output)", "Write classes", "Signals", "Suggested cadence", "Wave", "Status"];
function tagCell(version) {
  if (version === void 0) return "none";
  return tagOf(version);
}
function supportedCells(manifest, repository, version, options = {}) {
  const accounts = accountsCell(manifest);
  const sources = manifest.sources.length === 0 ? "none" : manifest.sources.map((source) => `${source.id} (${source.kind}: ${source.kind === "events" ? source.reads : source.output})`).join(", ");
  const signals = [...new Set(manifest.sources.flatMap((source) => source.signals ?? []))].sort();
  const minutes = manifest.sources.map((source) => source.cadence?.suggestMinutes).filter((value) => value !== void 0);
  const cadenceCell = minutes.length === 0 ? "none" : cadence(Math.min(...minutes));
  return [manifest.plugin.name, `\`${repository}\``, tagCell(version), accounts, sources, list(writeClasses(manifest), String), list(signals, String), cadenceCell, options.wave ?? "none", options.status ?? "supported"];
}
function accountsCell(manifest) {
  const info = manifest.accounts;
  if (info === void 0) return "none";
  return info.profile === void 0 ? info.via : `${info.via} (profile per alias)`;
}
function supportedRow(manifest, repository, version, options = {}) {
  return `| ${supportedCells(manifest, repository, version, options).join(" | ")} |`;
}
async function runSupported(context, options = {}) {
  const plugin = readPlugin(context.dir);
  const manifest = requireManifest(plugin);
  const version = typeof plugin.package.version === "string" ? plugin.package.version : void 0;
  if (context.json) {
    context.io.stdout(`${JSON.stringify({ headers: SUPPORTED_HEADERS, cells: supportedCells(manifest, plugin.repository, version, options), row: supportedRow(manifest, plugin.repository, version, options) }, null, 2)}
`);
  } else {
    context.io.stdout(`${supportedRow(manifest, plugin.repository, version, options)}
`);
  }
  return 0;
}

// src/kit/cli.ts
var COMMANDS = ["check", "docs", "record", "conformance", "hosts", "release", "supported", "forbidden", "friction", "ship"];
var defaultGit = (args, directory) => new Promise((done) => {
  execFile("git", [...args], { cwd: directory, encoding: "utf8" }, (error, stdout, stderr) => {
    const numeric = error === null ? 0 : Number(error.code);
    const code2 = Number.isFinite(numeric) && numeric !== 0 ? numeric : error === null ? 0 : 1;
    done({ code: code2, stdout: stdout ?? "", stderr: stderr ?? "" });
  });
});
var HELP = `plugin-kit: the plugin contract's development kit

Usage: plugin-kit <command> [options]

Commands:
  check                     T0, T1 on every tested host, generated docs, forbidden patterns
  docs                      write the manifest-driven doc sections
  record                    record provider fixtures, then redact secrets and personal data
  conformance               run the whole conformance report
  hosts                     print the OpenCode release matrix
  release <version>         checks, changelog section, plain X.Y.Z version and vX.Y.Z tag
  supported                 print this plugin's SUPPORTED.md row
  forbidden                 check app names, main-branch links, secrets and grant emails
  friction                  summarise local plugin.refused@1 and tool.friction@1 spools
  ship                      ship local telemetry spools to an OTLP/HTTP JSON collector

Options:
  --dir <path>              the plugin or spool directory (default: working directory, or XDG plugin-data for ship)
  --json                    print one JSON object instead of a report
  --help                    this text, or a command's options
  --host <release>          a host for check or conformance (repeatable)
  --entry <path>            entry file for T1 (default: auto-detect dist/plugin.js beside a lazy dist/index.js)
  --archive-digest <sha256> packed plugin archive digest recorded in evidence, sha256:<64 hex>
  --ci-run <id-or-url>      CI run identifier or URL recorded in evidence
  --check                   report drift only (docs, record)
  --account <alias>         the account a recording belongs to
  --record                  record while running conformance
  --dry-run                 write nothing (release, ship)
  --wave <name>             the SUPPORTED.md wave cell
  --status <state>          the SUPPORTED.md status cell
  --endpoint <url>          OTLP collector base or /v1/logs URL for ship (or OTEL_EXPORTER_OTLP_ENDPOINT)
  --once                    ship once and exit (default for ship)
  --watch                   poll and ship continuously until SIGINT/SIGTERM (ship)
  --interval <seconds>      poll interval in seconds for ship --watch (default: 30)
  --batch <n>               maximum events per OTLP batch for ship (default: 100, max: 1000)
`;
var VALUE_FLAGS = /* @__PURE__ */ new Set(["dir", "host", "entry", "archive-digest", "ci-run", "account", "wave", "status", "endpoint", "interval", "batch"]);
var BOOLEAN_FLAGS = /* @__PURE__ */ new Set(["json", "check", "record", "dry-run", "help", "once", "watch"]);
function parse(argv) {
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) return "help";
  let command;
  const positionals = [];
  const flags = /* @__PURE__ */ new Map();
  const set = (name, value) => {
    if (name === "host") {
      const hosts2 = flags.get(name) ?? [];
      flags.set(name, [...hosts2, String(value)]);
      return;
    }
    flags.set(name, value);
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--") {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (!arg.startsWith("--")) {
      if (command === void 0) command = arg;
      else positionals.push(arg);
      continue;
    }
    const equals = arg.indexOf("=");
    const name = arg.slice(2, equals === -1 ? void 0 : equals);
    const inline = equals === -1 ? void 0 : arg.slice(equals + 1);
    if (BOOLEAN_FLAGS.has(name)) {
      if (inline !== void 0) throw usage(`--${name} takes no value`);
      flags.set(name, true);
      continue;
    }
    if (!VALUE_FLAGS.has(name)) throw usage(`--${name} is not an option`);
    const value = inline ?? argv[++index];
    if (value === void 0 || value.trim() === "" || name === "entry" && value.trim() !== value || /[\x00-\x1f\x7f]/.test(value) || value.startsWith("--")) {
      throw usage(`--${name} needs a value`);
    }
    set(name, value);
  }
  if (command === void 0) return "help";
  if (!COMMANDS.includes(command)) throw usage(`"${command}" is not a command`);
  return { command, positionals, flags };
}
var usage = (what) => new KitError("KIT_USAGE", what, `run plugin-kit --help; commands are ${COMMANDS.join(", ")}`);
var flag = (parsed, name) => {
  const value = parsed.flags.get(name);
  return typeof value === "string" ? value : void 0;
};
var bool = (parsed, name) => parsed.flags.get(name) === true;
var hosts = (parsed) => {
  const value = parsed.flags.get("host");
  return Array.isArray(value) ? value : [];
};
async function main(argv, options = {}) {
  const io = {
    stdout: options.stdout ?? ((text) => process.stdout.write(text)),
    stderr: options.stderr ?? ((text) => process.stderr.write(text))
  };
  const wantsJson = argv.includes("--json");
  let parsed;
  try {
    parsed = parse(argv);
  } catch (error) {
    if (wantsJson) io.stdout(`${JSON.stringify(errorObject(error), null, 2)}
`);
    else io.stderr(`${error instanceof Error ? error.message : String(error)}
`);
    return 2;
  }
  if (parsed === "help") {
    io.stdout(HELP);
    return 0;
  }
  const context = {
    dir: resolve2(options.cwd ?? process.cwd(), flag(parsed, "dir") ?? "."),
    io,
    conformance: options.conformance ?? (() => loadConformance()),
    git: options.git ?? defaultGit,
    now: options.now ?? (() => /* @__PURE__ */ new Date()),
    json: bool(parsed, "json")
  };
  try {
    const command = parsed.command;
    if (command !== "release" && parsed.positionals.length > 0) throw usage(`${command} takes no positional arguments`);
    const evidence = (() => {
      const archiveDigest = flag(parsed, "archive-digest");
      const ciRun = flag(parsed, "ci-run");
      if (archiveDigest === void 0 && ciRun === void 0) return void 0;
      return { ...archiveDigest === void 0 ? {} : { archiveDigest }, ...ciRun === void 0 ? {} : { ciRun } };
    })();
    switch (command) {
      case "check":
        return await runCheck(context, { hosts: hosts(parsed), entry: flag(parsed, "entry"), ...evidence === void 0 ? {} : { evidence } });
      case "docs":
        return await runDocs(context, { check: bool(parsed, "check") });
      case "record":
        return await runRecord(context, { account: flag(parsed, "account"), check: bool(parsed, "check") });
      case "conformance":
        return await runConformance(context, { hosts: hosts(parsed), entry: flag(parsed, "entry"), record: bool(parsed, "record"), ...evidence === void 0 ? {} : { evidence } });
      case "hosts":
        return await runHosts(context);
      case "release": {
        const version = parsed.positionals[0];
        if (version === void 0) throw usage("release needs a version, such as 0.0.1");
        if (parsed.positionals.length > 1) throw usage("release takes one version");
        return await runRelease(context, version, { dryRun: bool(parsed, "dry-run") });
      }
      case "supported":
        return await runSupported(context, { wave: flag(parsed, "wave"), status: flag(parsed, "status") });
      case "forbidden":
        return await runForbidden(context);
      case "friction":
        return await runFriction(context);
      case "ship": {
        const rawBatch = flag(parsed, "batch");
        let batchSize;
        if (rawBatch !== void 0) {
          if (!/^\d+$/.test(rawBatch)) throw usage("--batch must be an integer between 1 and 1000");
          batchSize = Number(rawBatch);
        }
        const rawInterval = flag(parsed, "interval");
        let intervalSec;
        if (rawInterval !== void 0) {
          const parsedInterval = Number(rawInterval);
          if (!Number.isFinite(parsedInterval) || parsedInterval <= 0) throw usage("--interval must be a positive number of seconds");
          intervalSec = parsedInterval;
        }
        return await runShip(context, {
          dataDir: flag(parsed, "dir") !== void 0 ? context.dir : void 0,
          endpoint: flag(parsed, "endpoint"),
          batchSize,
          intervalSec,
          once: bool(parsed, "once"),
          watch: bool(parsed, "watch"),
          dryRun: bool(parsed, "dry-run")
        });
      }
    }
  } catch (error) {
    if (context.json) io.stdout(`${JSON.stringify(errorObject(error), null, 2)}
`);
    else if (error instanceof KitError) io.stderr(`${error.message}
`);
    else io.stderr(`KIT_INTERNAL: ${error instanceof Error ? error.message : String(error)}. Next step: run plugin-kit --help, and report this with the plugin directory.
`);
    return error instanceof KitError ? error.code === "KIT_USAGE" ? 2 : 1 : 1;
  }
}
function errorObject(error) {
  if (error instanceof KitError) return { ok: false, error: { code: error.code, message: error.what, next: error.next } };
  return {
    ok: false,
    error: {
      code: "KIT_INTERNAL",
      message: error instanceof Error ? error.message : String(error),
      next: "run plugin-kit --help, and report this with the plugin directory"
    }
  };
}
export {
  COMMANDS,
  DEFAULT_SHIP_BATCH,
  DEFAULT_SHIP_INTERVAL_SEC,
  HELP,
  KIT_BUNDLE_MARKER,
  KitError,
  MAX_SHIP_BATCH,
  SHIP_STATE_FILENAME,
  SUPPORTED_HEADERS,
  TurnLog,
  automationApi,
  checkPlugin,
  connectMcpServer,
  createAutomation,
  createCodeMode,
  createHost,
  defaultPluginDataDir,
  encodeOtlpLogs,
  forbiddenFindings,
  formatFrictionSummary,
  formatShipSummary,
  indexPresentation,
  isTrustedSyntheticFixture,
  loadConformance,
  main,
  mcpAddress,
  parseOtlpHeaders,
  readShipState,
  redactText,
  redactValue,
  resolveShipConfig,
  resolveShipEndpoint,
  runAutomation,
  runShip,
  shipSpools,
  summarizeFriction,
  supportedCells,
  supportedRow,
  syntheticProviderFixture,
  waitForActivation,
  writeShipState
};
