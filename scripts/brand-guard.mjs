#!/usr/bin/env node
/**
 * plugin-contract's brand guard (principles#169, plugin-contract#168): plugin-contract is a
 * standalone brand-neutral contract, so its runtime code names no product brand.
 *
 * Every tracked runtime file is read with its comments dropped, and each brand
 * token it carries in its path or comment-stripped text must be named for that
 * file in `scripts/brand-allowlist.json` under a group with `removeIn`.
 *
 *   node scripts/brand-guard.mjs              scan the tree
 *   node scripts/brand-guard.mjs --self-test  prove planted names, paths and stale
 *                                             allowlist entries fail while clean files pass
 *   node scripts/brand-guard.mjs --json       print findings and problems as JSON
 *
 * Brand words are assembled from fragments so this file holds none itself.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ALLOWLIST = "scripts/brand-allowlist.json";

/** Product brands assembled from fragments so this guard carries none literally. */
export const BRANDS = [
  ["jel", "ly"],
  ["to", "qan"],
].map((parts) => parts.join(""));

const TOKEN = new RegExp(`(?:${BRANDS.join("|")})[-\\w.+]*`, "giu");
const TOKEN_WHOLE = new RegExp(`^(?:${BRANDS.join("|")})[-\\w.+]*$`, "iu");
const VERSION = /^\d+\.\d+\.\d+$/u;

const RUNTIME_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs|rs|go|py|sql|html|sh|ya?ml|json|toml|tf)$/u;
const OUTSIDE = new Set([
  "test",
  "tests",
  "fixtures",
  "docs",
  "evals",
  "scripts",
  "bench",
  ".github",
  "node_modules",
  "stub",
  "vendor",
  "references",
  "dist",
  "build",
  "site",
  "coverage",
]);
const HISTORY =
  /(?:^|\/)(?:CHANGELOG[^/]*|package-lock\.json|bun\.lockb?|pnpm-lock\.ya?ml|npm-shrinkwrap\.json|yarn\.lock)$/u;
const TEST_FILE =
  /(?:^|\/)(?:[^/]*[._-](?:test|spec)\.[^/]+|[^/]*_test\.[^/]+|test_[^/]*\.py|[^/]*_test\.py|__tests__|__fixtures__|__mocks__)(?:\/|$)/u;

const LEXERS = {
  script: new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"]),
  rust: new Set([".rs"]),
  go: new Set([".go"]),
  sql: new Set([".sql"]),
  python: new Set([".py"]),
  hash: new Set([".yml", ".yaml", ".sh", ".bash", ".zsh", ".toml", ".tf", ".tfvars", ".conf", ".ini", ".env"]),
  html: new Set([".html", ".htm"]),
};

const REGEX_BEFORE = new Set("([{,;:=!?&|+-*%^~<>");
const REGEX_WORDS = new Set([
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "case",
  "do",
  "else",
  "yield",
  "await",
]);
const RUST_RAW_STRING = /(?:b|c)?r(#*)"/uy;
const RUST_CHAR_LITERAL = /'(?:\\.|[^\\'])'/uy;
const PYTHON_STRING = /[rRbBuUfF]{0,2}("""|'''|"|')/uy;

const isWord = (char) => char !== undefined && /[\w$]/u.test(char);
const isAlnum = (char) => char !== undefined && /[0-9A-Za-z]/u.test(char);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function suffixOf(file) {
  const name = file.slice(file.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? name.slice(dot).toLowerCase() : "";
}

export function lexerKind(file) {
  const ext = suffixOf(file);
  for (const [kind, suffixes] of Object.entries(LEXERS)) {
    if (suffixes.has(ext)) return kind;
  }
  return "plain";
}

export function isRuntimeFile(file) {
  return (
    RUNTIME_EXT.test(file) &&
    !file.split("/").some((part) => OUTSIDE.has(part)) &&
    !HISTORY.test(file) &&
    !TEST_FILE.test(file)
  );
}

export function trackedFiles(root = ROOT) {
  return execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\0")
    .filter((file) => file !== "" && statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile())
    .sort();
}

export function runtimeFiles(root = ROOT) {
  return trackedFiles(root).filter(isRuntimeFile);
}

function stripScript(text, jsx = false) {
  const out = [];
  let index = 0;
  let lastChar = "";
  let lastWord = "";
  const templates = [];
  while (index < text.length) {
    const char = text[index];
    const next = text[index + 1] ?? "";
    if (templates.length > 0 && templates[templates.length - 1] === "template") {
      out.push(char);
      index += 1;
      if (char === "\\" && index < text.length) {
        out.push(text[index]);
        index += 1;
        continue;
      }
      if (char === "`") {
        templates.pop();
        lastChar = "`";
        lastWord = "";
      } else if (char === "$" && next === "{") {
        out.push(next);
        index += 1;
        templates.push("interpolation");
        lastChar = "{";
        lastWord = "";
      }
      continue;
    }
    if (char === "/" && next === "/") {
      while (index < text.length && text[index] !== "\n") index += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      index += 2;
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) index += 1;
      index += 2;
      continue;
    }
    if (char === "`") {
      out.push(char);
      index += 1;
      templates.push("template");
      continue;
    }
    if (char === '"' || char === "'") {
      if (char === "'" && index > 0 && (isAlnum(text[index - 1]) || text[index - 1] === "_")) {
        out.push(char);
        index += 1;
        continue;
      }
      index += 1;
      out.push(char);
      while (index < text.length) {
        const inner = text[index];
        out.push(inner);
        if (inner === "\\") {
          if (index + 1 < text.length) out.push(text[index + 1]);
          index += 2;
          continue;
        }
        index += 1;
        if (inner === char) break;
      }
      lastChar = char;
      lastWord = "";
      continue;
    }
    if (char === "/" && (lastChar === "" || REGEX_BEFORE.has(lastChar) || REGEX_WORDS.has(lastWord))) {
      out.push(char);
      index += 1;
      let inClass = false;
      while (index < text.length) {
        const inner = text[index];
        out.push(inner);
        index += 1;
        if (inner === "\\") {
          if (index < text.length) {
            out.push(text[index]);
            index += 1;
          }
          continue;
        }
        if (inner === "[") {
          inClass = true;
        } else if (inner === "]") {
          inClass = false;
        } else if (inner === "/" && !inClass) {
          while (index < text.length && /[A-Za-z]/u.test(text[index])) {
            out.push(text[index]);
            index += 1;
          }
          break;
        } else if (inner === "\n") {
          break;
        }
      }
      lastChar = "/";
      lastWord = "";
      continue;
    }
    if (jsx && char === "<" && next === "/") {
      while (index < text.length && text[index] !== ">" && text[index] !== "\n") {
        out.push(text[index]);
        index += 1;
      }
      if (index < text.length && text[index] === ">") {
        out.push(">");
        index += 1;
      }
      lastChar = ">";
      lastWord = "";
      continue;
    }
    out.push(char);
    if (isWord(char)) {
      lastWord = isWord(lastChar) ? lastWord + char : char;
      lastChar = char;
    } else if (!/\s/u.test(char)) {
      lastChar = char;
      lastWord = "";
    }
    if (templates.length > 0) {
      const top = templates[templates.length - 1];
      if (top === "interpolation" || top === "brace") {
        if (char === "{") templates.push("brace");
        else if (char === "}" && templates.length > 1) templates.pop();
      }
    }
    index += 1;
  }
  return out.join("");
}

function stripRust(text) {
  const out = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    const next = text[index + 1] ?? "";
    if (char === "/" && next === "/") {
      while (index < text.length && text[index] !== "\n") index += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      let depth = 1;
      index += 2;
      while (index < text.length && depth > 0) {
        if (text[index] === "/" && text[index + 1] === "*") {
          depth += 1;
          index += 2;
        } else if (text[index] === "*" && text[index + 1] === "/") {
          depth -= 1;
          index += 2;
        } else {
          index += 1;
        }
      }
      continue;
    }
    RUST_RAW_STRING.lastIndex = index;
    const raw = RUST_RAW_STRING.exec(text);
    if (raw !== null) {
      out.push(raw[0]);
      index += raw[0].length;
      const closer = `"${raw[1]}`;
      const found = text.indexOf(closer, index);
      if (found === -1) {
        out.push(text.slice(index));
        index = text.length;
      } else {
        out.push(text.slice(index, found + closer.length));
        index = found + closer.length;
      }
      continue;
    }
    if (char === '"') {
      out.push(char);
      index += 1;
      while (index < text.length) {
        const inner = text[index];
        out.push(inner);
        if (inner === "\\") {
          if (index + 1 < text.length) out.push(text[index + 1]);
          index += 2;
          continue;
        }
        index += 1;
        if (inner === '"') break;
      }
      continue;
    }
    if (char === "'") {
      RUST_CHAR_LITERAL.lastIndex = index;
      const literal = RUST_CHAR_LITERAL.exec(text);
      out.push(literal === null ? char : literal[0]);
      index += literal === null ? 1 : literal[0].length;
      continue;
    }
    out.push(char);
    index += 1;
  }
  return out.join("");
}

function stripCLike(text, lineComment) {
  const out = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (text.startsWith(lineComment, index)) {
      while (index < text.length && text[index] !== "\n") index += 1;
      continue;
    }
    if (char === "/" && text[index + 1] === "*") {
      index += 2;
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) index += 1;
      index += 2;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      out.push(char);
      index += 1;
      while (index < text.length) {
        const inner = text[index];
        out.push(inner);
        if (inner === "\\" && char !== "`") {
          if (index + 1 < text.length) out.push(text[index + 1]);
          index += 2;
          continue;
        }
        index += 1;
        if (inner === char) break;
      }
      continue;
    }
    out.push(char);
    index += 1;
  }
  return out.join("");
}

function stripPython(text) {
  const out = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === "#") {
      while (index < text.length && text[index] !== "\n") index += 1;
      continue;
    }
    PYTHON_STRING.lastIndex = index;
    const opener = PYTHON_STRING.exec(text);
    if (opener !== null) {
      const quote = opener[1];
      const start = index;
      index += opener[0].length;
      while (index < text.length) {
        if (text[index] === "\\") {
          index += 2;
          continue;
        }
        if (text.startsWith(quote, index)) {
          index += quote.length;
          break;
        }
        if (quote.length === 1 && text[index] === "\n") {
          index += 1;
          break;
        }
        index += 1;
      }
      out.push(text.slice(start, index));
      continue;
    }
    out.push(char);
    index += 1;
  }
  return out.join("");
}

function stripHash(text) {
  const out = [];
  for (const line of text.split(/(?<=\n)/u)) {
    let cut = line.length;
    let quote = null;
    let index = 0;
    while (index < line.length) {
      const char = line[index];
      if (quote !== null) {
        if (char === "\\" && quote === '"') {
          index += 2;
          continue;
        }
        if (char === quote) quote = null;
        index += 1;
        continue;
      }
      if (char === "'" || char === '"') {
        const before = line.slice(0, index).trimEnd();
        const previous = line[index - 1];
        const opens =
          before === "" ||
          ":,[{(-=".includes(before[before.length - 1]) ||
          (previous !== undefined && /\s/u.test(previous));
        if (opens) quote = char;
        index += 1;
        continue;
      }
      if (char === "#") {
        const before = line.slice(0, index);
        const after = line[index + 1];
        if (before.trim() === "" || " \t:-".includes(before[before.length - 1]) || after === undefined) {
          cut = index;
          break;
        }
      }
      index += 1;
    }
    out.push(line.slice(0, cut).trimEnd() + (line.endsWith("\n") ? "\n" : ""));
  }
  return out.join("");
}

export function withoutComments(file, text) {
  const normalized = text.replace(/\r\n?/gu, "\n");
  switch (lexerKind(file)) {
    case "html":
      return normalized.replace(/<!--[\s\S]*?-->/gu, " ");
    case "script":
      return stripScript(normalized, file.endsWith(".jsx") || file.endsWith(".tsx"));
    case "rust":
      return stripRust(normalized);
    case "go":
      return stripCLike(normalized, "//");
    case "sql":
      return stripCLike(normalized, "--");
    case "python":
      return stripPython(normalized);
    case "hash":
      return stripHash(normalized);
    default:
      return normalized;
  }
}

export function namesIn(file, text) {
  const inPath = new Set(Array.from(file.matchAll(TOKEN), (m) => m[0].toLowerCase()));
  const inCode = new Set(Array.from(withoutComments(file, text).matchAll(TOKEN), (m) => m[0].toLowerCase()));
  return { inPath, inCode, all: new Set([...inPath, ...inCode]) };
}

export function parseAllowlist(text) {
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    return { document: null, allowed: new Map(), removals: {}, problems: [`${ALLOWLIST}: not JSON`] };
  }
  if (!isPlainObject(document)) {
    return { document: null, allowed: new Map(), removals: {}, problems: [`${ALLOWLIST}: not a JSON object`] };
  }
  const removals = document.removeIn === undefined ? {} : document.removeIn;
  const groups = document.allowed === undefined ? {} : document.allowed;
  const problems = [];
  if (!isPlainObject(removals)) {
    problems.push(`${ALLOWLIST}: \`removeIn\` is not an object`);
  }
  if (!isPlainObject(groups)) {
    problems.push(`${ALLOWLIST}: \`allowed\` is not an object`);
  }
  const allowed = new Map();
  if (isPlainObject(removals)) {
    for (const [task, when] of Object.entries(removals)) {
      if (typeof when !== "string" || when.trim() === "") {
        problems.push(`${ALLOWLIST}: \`${task}\` has an empty \`removeIn\``);
      }
    }
  }
  if (isPlainObject(groups)) {
    for (const [task, files] of Object.entries(groups)) {
      if (!isPlainObject(removals) || typeof removals[task] !== "string" || removals[task].trim() === "") {
        problems.push(`${ALLOWLIST}: \`${task}\` has no \`removeIn\`, so its names never leave`);
      }
      if (!isPlainObject(files)) {
        problems.push(`${ALLOWLIST}: \`${task}\` is not an object`);
        continue;
      }
      for (const [file, names] of Object.entries(files)) {
        if (!Array.isArray(names) || names.some((name) => typeof name !== "string" || !TOKEN_WHOLE.test(name))) {
          problems.push(`${ALLOWLIST}: \`${file}\` in \`${task}\` holds a name that is not a brand token`);
          continue;
        }
        const known = allowed.get(file) ?? new Set();
        for (const name of names) known.add(name.toLowerCase());
        allowed.set(file, known);
      }
    }
  }
  return {
    document,
    allowed,
    removals: isPlainObject(removals) ? removals : {},
    problems,
  };
}

export function shippedGroups(removals, tags, packageVersion = null) {
  const problems = [];
  const candidates = [...tags];
  if (typeof packageVersion === "string" && VERSION.test(packageVersion)) {
    candidates.push(`v${packageVersion}`);
  }
  const shipped = candidates
    .map((tag) => tag.replace(/^v/u, ""))
    .filter((tag) => VERSION.test(tag))
    .map((tag) => tag.split(".").map(Number))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const latest = shipped[shipped.length - 1];
  if (latest === undefined) return problems;
  for (const [group, removal] of Object.entries(removals)) {
    if (typeof removal !== "string" || !VERSION.test(removal)) continue;
    const at = removal.split(".").map(Number);
    const reached =
      at[0] < latest[0] ||
      (at[0] === latest[0] && (at[1] < latest[1] || (at[1] === latest[1] && at[2] <= latest[2])));
    if (reached) {
      problems.push(
        `${ALLOWLIST}: \`${group}\` is removed in ${removal}, which is already released (the tree is at v${latest.join(".")})`,
      );
    }
  }
  return problems;
}

export function brandFindings(files, allowed, read, allTracked = files) {
  const trackedSet = new Set(allTracked);
  const written = new Map();
  const findings = [];

  for (const file of files) {
    const { inCode, all } = namesIn(file, read(file));
    written.set(file, all);
    const permitted = allowed.get(file) ?? new Set();
    for (const name of [...all].sort()) {
      if (permitted.has(name)) continue;
      const where = inCode.has(name) ? "its runtime code" : "its path";
      findings.push({
        file,
        name,
        reason: `a product name this repository carries in ${where}`,
      });
    }
  }

  for (const file of [...allowed.keys()].sort()) {
    const permitted = [...allowed.get(file)].sort();
    if (!trackedSet.has(file)) {
      findings.push({
        file: ALLOWLIST,
        name: file,
        reason: `\`${file}\` is named, but the tree has no such file`,
      });
      continue;
    }
    const actual = written.get(file);
    if (actual === undefined) {
      for (const name of permitted) {
        findings.push({
          file: ALLOWLIST,
          name,
          reason: `\`${file}\` is not a runtime file, so allowing \`${name}\` is stale`,
        });
      }
      continue;
    }
    for (const name of permitted) {
      if (!actual.has(name)) {
        findings.push({
          file: ALLOWLIST,
          name,
          reason: `\`${file}\` allows \`${name}\`, which the file no longer writes`,
        });
      }
    }
  }
  return findings;
}

function releaseTags(root = ROOT) {
  try {
    return execFileSync("git", ["tag", "--list", "v*"], { cwd: root, encoding: "utf8" })
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function readPackageVersion(allTracked, read) {
  if (!allTracked.includes("package.json")) return null;
  try {
    const parsed = JSON.parse(read("package.json"));
    return isPlainObject(parsed) && typeof parsed.version === "string" ? parsed.version : null;
  } catch {
    return null;
  }
}

export function check(root = ROOT, options = {}) {
  const allTracked = options.tracked ?? trackedFiles(root);
  const files = options.files ?? allTracked.filter(isRuntimeFile).sort();
  const tags = options.tags ?? releaseTags(root);
  const read = options.read ?? ((file) => readFileSync(path.join(root, file), "utf8"));
  const packageVersion = options.packageVersion ?? readPackageVersion(allTracked, read);

  let allowText;
  try {
    allowText = read(ALLOWLIST);
  } catch {
    return {
      files: files.length,
      findings: [],
      problems: [`${ALLOWLIST}: none, so the brand guard has no allowlist`],
    };
  }
  const { allowed, removals, problems } = parseAllowlist(allowText);
  const shipped = shippedGroups(removals, tags, packageVersion);
  const findings = brandFindings(files, allowed, read, allTracked);
  return {
    files: files.length,
    findings,
    problems: [...problems, ...shipped],
  };
}

function plant(root, file, content) {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
}

export function selfTest() {
  const scratch = mkdtempSync(path.join(tmpdir(), "plugin-contract-brand-guard-"));
  const first = BRANDS[0];
  const second = BRANDS[1];
  const checks = [];
  const assertCase = (label, ok, detail = "") => {
    checks.push({ label, ok, detail });
  };

  try {
    const cleanTs = "src/clean.ts";
    const cleanPkg = "package.json";
    const cleanYml = "compose.yml";
    const docsFile = "docs/guide.md";

    plant(
      scratch,
      cleanTs,
      [
        `// Comment mentioning ${first} and ${second} is stripped.`,
        `/* Block comment mentioning ${first} and ${second} is stripped too. */`,
        `export const PATTERN = /^neutral\\/ok$/i;`,
        `export function buildMessage(value: string): string {`,
        `  return \`It's clean: \${value}\`;`,
        `}`,
      ].join("\n") + "\n",
    );
    plant(
      scratch,
      cleanPkg,
      JSON.stringify({ name: "@we-the-rebel-alliance/example", version: "0.1.0", private: true }, null, 2) + "\n",
    );
    plant(
      scratch,
      cleanYml,
      `services:\n  contract:\n    # ${second} comment\n    image: contract:latest\n`,
    );
    plant(scratch, docsFile, `# Docs\n\nMentioning ${first} in docs is outside runtime.\n`);
    plant(scratch, ALLOWLIST, JSON.stringify({ removeIn: {}, allowed: {} }));

    const baseTracked = [ALLOWLIST, cleanPkg, cleanTs, cleanYml, docsFile];
    const baseResult = check(scratch, { tracked: baseTracked, tags: ["v0.1.0"] });
    assertCase(
      "clean runtime files, comments, regex literals, and ordinary words pass",
      baseResult.findings.length === 0 && baseResult.problems.length === 0 && baseResult.files === 3,
      JSON.stringify(baseResult),
    );

    const plantedTs = "src/planted.ts";
    plant(scratch, plantedTs, `export const BRAND = "${first}-host";\n`);
    const plantedResult = check(scratch, { tracked: [...baseTracked, plantedTs], tags: ["v0.1.0"] });
    assertCase(
      "a planted forbidden name in runtime code fails",
      plantedResult.findings.some(
        (f) => f.file === plantedTs && f.name === `${first}-host` && f.reason.includes("runtime code"),
      ),
      JSON.stringify(plantedResult),
    );

    const plantedJson = "src/planted-manifest.json";
    plant(scratch, plantedJson, JSON.stringify({ name: `${second}-plugin` }) + "\n");
    const jsonResult = check(scratch, { tracked: [...baseTracked, plantedJson], tags: ["v0.1.0"] });
    assertCase(
      "a planted forbidden name in a runtime JSON file fails",
      jsonResult.findings.some(
        (f) => f.file === plantedJson && f.name === `${second}-plugin` && f.reason.includes("runtime code"),
      ),
      JSON.stringify(jsonResult),
    );

    const plantedPath = `src/${second}-core/index.ts`;
    plant(scratch, plantedPath, `export const OK = true;\n`);
    const pathResult = check(scratch, { tracked: [...baseTracked, plantedPath], tags: ["v0.1.0"] });
    assertCase(
      "a planted forbidden path fails",
      pathResult.findings.some(
        (f) => f.file === plantedPath && f.name === `${second}-core` && f.reason.includes("its path"),
      ),
      JSON.stringify(pathResult),
    );

    plant(
      scratch,
      ALLOWLIST,
      JSON.stringify({
        removeIn: { "clean-task": "0.2.0" },
        allowed: { "clean-task": { [cleanTs]: [`${first}-stale`] } },
      }),
    );
    const staleResult = check(scratch, { tracked: baseTracked, tags: ["v0.1.0"] });
    assertCase(
      "a stale allowlist entry on a clean file fails",
      staleResult.findings.some(
        (f) => f.file === ALLOWLIST && f.name === `${first}-stale` && f.reason.includes("no longer writes"),
      ),
      JSON.stringify(staleResult),
    );

    plant(
      scratch,
      ALLOWLIST,
      JSON.stringify({
        removeIn: { "missing-task": "0.2.0" },
        allowed: { "missing-task": { "src/missing.ts": [`${first}-gone`] } },
      }),
    );
    const missingResult = check(scratch, { tracked: baseTracked, tags: ["v0.1.0"] });
    assertCase(
      "an allowlist entry for a missing file fails",
      missingResult.findings.some(
        (f) => f.file === ALLOWLIST && f.reason.includes("no such file"),
      ),
      JSON.stringify(missingResult),
    );

    plant(
      scratch,
      ALLOWLIST,
      JSON.stringify({
        removeIn: { "alias-task": "0.2.0" },
        allowed: { "alias-task": { [plantedTs]: [`${first}-host`] } },
      }),
    );
    const allowedResult = check(scratch, { tracked: [...baseTracked, plantedTs], tags: ["v0.1.0"] });
    assertCase(
      "an active allowlist entry permits its exact file and token",
      allowedResult.findings.length === 0 && allowedResult.problems.length === 0,
      JSON.stringify(allowedResult),
    );

    plant(
      scratch,
      ALLOWLIST,
      JSON.stringify({
        removeIn: { "upstream-data": "Upstream data with prose explanation" },
        allowed: { "upstream-data": { [plantedTs]: [`${first}-host`] } },
      }),
    );
    const proseRemovalResult = check(scratch, { tracked: [...baseTracked, plantedTs], tags: ["v0.1.0"] });
    assertCase(
      "a non-semver prose removeIn explanation passes when active",
      proseRemovalResult.findings.length === 0 && proseRemovalResult.problems.length === 0,
      JSON.stringify(proseRemovalResult),
    );

    const otherTs = "src/other.ts";
    plant(scratch, otherTs, `export const OTHER = "${first}-host";\n`);
    const leakedElsewhere = check(scratch, {
      tracked: [...baseTracked, plantedTs, otherTs],
      tags: ["v0.1.0"],
    });
    assertCase(
      "an allowlist entry for one file does not permit another file",
      leakedElsewhere.findings.some((f) => f.file === otherTs && f.name === `${first}-host`),
      JSON.stringify(leakedElsewhere),
    );

    plant(
      scratch,
      ALLOWLIST,
      JSON.stringify({
        removeIn: { "old-release": "0.1.0" },
        allowed: { "old-release": { [plantedTs]: [`${first}-host`] } },
      }),
    );
    const shippedResult = check(scratch, { tracked: [...baseTracked, plantedTs], tags: ["v0.1.0"] });
    assertCase(
      "a group whose removal version has shipped fails",
      shippedResult.problems.some((p) => p.includes("already released")),
      JSON.stringify(shippedResult),
    );

    plant(
      scratch,
      ALLOWLIST,
      JSON.stringify({
        removeIn: {},
        allowed: { "unbounded-task": { [plantedTs]: [`${first}-host`] } },
      }),
    );
    const noRemovalResult = check(scratch, { tracked: [...baseTracked, plantedTs], tags: ["v0.1.0"] });
    assertCase(
      "an allowlist group without removeIn fails",
      noRemovalResult.problems.some((p) => p.includes("has no `removeIn`")),
      JSON.stringify(noRemovalResult),
    );

    assertCase(
      "runtime path filter excludes docs/tests/scripts/workflows/dist and includes runtime sources",
      !isRuntimeFile("docs/reference/contract.md") &&
        !isRuntimeFile("scripts/brand-guard.mjs") &&
        !isRuntimeFile(".github/workflows/ci.yml") &&
        !isRuntimeFile("test/kit-forbidden.test.ts") &&
        !isRuntimeFile("src/foo.test.ts") &&
        !isRuntimeFile("dist/kit.js") &&
        !isRuntimeFile("CHANGELOG.md") &&
        isRuntimeFile("src/kit/forbidden-apps.ts") &&
        isRuntimeFile("src/internal/conformance/public-suffix-list.ts"),
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  return checks;
}

function printHelp() {
  process.stdout.write(
    [
      "Usage: node scripts/brand-guard.mjs [--self-test | --json | --help]",
      "",
      "Scan tracked runtime paths and comment-stripped contents against scripts/brand-allowlist.json.",
      "",
    ].join("\n"),
  );
}

function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => !["--self-test", "--json", "-h", "--help"].includes(arg));
  if (unknown.length > 0) {
    process.stderr.write(`brand-guard: unknown argument: ${unknown.join(" ")}\n`);
    process.exitCode = 2;
    return;
  }
  if (args.includes("-h") || args.includes("--help")) {
    printHelp();
    return;
  }
  if (args.includes("--self-test")) {
    const checks = selfTest();
    const failed = checks.filter((c) => !c.ok);
    for (const entry of checks) {
      process.stdout.write(`${entry.ok ? "ok" : "FAIL"} ${entry.label}\n`);
      if (!entry.ok && entry.detail) {
        process.stderr.write(`  detail: ${entry.detail}\n`);
      }
    }
    if (failed.length > 0) {
      process.stderr.write(`brand-guard: self-test failed (${failed.length} of ${checks.length})\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`brand-guard: --self-test passed (${checks.length} cases)\n`);
    return;
  }

  const result = check(ROOT);
  const ok = result.findings.length === 0 && result.problems.length === 0;
  if (args.includes("--json")) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (ok) {
    process.stdout.write(`brand-guard: ok (${result.files} runtime files)\n`);
  } else {
    for (const problem of result.problems) {
      process.stderr.write(`${problem}\n`);
    }
    for (const finding of result.findings) {
      process.stderr.write(`${finding.file}: ${finding.name}: ${finding.reason}\n`);
    }
    if (process.env.GITHUB_ACTIONS === "true") {
      process.stderr.write("::error title=Brand::the tree carries a product brand or stale allowlist entry; see the lines above.\n");
    }
  }
  process.exitCode = ok ? 0 : 1;
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
