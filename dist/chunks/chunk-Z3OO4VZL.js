// @we-the-rebel-alliance/plugin-contract 0.8.3. Built by scripts/build.mjs; do not edit.

// src/release.ts
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
var RELEASE_TAG_PATTERN = /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
var RELEASE_VERSION_PATTERN = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
var COMMIT_OID_PATTERN = /^[0-9a-f]{40}$/;
var SHA256_PATTERN = /^[0-9a-f]{64}$/;
var STAGED_DEPENDENCY_SCHEMA = "staged-dependency.v1";
var RELEASE_SCHEMA = "release.v1";
var BUNDLE_SCHEMA = "sealed-bundle.v1";
var RECEIPT_SCHEMA = "publication-receipt.v1";
var RELEASE_PROFILES = ["contract", "plugin", "service", "platform", "app", "tool"];
var FILE_ROLES = [
  "payload",
  "schema",
  "vectors",
  "acceptance",
  "rejection",
  "tarball",
  "module",
  "conformance",
  "coverage",
  "evaluation",
  "native",
  "provenance",
  "sbom",
  "binary",
  "installer",
  "signature",
  "package",
  "compatibility",
  "generator"
];
var plainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var isInt = (value) => typeof value === "number" && Number.isInteger(value);
var isNonEmpty = (value) => typeof value === "string" && value.trim() !== "";
var isHex40 = (value) => typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
var isHex64 = (value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
var GITHUB_OWNER_PATTERN = /^[a-z0-9](?:[a-z0-9]|-[a-z0-9])*$/;
var GITHUB_REPOSITORY_PATTERN = /^[a-z0-9._-]+$/;
var REPOSITORY_GRAMMAR = "canonical lowercase GitHub owner/name without . or .. components";
var isRepository = (value) => {
  if (typeof value !== "string") return false;
  const pieces = value.split("/");
  if (pieces.length !== 2) return false;
  const [owner, name] = pieces;
  return GITHUB_OWNER_PATTERN.test(owner) && GITHUB_REPOSITORY_PATTERN.test(name) && !/^\.+$/.test(name);
};
var isSafeName = (value) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(value);
var isTarget = isSafeName;
var isWorkflowPath = (value) => typeof value === "string" && /^\.github\/workflows\/[A-Za-z0-9._-]+\.ya?ml$/.test(value);
var DATE_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
var TIMESTAMP_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})Z$/;
var isDate = (value) => {
  if (typeof value !== "string") return false;
  const match = DATE_PATTERN.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
};
var isTimestamp = (value) => {
  if (typeof value !== "string") return false;
  const match = TIMESTAMP_PATTERN.exec(value);
  if (match === null) return false;
  if (!isDate(`${match[1]}-${match[2]}-${match[3]}`)) return false;
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  return hour <= 23 && minute <= 59 && second <= 59;
};
var isGhcrName = (value) => typeof value === "string" && /^ghcr\.io\/[a-z0-9][a-z0-9._/-]*$/.test(value);
var isImageDigest = (value) => typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
var isVersionField = (value) => typeof value === "string" && /^[A-Za-z_][A-Za-z0-9_.-]*(\.[A-Za-z_][A-Za-z0-9_.-]*)*$/.test(value);
var CHECK_CATEGORIES = [
  "ci",
  "consumer-acceptance",
  "consumer-rejection",
  "packed-exports",
  "plugin-conformance",
  "plugin-install",
  "template-generator",
  "api-wire",
  "migration",
  "config",
  "health",
  "upgrade",
  "rollback",
  "compatibility-matrix",
  "host-engine-sdk-pins",
  "install",
  "optional-service-degradation",
  "host-matrix",
  "install-smoke",
  "update-smoke",
  "usage",
  "clean-install-run"
];
var CHECK_CONCLUSIONS = ["success", "failure", "neutral", "cancelled", "skipped", "timed_out", "action_required", "stale", "startup_failure"];
var CYCLONEDX_TYPES = ["application", "framework", "library", "container", "operating-system", "device", "firmware", "file", "platform", "device-driver", "machine-learning-model", "data", "cryptographic-asset"];
var DISPOSITIONS = ["releasing", "infrastructure", "docs-deploy", "frozen-legacy", "deferred"];
var MIRROR_MODES = ["none", "create-only"];
var RECEIPT_STATES = ["verified", "quarantined", "retracted"];
var FILE_ROLE_SET = new Set(FILE_ROLES);
var FORBIDDEN_RELEASE_NAMES = ["release.json", "SHA256SUMS", "SHA256SUMS.minisig"];
var FORBIDDEN_BUNDLE_NAMES = ["approval.json", "receipt.json", "publication-receipt.json", "tag.json", "ledger.json"];
var PROFILE_POLICIES = {
  contract: {
    schema: "release-profile.v1",
    profile: "contract",
    required_roles: ["schema", "vectors", "acceptance", "rejection"],
    per_target_required: ["schema", "vectors"],
    per_target_any: [],
    requires_sbom: false,
    requires_conformance: false,
    allows_images: false,
    conformance_name: null,
    required_checks: ["ci", "consumer-acceptance", "consumer-rejection"]
  },
  plugin: {
    schema: "release-profile.v1",
    profile: "plugin",
    required_roles: ["tarball", "conformance", "coverage", "evaluation"],
    per_target_required: ["tarball"],
    per_target_any: [],
    requires_sbom: false,
    requires_conformance: true,
    allows_images: false,
    conformance_name: "conformance.json",
    required_checks: ["ci", "plugin-conformance", "plugin-install"]
  },
  service: {
    schema: "release-profile.v1",
    profile: "service",
    required_roles: ["sbom"],
    per_target_required: [],
    per_target_any: [["binary", "image"]],
    requires_sbom: true,
    requires_conformance: false,
    allows_images: true,
    conformance_name: null,
    required_checks: ["ci", "api-wire", "migration", "config", "health", "upgrade", "rollback"]
  },
  platform: {
    schema: "release-profile.v1",
    profile: "platform",
    required_roles: ["package", "compatibility", "provenance", "sbom"],
    per_target_required: ["package"],
    per_target_any: [],
    requires_sbom: true,
    requires_conformance: false,
    allows_images: false,
    conformance_name: null,
    required_checks: ["ci", "compatibility-matrix", "host-engine-sdk-pins", "install", "upgrade", "optional-service-degradation", "rollback"]
  },
  app: {
    schema: "release-profile.v1",
    profile: "app",
    required_roles: ["installer", "signature", "sbom"],
    per_target_required: ["installer", "signature"],
    per_target_any: [],
    requires_sbom: true,
    requires_conformance: false,
    allows_images: false,
    conformance_name: null,
    required_checks: ["ci", "host-matrix", "install-smoke", "update-smoke"]
  },
  tool: {
    schema: "release-profile.v1",
    profile: "tool",
    required_roles: ["sbom"],
    per_target_required: [],
    per_target_any: [["binary", "package"]],
    requires_sbom: true,
    requires_conformance: false,
    allows_images: false,
    conformance_name: null,
    required_checks: ["ci", "usage", "clean-install-run"]
  }
};
var SPECIAL_REPOSITORY_REQUIREMENTS = {
  "we-the-rebel-alliance/plugin-contract": { profile: "contract", required_roles: ["tarball", "module", "schema"], required_checks: ["packed-exports"] },
  "we-the-rebel-alliance/plugin-template": { profile: "plugin", required_roles: ["generator"], required_checks: ["template-generator"] }
};
var today = () => (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
function releaseOf(major, minor, patch) {
  const version = `${major}.${minor}.${patch}`;
  return { tag: `v${version}`, version, major, minor, patch };
}
function parseReleaseTag(value) {
  if (typeof value !== "string") return void 0;
  const match = RELEASE_TAG_PATTERN.exec(value);
  return match === null ? void 0 : releaseOf(match[1], match[2], match[3]);
}
function parseReleaseVersion(value) {
  if (typeof value !== "string") return void 0;
  const match = RELEASE_VERSION_PATTERN.exec(value);
  return match === null ? void 0 : releaseOf(match[1], match[2], match[3]);
}
function isReleaseTag(value) {
  return parseReleaseTag(value) !== void 0;
}
function isReleaseVersion(value) {
  return parseReleaseVersion(value) !== void 0;
}
function releaseTagOf(version) {
  const parsed = parseReleaseVersion(version);
  if (parsed === void 0) throw new Error(`version ${JSON.stringify(version)} is not X.Y.Z with ASCII non-negative integers and no leading zeros or prerelease suffix`);
  return parsed.tag;
}
function releaseVersionOf(tag) {
  const parsed = parseReleaseTag(tag);
  if (parsed === void 0) throw new Error(`tag ${JSON.stringify(tag)} is not vX.Y.Z with ASCII non-negative integers and no leading zeros or prerelease suffix`);
  return parsed.version;
}
function releasePatchOf(value) {
  const parsed = parseReleaseVersion(value) ?? parseReleaseTag(value);
  if (parsed === void 0) throw new Error(`${JSON.stringify(value)} is neither a release tag nor a release version`);
  return parsed.patch;
}
function compareDecimal(left, right) {
  if (left.length !== right.length) return left.length < right.length ? -1 : 1;
  return left < right ? -1 : left > right ? 1 : 0;
}
function compareReleaseTags(left, right) {
  const a = parseReleaseTag(left);
  const b = parseReleaseTag(right);
  if (a === void 0) throw new Error(`tag ${JSON.stringify(left)} is not vX.Y.Z`);
  if (b === void 0) throw new Error(`tag ${JSON.stringify(right)} is not vX.Y.Z`);
  return compareDecimal(a.major, b.major) || compareDecimal(a.minor, b.minor) || compareDecimal(a.patch, b.patch);
}
function tagGrammarProblems(value, what) {
  const pattern = what === "tag" ? /^v([0-9]+)\.([0-9]+)\.([0-9]+)$/ : /^([0-9]+)\.([0-9]+)\.([0-9]+)$/;
  if (typeof value === "string") {
    const loose = pattern.exec(value);
    if (loose !== null && [loose[1], loose[2], loose[3]].some((part) => part.length > 1 && part.startsWith("0"))) {
      return [`${what} ${JSON.stringify(value)} has a leading zero; each component is 0 or [1-9][0-9]*`];
    }
  }
  return [`${what} ${JSON.stringify(value)} is not ${what === "tag" ? "vX.Y.Z" : "X.Y.Z"} with ASCII non-negative integers and no prerelease suffix`];
}
function checkReleasePair(tag, version) {
  const problems = [];
  const tagParsed = parseReleaseTag(tag);
  const versionParsed = parseReleaseVersion(version);
  if (tagParsed === void 0) problems.push(...tagGrammarProblems(tag, "tag"));
  if (versionParsed === void 0) problems.push(...tagGrammarProblems(version, "version"));
  if (tagParsed !== void 0 && versionParsed !== void 0 && tagParsed.version !== versionParsed.version) {
    problems.push(`tag ${JSON.stringify(tag)} names version ${tagParsed.version}, but the manifest version is ${JSON.stringify(version)}`);
  }
  return problems;
}
function isSafeReleaseName(value) {
  return isSafeName(value);
}
function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}
function fileDigest(path, name = basename(path)) {
  const data = readFileSync(path);
  return { name, bytes: data.length, sha256: sha256Hex(data) };
}
function checkFileDigest(value, what = "the file digest", options = {}) {
  if (!plainObject(value)) return [`${what} must be an object`];
  const keys = options.role === true ? ["name", "bytes", "sha256", "role", "target"] : ["name", "bytes", "sha256"];
  const problems = [];
  for (const key of Object.keys(value)) if (!keys.includes(key)) problems.push(`${what}.${key}: unknown field`);
  for (const key of keys) if (!Object.hasOwn(value, key)) problems.push(`${what}: missing required field '${key}'`);
  if (!isSafeName(value["name"])) problems.push(`${what}.name: ${JSON.stringify(value["name"])} does not match the safe bare release name`);
  if (!isInt(value["bytes"]) || value["bytes"] < 0) problems.push(`${what}.bytes: expected a non-negative integer`);
  if (!isHex64(value["sha256"])) problems.push(`${what}.sha256: ${JSON.stringify(value["sha256"])} does not match 64 lowercase hexadecimal digits`);
  if (options.role === true) {
    if (!FILE_ROLE_SET.has(value["role"])) problems.push(`${what}.role: ${JSON.stringify(value["role"])} is not one of ${FILE_ROLES.join(", ")}`);
    if (!isTarget(value["target"])) problems.push(`${what}.target: ${JSON.stringify(value["target"])} does not match a target name`);
  }
  return problems;
}
function canonicalJsonAscii(value) {
  const sort = (item) => {
    if (Array.isArray(item)) return item.map(sort);
    if (plainObject(item)) {
      const result = {};
      for (const key of Object.keys(item).sort()) result[key] = sort(item[key]);
      return result;
    }
    return item;
  };
  const text = JSON.stringify(sort(value));
  if (text === void 0) throw new Error("canonical JSON cannot represent this value");
  return text.replace(/[\u0080-\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
function canonicalReleaseBytes(manifest) {
  if (!plainObject(manifest)) throw new Error("release manifest: expected an object");
  return Buffer.from(`${canonicalJsonAscii(manifest)}
`, "utf8");
}
function canonicalReleaseSha256(manifest) {
  return sha256Hex(canonicalReleaseBytes(manifest));
}
function canonicalBundleList(files) {
  return [...files].map((entry) => ({ name: entry.name, bytes: entry.bytes, sha256: entry.sha256 })).sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
}
function bundleDigest(files) {
  return sha256Hex(canonicalJsonAscii(canonicalBundleList(files)));
}
function jsonEqual(left, right) {
  if (typeof left !== typeof right) return false;
  if (left === null || right === null) return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => jsonEqual(item, right[index]));
  }
  if (typeof left === "object" && typeof right === "object") {
    const a = left;
    const b = right;
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    return keys.every((key) => Object.hasOwn(b, key) && jsonEqual(a[key], b[key]));
  }
  return left === right;
}
function sameSet(left, right) {
  return left.size === right.size && [...left].every((item) => right.has(item));
}
function closedObject(value, path, keys, problems) {
  if (!plainObject(value)) {
    problems.push(`${path}: expected an object`);
    return false;
  }
  for (const key of Object.keys(value)) if (!keys.includes(key)) problems.push(`${path}.${key}: unknown field`);
  for (const key of keys) if (!Object.hasOwn(value, key)) problems.push(`${path}: missing required field '${key}'`);
  return true;
}
function resolveAsOf(value, problems) {
  if (value === void 0) return today();
  if (!isDate(value)) {
    problems.push(`as_of: invalid date ${JSON.stringify(value)}`);
    return void 0;
  }
  return value;
}
function checkRelativePath(value, path, problems) {
  if (typeof value !== "string" || value.length === 0) {
    problems.push(`${path}: expected a non-empty relative path`);
    return;
  }
  if (value.includes("\\") || value.startsWith("/") || /^[A-Za-z]:/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) {
    problems.push(`${path}: path must be relative and portable`);
    return;
  }
  const parts = value.split("/");
  if (parts.includes("..")) {
    problems.push(`${path}: path is outside the repository`);
    return;
  }
  if (parts.some((part) => part === "" || part === ".")) {
    problems.push(`${path}: path is not normalized`);
    return;
  }
}
function checkException(value, path, asOf, problems) {
  if (!plainObject(value)) {
    problems.push(`${path}: a reviewed exception is required`);
    return;
  }
  closedObject(value, path, ["id", "owner", "reason", "expires"], problems);
  if (typeof value["expires"] !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value["expires"])) problems.push(`${path}.expires: expected YYYY-MM-DD`);
  else if (!isDate(value["expires"])) problems.push(`${path}.expires: invalid date ${JSON.stringify(value["expires"])}`);
  else if (asOf !== void 0 && value["expires"] < asOf) problems.push(`${path}: signing exception expired on ${value["expires"]}`);
  for (const key of ["id", "owner", "reason"]) {
    if (!isNonEmpty(value[key])) problems.push(`${path}.${key}: expected a non-empty string`);
  }
}
function checkWorkflow(value, path, problems) {
  if (!closedObject(value, path, ["repository", "path", "commit"], problems)) return;
  if (!isRepository(value["repository"])) problems.push(`${path}.repository: ${JSON.stringify(value["repository"])} does not match ${REPOSITORY_GRAMMAR}`);
  if (!isWorkflowPath(value["path"])) problems.push(`${path}.path: expected a path under .github/workflows/`);
  if (!isHex40(value["commit"])) problems.push(`${path}.commit: expected a 40-character lowercase Git commit OID`);
}
function checkReleaseProfile(value) {
  const problems = [];
  if (!closedObject(value, "$", ["schema", "profile", "required_roles", "per_target_required", "per_target_any", "requires_sbom", "requires_conformance", "allows_images", "conformance_name", "required_checks"], problems)) return problems;
  if (value["schema"] !== "release-profile.v1") problems.push(`$.schema: must equal 'release-profile.v1'`);
  const profile = value["profile"];
  if (typeof profile !== "string" || !RELEASE_PROFILES.includes(profile)) {
    problems.push(`$.profile: ${JSON.stringify(profile)} is not one of ${RELEASE_PROFILES.join(", ")}`);
    return problems;
  }
  const policy = PROFILE_POLICIES[profile];
  if (!jsonEqual(value, policy)) problems.push(`$.profile: policy record for ${profile} is weakened or differs from the canonical policy`);
  return problems;
}
function checkInventory(value) {
  const problems = [];
  if (!closedObject(value, "$", ["schema", "repositories"], problems)) return problems;
  if (value["schema"] !== "release-inventory.v1") problems.push("$.schema: must equal 'release-inventory.v1'");
  if (!Array.isArray(value["repositories"]) || value["repositories"].length === 0) {
    problems.push("$.repositories: expected at least 1 item");
    return problems;
  }
  const seen = /* @__PURE__ */ new Set();
  for (const [index, raw] of value["repositories"].entries()) {
    const path = `$.repositories[${index}]`;
    if (!closedObject(raw, path, ["repository", "owner", "disposition", "profile", "version_source", "targets", "outputs", "required_checks", "trusted_issuers", "required_images", "repository_dependencies", "mirror"], problems)) continue;
    const entry = raw;
    if (!isRepository(entry["repository"])) problems.push(`${path}.repository: ${JSON.stringify(entry["repository"])} does not match ${REPOSITORY_GRAMMAR}`);
    else if (seen.has(entry["repository"])) problems.push(`${path}.repository: duplicate repository ${JSON.stringify(entry["repository"])}`);
    else seen.add(entry["repository"]);
    if (!isNonEmpty(entry["owner"])) problems.push(`${path}.owner: expected a non-empty owner`);
    const disposition = entry["disposition"];
    if (typeof disposition !== "string" || !DISPOSITIONS.includes(disposition)) {
      problems.push(`${path}.disposition: ${JSON.stringify(disposition)} is not one of ${DISPOSITIONS.join(", ")}`);
      continue;
    }
    const releasing = disposition === "releasing";
    const repository = typeof entry["repository"] === "string" ? entry["repository"] : "";
    const special = SPECIAL_REPOSITORY_REQUIREMENTS[repository];
    if (releasing) {
      if (entry["profile"] === null) problems.push(`${path}.profile: a releasing repository requires a profile`);
      else if (typeof entry["profile"] !== "string" || !RELEASE_PROFILES.includes(entry["profile"])) problems.push(`${path}.profile: ${JSON.stringify(entry["profile"])} is not one of ${RELEASE_PROFILES.join(", ")}`);
      else if (special !== void 0 && entry["profile"] !== special.profile) problems.push(`${path}.profile: ${JSON.stringify(repository)} requires the ${JSON.stringify(special.profile)} profile`);
      const source = entry["version_source"];
      if (source === null || !plainObject(source)) problems.push(`${path}.version_source: a releasing repository requires a canonical version source`);
      else {
        closedObject(source, `${path}.version_source`, ["file", "field"], problems);
        checkRelativePath(source["file"], `${path}.version_source.file`, problems);
        if (!isVersionField(source["field"])) problems.push(`${path}.version_source.field: expected a field name`);
      }
      if (!Array.isArray(entry["targets"]) || entry["targets"].length === 0) problems.push(`${path}.targets: a releasing repository requires exact targets`);
      else {
        if (new Set(entry["targets"]).size !== entry["targets"].length) problems.push(`${path}.targets: duplicate target`);
        for (const [targetIndex, target] of entry["targets"].entries()) if (!isTarget(target)) problems.push(`${path}.targets[${targetIndex}]: does not match a target name`);
      }
      const targets = new Set(Array.isArray(entry["targets"]) ? entry["targets"].filter((item) => typeof item === "string") : []);
      const outputTargets = /* @__PURE__ */ new Set();
      if (!Array.isArray(entry["outputs"]) || entry["outputs"].length === 0) problems.push(`${path}.outputs: a releasing repository requires its exact approved output set`);
      else {
        const outputNames = /* @__PURE__ */ new Set();
        const outputRoles = /* @__PURE__ */ new Set();
        for (const [outputIndex, output] of entry["outputs"].entries()) {
          const outputPath = `${path}.outputs[${outputIndex}]`;
          if (!closedObject(output, outputPath, ["name", "role", "target"], problems)) continue;
          if (!isSafeName(output["name"])) problems.push(`${outputPath}.name: does not match a safe release name`);
          else if (FORBIDDEN_RELEASE_NAMES.includes(output["name"])) problems.push(`${outputPath}.name: reserved name ${JSON.stringify(output["name"])}`);
          else if (outputNames.has(output["name"])) problems.push(`${outputPath}.name: duplicate output name ${JSON.stringify(output["name"])}`);
          else outputNames.add(output["name"]);
          if (!isTarget(output["target"])) problems.push(`${outputPath}.target: does not match a target name`);
          if (typeof output["target"] === "string") {
            if (!targets.has(output["target"])) problems.push(`${outputPath}.target: not in targets`);
            outputTargets.add(output["target"]);
          }
          if (typeof output["role"] !== "string" || !FILE_ROLE_SET.has(output["role"])) problems.push(`${outputPath}.role: unknown role`);
          else outputRoles.add(output["role"]);
        }
        if (special !== void 0) {
          for (const role of special.required_roles) if (!outputRoles.has(role)) problems.push(`${path}.outputs: ${JSON.stringify(repository)} requires a ${JSON.stringify(role)} approved output`);
        }
      }
      if (!Array.isArray(entry["required_checks"]) || entry["required_checks"].length === 0) problems.push(`${path}.required_checks: a releasing repository requires independent checks`);
      else {
        const keys = /* @__PURE__ */ new Set();
        for (const [checkIndex, check] of entry["required_checks"].entries()) {
          const checkPath = `${path}.required_checks[${checkIndex}]`;
          if (!closedObject(check, checkPath, ["name", "issuer", "category"], problems)) continue;
          if (!isNonEmpty(check["name"]) || !isNonEmpty(check["issuer"])) problems.push(`${checkPath}: expected non-empty name and issuer`);
          if (typeof check["category"] !== "string" || !CHECK_CATEGORIES.includes(check["category"])) problems.push(`${checkPath}.category: ${JSON.stringify(check["category"])} is not one of ${CHECK_CATEGORIES.join(", ")}`);
          if (typeof check["name"] === "string" && typeof check["issuer"] === "string") {
            const key = `${check["name"]}\0${check["issuer"]}`;
            if (keys.has(key)) problems.push(`${checkPath}: duplicate check`);
            keys.add(key);
          }
        }
        if (special !== void 0) {
          const categories = new Set(entry["required_checks"].map((check) => check["category"]).filter((category) => typeof category === "string"));
          for (const category of special.required_checks) if (!categories.has(category)) problems.push(`${path}.required_checks: ${JSON.stringify(repository)} requires the ${JSON.stringify(category)} check`);
        }
      }
      const trusted = entry["trusted_issuers"];
      if (!Array.isArray(trusted) || trusted.length === 0) problems.push(`${path}.trusted_issuers: a releasing repository requires trusted issuers`);
      else {
        if (new Set(trusted).size !== trusted.length) problems.push(`${path}.trusted_issuers: duplicate issuer`);
        for (const issuer of trusted) if (!isNonEmpty(issuer)) problems.push(`${path}.trusted_issuers: expected non-empty issuer`);
        if (Array.isArray(entry["required_checks"])) {
          for (const check of entry["required_checks"]) {
            if (plainObject(check) && typeof check["issuer"] === "string" && !trusted.includes(check["issuer"])) problems.push(`${path}.required_checks: issuer ${JSON.stringify(check["issuer"])} is not trusted`);
          }
        }
      }
      const images = entry["required_images"];
      const imageTargets = /* @__PURE__ */ new Set();
      if (!Array.isArray(images)) problems.push(`${path}.required_images: expected a list`);
      else {
        const imageKeys = /* @__PURE__ */ new Set();
        for (const [imageIndex, image] of images.entries()) {
          const imagePath = `${path}.required_images[${imageIndex}]`;
          if (!closedObject(image, imagePath, ["target", "name", "digest"], problems)) continue;
          if (!isTarget(image["target"])) problems.push(`${imagePath}.target: does not match a target name`);
          else if (!targets.has(image["target"])) problems.push(`${imagePath}.target: not in targets`);
          else imageTargets.add(image["target"]);
          if (!isGhcrName(image["name"])) problems.push(`${imagePath}.name: expected a ghcr.io image`);
          if (!isImageDigest(image["digest"])) problems.push(`${imagePath}.digest: invalid image digest`);
          if (typeof image["target"] === "string" && typeof image["name"] === "string") {
            const key = `${image["target"]}\0${image["name"]}`;
            if (imageKeys.has(key)) problems.push(`${imagePath}: duplicate image target`);
            imageKeys.add(key);
          }
        }
      }
      if (Array.isArray(entry["outputs"]) && entry["outputs"].length > 0) {
        const coveredTargets = /* @__PURE__ */ new Set([...outputTargets, ...imageTargets]);
        const missingTargets = [...targets].filter((target) => !coveredTargets.has(target)).sort();
        if (missingTargets.length > 0) {
          problems.push(`${path}: no approved output or image for targets [${missingTargets.map((target) => `'${target}'`).join(", ")}]`);
        }
      }
      const deps = entry["repository_dependencies"];
      if (!Array.isArray(deps)) problems.push(`${path}.repository_dependencies: expected a list`);
      else {
        if (new Set(deps).size !== deps.length) problems.push(`${path}.repository_dependencies: duplicate dependency`);
        for (const [depIndex, dep] of deps.entries()) {
          if (!isRepository(dep)) problems.push(`${path}.repository_dependencies[${depIndex}]: ${JSON.stringify(dep)} does not match ${REPOSITORY_GRAMMAR}`);
          else if (dep === repository) problems.push(`${path}.repository_dependencies[${depIndex}]: repository depends on itself`);
        }
      }
    } else {
      if (entry["profile"] !== null) problems.push(`${path}.profile: only a releasing repository has a profile`);
      if (entry["version_source"] !== null) problems.push(`${path}.version_source: only a releasing repository has a version source`);
      for (const key of ["targets", "outputs", "required_checks", "trusted_issuers", "required_images", "repository_dependencies"]) {
        const keyValue = entry[key];
        if (keyValue !== void 0 && (!Array.isArray(keyValue) || keyValue.length > 0)) problems.push(`${path}.${key}: a ${JSON.stringify(disposition)} repository has no release requirements`);
      }
    }
    const mirror = entry["mirror"];
    if (!closedObject(mirror, `${path}.mirror`, ["required", "mode"], problems)) continue;
    if (typeof mirror["required"] !== "boolean") problems.push(`${path}.mirror.required: expected a boolean`);
    if (typeof mirror["mode"] !== "string" || !MIRROR_MODES.includes(mirror["mode"])) problems.push(`${path}.mirror.mode: ${JSON.stringify(mirror["mode"])} is not one of ${MIRROR_MODES.join(", ")}`);
    else if (mirror["required"] === true && mirror["mode"] !== "create-only") problems.push(`${path}.mirror: a required mirror must use create-only mode`);
    else if (mirror["required"] === false && mirror["mode"] !== "none") problems.push(`${path}.mirror: contradictory mirror policy`);
  }
  return problems;
}
function inventoryEntry(inventory, repository) {
  const entries = inventory["repositories"];
  if (!Array.isArray(entries)) return void 0;
  return entries.find((entry) => plainObject(entry) && entry["repository"] === repository);
}
function checkReleaseManifest(value, options = {}) {
  const problems = [];
  const keys = ["schema", "repository", "tag", "version", "commit", "profile", "channel", "workflow", "version_source", "build", "signing", "notes", "checks", "targets", "files", "images", "dependencies", "sbom", "pack_digest"];
  if (!closedObject(value, "$", keys, problems)) return problems;
  const manifest = value;
  if (manifest["schema"] !== RELEASE_SCHEMA) problems.push(`$.schema: must equal '${RELEASE_SCHEMA}'`);
  if (!isRepository(manifest["repository"])) problems.push(`$.repository: ${JSON.stringify(manifest["repository"])} does not match ${REPOSITORY_GRAMMAR}`);
  problems.push(...checkReleasePair(manifest["tag"], manifest["version"]));
  if (!isHex40(manifest["commit"])) problems.push("$.commit: expected a 40-character lowercase Git commit OID");
  const profile = manifest["profile"];
  if (typeof profile !== "string" || !RELEASE_PROFILES.includes(profile)) {
    problems.push(`$.profile: ${JSON.stringify(profile)} is not one of ${RELEASE_PROFILES.join(", ")}`);
    return problems;
  }
  const profileName = profile;
  const policy = PROFILE_POLICIES[profileName];
  const repository = typeof manifest["repository"] === "string" ? manifest["repository"] : "";
  const special = SPECIAL_REPOSITORY_REQUIREMENTS[repository];
  if (special !== void 0 && profileName !== special.profile) problems.push(`repository ${JSON.stringify(repository)} requires the ${JSON.stringify(special.profile)} profile, not ${JSON.stringify(profileName)}`);
  if (manifest["channel"] !== "release") problems.push("$.channel: must equal 'release'");
  const asOf = resolveAsOf(options.asOf, problems);
  checkWorkflow(manifest["workflow"], "$.workflow", problems);
  const source = manifest["version_source"];
  if (closedObject(source, "$.version_source", ["file", "field"], problems)) {
    checkRelativePath(source["file"], "$.version_source.file", problems);
    if (!isVersionField(source["field"])) problems.push("$.version_source.field: expected a field name");
  }
  const build = manifest["build"];
  if (closedObject(build, "$.build", ["toolchain", "provenance"], problems)) {
    if (!Array.isArray(build["toolchain"]) || build["toolchain"].length === 0) problems.push("$.build.toolchain: expected at least 1 item");
    else {
      if (new Set(build["toolchain"]).size !== build["toolchain"].length) problems.push("$.build.toolchain: duplicate entries");
      for (const item of build["toolchain"]) if (!isNonEmpty(item)) problems.push("$.build.toolchain: entries must not be blank");
    }
    const provenance = build["provenance"];
    if (closedObject(provenance, "$.build.provenance", ["run_id", "attempt"], problems)) {
      if (!isInt(provenance["run_id"]) || provenance["run_id"] < 1) problems.push("$.build.provenance.run_id: expected an integer of at least 1");
      if (!isInt(provenance["attempt"]) || provenance["attempt"] < 1) problems.push("$.build.provenance.attempt: expected an integer of at least 1");
    }
  }
  const signing = manifest["signing"];
  if (closedObject(signing, "$.signing", ["disposition", "exception"], problems)) {
    if (signing["disposition"] === "minisign") {
      if (signing["exception"] !== null) problems.push("$.signing.exception: must be null for minisign signing");
    } else if (signing["disposition"] === "exception") {
      checkException(signing["exception"], "$.signing.exception", asOf, problems);
    } else problems.push(`$.signing.disposition: ${JSON.stringify(signing["disposition"])} is not one of ["minisign", "exception"]`);
  }
  const notes = manifest["notes"];
  if (closedObject(notes, "$.notes", ["features", "fixes", "breaks", "migration"], problems)) {
    for (const key of ["features", "fixes", "breaks", "migration"]) {
      if (!Array.isArray(notes[key])) problems.push(`$.notes.${key}: expected a list`);
      else for (const item of notes[key]) if (!isNonEmpty(item)) problems.push(`$.notes.${key}: notes must not be blank`);
    }
  }
  const checks = manifest["checks"];
  const seenCheckKeys = /* @__PURE__ */ new Set();
  const seenCheckCategories = /* @__PURE__ */ new Set();
  if (!Array.isArray(checks) || checks.length === 0) problems.push("$.checks: expected at least 1 item");
  else {
    for (const [index, check] of checks.entries()) {
      const path = `$.checks[${index}]`;
      if (!closedObject(check, path, ["name", "issuer", "category", "conclusion", "run_id", "attempt"], problems)) continue;
      if (!isNonEmpty(check["name"]) || !isNonEmpty(check["issuer"])) problems.push(`${path}: expected non-empty name and issuer`);
      if (typeof check["category"] !== "string" || !CHECK_CATEGORIES.includes(check["category"])) problems.push(`${path}.category: ${JSON.stringify(check["category"])} is not one of ${CHECK_CATEGORIES.join(", ")}`);
      if (typeof check["conclusion"] !== "string" || !CHECK_CONCLUSIONS.includes(check["conclusion"])) problems.push(`${path}.conclusion: ${JSON.stringify(check["conclusion"])} is not one of ${CHECK_CONCLUSIONS.join(", ")}`);
      if (!isInt(check["run_id"]) || check["run_id"] < 1) problems.push(`${path}.run_id: expected an integer of at least 1`);
      if (!isInt(check["attempt"]) || check["attempt"] < 1) problems.push(`${path}.attempt: expected an integer of at least 1`);
      if (typeof check["name"] === "string" && typeof check["issuer"] === "string") {
        const key = `${check["name"]}\0${check["issuer"]}`;
        if (seenCheckKeys.has(key)) problems.push(`${path}: duplicate check evidence for ${JSON.stringify([check["name"], check["issuer"]])}`);
        seenCheckKeys.add(key);
      }
      if (check["conclusion"] !== "success") problems.push(`${path}.conclusion: candidate-check evidence must be success, not ${JSON.stringify(check["conclusion"])}`);
      if (typeof check["category"] === "string") seenCheckCategories.add(check["category"]);
    }
  }
  const targets = manifest["targets"];
  const targetSet = /* @__PURE__ */ new Set();
  if (!Array.isArray(targets) || targets.length === 0) problems.push("$.targets: expected at least 1 item");
  else {
    if (new Set(targets).size !== targets.length) problems.push("$.targets: duplicate target");
    for (const [index, target] of targets.entries()) {
      if (!isTarget(target)) problems.push(`$.targets[${index}]: does not match a target name`);
      else targetSet.add(target);
    }
  }
  const files = manifest["files"];
  const seenNames = /* @__PURE__ */ new Set();
  const filesByName = /* @__PURE__ */ new Map();
  const seenRoles = new Map([...targetSet].map((target) => [target, /* @__PURE__ */ new Set()]));
  if (!Array.isArray(files) || files.length === 0) problems.push("$.files: expected at least 1 item");
  else {
    for (const [index, entry] of files.entries()) {
      const path = `$.files[${index}]`;
      if (!closedObject(entry, path, ["name", "bytes", "sha256", "role", "target"], problems)) continue;
      if (!isSafeName(entry["name"])) problems.push(`${path}.name: ${JSON.stringify(entry["name"])} does not match a safe bare release name`);
      else if (FORBIDDEN_RELEASE_NAMES.includes(entry["name"])) problems.push(`${path}.name: ${JSON.stringify(entry["name"])} is written by the seal, not included in release.json`);
      else if (seenNames.has(entry["name"])) problems.push(`${path}.name: duplicate file name ${JSON.stringify(entry["name"])}`);
      else seenNames.add(entry["name"]);
      if (!isInt(entry["bytes"]) || entry["bytes"] < 0) problems.push(`${path}.bytes: expected a non-negative integer`);
      if (!isHex64(entry["sha256"])) problems.push(`${path}.sha256: ${JSON.stringify(entry["sha256"])} does not match 64 lowercase hexadecimal digits`);
      if (!isTarget(entry["target"])) problems.push(`${path}.target: does not match a target name`);
      else if (!targetSet.has(entry["target"])) problems.push(`${path}.target: ${JSON.stringify(entry["target"])} is not declared in targets`);
      if (typeof entry["role"] !== "string" || !FILE_ROLE_SET.has(entry["role"])) problems.push(`${path}.role: unknown role`);
      const role = entry["role"];
      const name = entry["name"];
      if (role === "conformance" && name !== "conformance.json") problems.push(`${path}.name: the conformance report must be named conformance.json`);
      if (role === "sbom" && typeof name === "string" && !name.endsWith(".cdx.json")) problems.push(`${path}.name: an SBOM must be a .cdx.json file`);
      if (role === "tarball" && typeof name === "string" && !name.endsWith(".tgz")) problems.push(`${path}.name: a plugin tarball must end in .tgz`);
      if (role === "module" && typeof name === "string" && !name.endsWith(".mjs") && !name.endsWith(".js") && !name.endsWith(".cjs")) problems.push(`${path}.name: a standalone conformance module must end in .mjs, .js or .cjs`);
      if (typeof role === "string" && typeof entry["target"] === "string") seenRoles.get(entry["target"])?.add(role);
      if (typeof name === "string") filesByName.set(name, entry);
    }
  }
  const roles = new Set(Array.isArray(files) ? files.map((entry) => entry["role"]).filter((role) => typeof role === "string") : []);
  for (const requiredRole of policy.required_roles) {
    if (!roles.has(requiredRole)) {
      if (requiredRole === "conformance") problems.push(`profile ${JSON.stringify(profileName)} requires conformance.json`);
      else if (requiredRole === "sbom") problems.push(`profile ${JSON.stringify(profileName)} requires a CycloneDX SBOM file`);
      else problems.push(`profile '${profileName}' requires a '${requiredRole}' artifact`);
    }
  }
  for (const target of targetSet) {
    for (const requiredRole of policy.per_target_required) {
      if (!seenRoles.get(target)?.has(requiredRole)) problems.push(`profile '${profileName}' requires a '${requiredRole}' artifact for target '${target}'`);
    }
    for (const choices of policy.per_target_any) {
      const hasFile = choices.some((choice) => choice !== "image" && seenRoles.get(target)?.has(choice));
      const hasImage = choices.includes("image") && Array.isArray(manifest["images"]) && manifest["images"].some((image) => image["target"] === target);
      if (!hasFile && !hasImage) problems.push(`profile '${profileName}' requires one of [${choices.map((choice) => `'${choice}'`).join(", ")}] for target '${target}'`);
    }
  }
  if (roles.has("native") && !roles.has("provenance")) problems.push("native assets require native provenance");
  if (policy.requires_conformance && !roles.has("conformance")) problems.push(`profile ${JSON.stringify(profileName)} requires conformance.json`);
  if (profileName === "plugin" && manifest["pack_digest"] === null) problems.push("profile 'plugin' requires pack_digest");
  else if (profileName !== "plugin" && manifest["pack_digest"] !== null) problems.push(`profile ${JSON.stringify(profileName)} must not carry a plugin pack_digest`);
  if (manifest["pack_digest"] !== null && !isHex64(manifest["pack_digest"])) problems.push("$.pack_digest: expected 64 lowercase hexadecimal digits or null");
  if (!policy.allows_images && Array.isArray(manifest["images"]) && manifest["images"].length > 0) problems.push(`profile ${JSON.stringify(profileName)} does not allow image targets`);
  const requiredCategories = [...policy.required_checks];
  if (special !== void 0) {
    for (const requiredRole of special.required_roles) {
      if (!roles.has(requiredRole)) {
        if (requiredRole === "generator") problems.push(`repository '${repository}' requires template generator evidence`);
        else if (requiredRole === "module") problems.push(`repository '${repository}' requires a standalone conformance module`);
        else problems.push(`repository '${repository}' requires a '${requiredRole}' artifact`);
      }
    }
    requiredCategories.push(...special.required_checks);
  }
  for (const category of [...new Set(requiredCategories)]) {
    if (!seenCheckCategories.has(category)) problems.push(`profile '${profileName}' requires independent successful check evidence for category '${category}'`);
  }
  const images = manifest["images"];
  if (!Array.isArray(images)) problems.push("$.images: expected a list");
  else {
    const seenImages = /* @__PURE__ */ new Set();
    for (const [index, image] of images.entries()) {
      const path = `$.images[${index}]`;
      if (!closedObject(image, path, ["target", "name", "digest"], problems)) continue;
      if (!isTarget(image["target"])) problems.push(`${path}.target: does not match a target name`);
      else if (!targetSet.has(image["target"])) problems.push(`${path}.target: ${JSON.stringify(image["target"])} is not declared in targets`);
      if (!isGhcrName(image["name"])) problems.push(`${path}.name: expected a lowercase ghcr.io image name`);
      if (!isImageDigest(image["digest"])) problems.push(`${path}.digest: expected sha256 followed by 64 lowercase hex characters`);
      if (typeof image["target"] === "string" && typeof image["name"] === "string") {
        const key = `${image["target"]}\0${image["name"]}`;
        if (seenImages.has(key)) problems.push(`${path}: duplicate image target ${JSON.stringify([image["target"], image["name"]])}`);
        seenImages.add(key);
      }
    }
  }
  const dependencies = manifest["dependencies"];
  const seenDependencies = /* @__PURE__ */ new Set();
  if (!Array.isArray(dependencies)) problems.push("$.dependencies: expected a list");
  else {
    for (const [index, dependency] of dependencies.entries()) {
      const path = `$.dependencies[${index}]`;
      if (!closedObject(dependency, path, ["name", "version"], problems)) continue;
      if (!isNonEmpty(dependency["name"]) || !isNonEmpty(dependency["version"])) problems.push(`${path}: name and version must not be blank`);
      if (typeof dependency["name"] === "string" && typeof dependency["version"] === "string") {
        const key = `${dependency["name"]}\0${dependency["version"]}`;
        if (seenDependencies.has(key)) problems.push(`${path}: duplicate dependency ${JSON.stringify([dependency["name"], dependency["version"]])}`);
        seenDependencies.add(key);
      }
    }
  }
  const sbom = manifest["sbom"];
  const sbomFiles = Array.isArray(files) ? files.filter((entry) => entry["role"] === "sbom") : [];
  if (sbom !== null) {
    if (!closedObject(sbom, "$.sbom", ["file", "bom_format", "spec_version", "components"], problems)) {
    } else {
      if (typeof sbom["file"] !== "string" || !filesByName.has(sbom["file"]) || filesByName.get(sbom["file"])?.["role"] !== "sbom") problems.push("$.sbom.file: must name a file with role 'sbom'");
      if (sbom["bom_format"] !== "CycloneDX") problems.push("$.sbom.bom_format: must equal 'CycloneDX'");
      if (typeof sbom["spec_version"] !== "string" || !["1.4", "1.5", "1.6"].includes(sbom["spec_version"])) problems.push("$.sbom.spec_version: is not one of 1.4, 1.5, 1.6");
      if (!Array.isArray(sbom["components"])) problems.push("$.sbom.components: expected a list");
      else {
        const components = /* @__PURE__ */ new Set();
        for (const [index, component] of sbom["components"].entries()) {
          const path = `$.sbom.components[${index}]`;
          if (!closedObject(component, path, ["type", "name", "version"], problems)) continue;
          if (typeof component["type"] !== "string" || !CYCLONEDX_TYPES.includes(component["type"])) problems.push(`${path}.type: ${JSON.stringify(component["type"])} is not one of ${CYCLONEDX_TYPES.join(", ")}`);
          if (!isNonEmpty(component["name"]) || !isNonEmpty(component["version"])) problems.push(`${path}: expected non-empty name and version`);
          if (typeof component["name"] === "string" && typeof component["version"] === "string") {
            const key = `${component["name"]}\0${component["version"]}`;
            if (components.has(key)) problems.push(`${path}: duplicate component`);
            components.add(key);
          }
        }
        const expected = /* @__PURE__ */ new Set();
        if (Array.isArray(dependencies)) {
          for (const dependency of dependencies) if (typeof dependency["name"] === "string" && typeof dependency["version"] === "string") expected.add(`${dependency["name"]}\0${dependency["version"]}`);
        }
        if (!sameSet(components, expected)) {
          const missing = [...expected].filter((key) => !components.has(key)).map((key) => key.split("\0"));
          const extra = [...components].filter((key) => !expected.has(key)).map((key) => key.split("\0"));
          problems.push(`$.sbom: CycloneDX components do not match shipped dependencies (missing=${JSON.stringify(missing)}, extra=${JSON.stringify(extra)})`);
        }
      }
    }
  }
  if (policy.requires_sbom) {
    if (!roles.has("sbom") || sbom === null) problems.push(`profile ${JSON.stringify(profileName)} requires a CycloneDX SBOM and sbom metadata`);
  } else {
    if (roles.has("sbom") && sbom === null) problems.push("release carries an SBOM file without sbom metadata");
    if (sbom !== null && !roles.has("sbom")) problems.push("$.sbom: metadata names no SBOM file");
  }
  if (options.inventory !== void 0) {
    const inventoryProblems = checkInventory(options.inventory);
    problems.push(...inventoryProblems);
    if (inventoryProblems.length === 0 && plainObject(options.inventory)) {
      const entry = inventoryEntry(options.inventory, repository);
      if (entry === void 0) problems.push(`repository ${JSON.stringify(repository)} is absent from the authoritative inventory`);
      else {
        if (entry["disposition"] !== "releasing") problems.push(`repository ${JSON.stringify(repository)} is ${JSON.stringify(entry["disposition"])}, not a releasing repository`);
        if (profileName !== entry["profile"]) problems.push(`caller profile ${JSON.stringify(profileName)} is weaker or different from the authoritative profile ${JSON.stringify(entry["profile"])}`);
        const expectedTargetSet = new Set(entry["targets"].filter((item) => typeof item === "string"));
        if (!sameSet(targetSet, expectedTargetSet)) {
          const missing = [...expectedTargetSet].filter((target) => !targetSet.has(target)).sort();
          const extra = [...targetSet].filter((target) => !expectedTargetSet.has(target)).sort();
          problems.push(`release targets do not match the authoritative target set (missing=${JSON.stringify(missing)}, extra=${JSON.stringify(extra)})`);
        }
        if (!jsonEqual(source, entry["version_source"])) problems.push("release version_source contradicts the authoritative inventory version source");
        const approvedOutputs = /* @__PURE__ */ new Map();
        for (const output of entry["outputs"]) approvedOutputs.set(output.name, output);
        const observedOutputs = /* @__PURE__ */ new Map();
        if (Array.isArray(files)) {
          for (const file of files) {
            if (typeof file["name"] === "string") observedOutputs.set(file["name"], { name: file["name"], role: file["role"], target: file["target"] });
          }
        }
        const missingOutputs = [...approvedOutputs.keys()].filter((name) => !observedOutputs.has(name)).sort();
        const extraOutputs = [...observedOutputs.keys()].filter((name) => !approvedOutputs.has(name)).sort();
        if (missingOutputs.length > 0) problems.push(`inventory requires the file '${missingOutputs[0]}'`);
        if (extraOutputs.length > 0) problems.push(`release contains undeclared file '${extraOutputs[0]}' not in inventory`);
        for (const name of [...approvedOutputs.keys()].filter((key) => observedOutputs.has(key)).sort()) {
          const approved = approvedOutputs.get(name);
          const observed = observedOutputs.get(name);
          if (observed["role"] !== approved["role"]) problems.push(`file '${name}' has role ${JSON.stringify(observed["role"])}, inventory requires '${String(approved["role"])}'`);
          if (observed["target"] !== approved["target"]) problems.push(`file '${name}' has target ${JSON.stringify(observed["target"])}, inventory requires '${String(approved["target"])}'`);
        }
        const issuers = new Set(Array.isArray(entry["trusted_issuers"]) ? entry["trusted_issuers"].filter((issuer) => typeof issuer === "string") : []);
        if (issuers.size === 0) problems.push("inventory has no trusted issuer");
        if (Array.isArray(checks)) {
          for (const [index, check] of checks.entries()) {
            if (typeof check["issuer"] === "string" && !issuers.has(check["issuer"])) problems.push(`$.checks[${index}].issuer: ${JSON.stringify(check["issuer"])} is not a trusted issuer`);
          }
        }
        for (const requiredCheck of entry["required_checks"]) {
          const found = Array.isArray(checks) && checks.some((check) => check["name"] === requiredCheck.name && check["issuer"] === requiredCheck.issuer && check["category"] === requiredCheck.category);
          if (!found) problems.push(`inventory required check ${JSON.stringify([requiredCheck.name, requiredCheck.issuer, requiredCheck.category])} has no successful evidence`);
        }
        const expectedImages = /* @__PURE__ */ new Set();
        for (const image of entry["required_images"]) expectedImages.add(`${String(image["target"])}\0${String(image["name"])}\0${String(image["digest"])}`);
        const observedImages = /* @__PURE__ */ new Set();
        if (Array.isArray(images)) for (const image of images) observedImages.add(`${String(image["target"])}\0${String(image["name"])}\0${String(image["digest"])}`);
        if (!sameSet(expectedImages, observedImages)) {
          const missingImages = [...expectedImages].filter((key) => !observedImages.has(key)).sort();
          const mismatched = [...expectedImages].filter((key) => !observedImages.has(key) && [...observedImages].some((observed) => {
            const [target, name] = key.split("\0");
            const [otherTarget, otherName] = observed.split("\0");
            return target === otherTarget && name === otherName;
          })).map((key) => [key.split("\0"), [...observedImages].find((observed) => {
            const [target, name] = key.split("\0");
            const [otherTarget, otherName] = observed.split("\0");
            return target === otherTarget && name === otherName;
          }).split("\0")]);
          if (mismatched.length > 0) problems.push(`image digest mismatch against inventory evidence: ${JSON.stringify(mismatched)}`);
          else problems.push(`release images do not match inventory required images (missing=${JSON.stringify(missingImages.map((key) => key.split("\0")))})`);
        }
      }
    }
  }
  if (options.repository !== void 0 && manifest["repository"] !== options.repository) problems.push(`$.repository: ${JSON.stringify(manifest["repository"])} is not ${JSON.stringify(options.repository)}`);
  if (options.tag !== void 0 && manifest["tag"] !== options.tag) problems.push(`$.tag: ${JSON.stringify(manifest["tag"])} is not ${JSON.stringify(options.tag)}`);
  if (options.commit !== void 0 && manifest["commit"] !== options.commit) problems.push(`$.commit: ${JSON.stringify(manifest["commit"])} is not ${JSON.stringify(options.commit)}`);
  if (options.profile !== void 0 && manifest["profile"] !== options.profile) problems.push(`$.profile: ${JSON.stringify(manifest["profile"])} is not ${JSON.stringify(options.profile)}`);
  return problems;
}
function checkAssetList(value, path, options = {}) {
  const problems = [];
  if (!Array.isArray(value) || value.length < 2) {
    problems.push(`${path}: expected at least 2 item(s)`);
    return { list: void 0, assets: [], problems };
  }
  const names = /* @__PURE__ */ new Set();
  const ids = /* @__PURE__ */ new Set();
  const list = [];
  const assets = [];
  const keys = options.ids === true ? ["name", "id", "bytes", "sha256"] : ["name", "bytes", "sha256"];
  for (const [index, entry] of value.entries()) {
    const at = `${path}[${index}]`;
    if (!closedObject(entry, at, keys, problems)) continue;
    const name = entry["name"];
    if (!isSafeName(name)) problems.push(`${at}.name: ${JSON.stringify(name)} does not match a safe release name`);
    else if (options.forbidden?.includes(name)) problems.push(`${at}.name: ${JSON.stringify(name)} is a post-seal approval, receipt or tag file and belongs outside the sealed payload`);
    else if (names.has(name)) problems.push(`${at}.name: duplicate asset name ${JSON.stringify(name)}`);
    if (typeof name === "string") names.add(name);
    if (!isInt(entry["bytes"]) || entry["bytes"] < 0) problems.push(`${at}.bytes: expected a non-negative integer`);
    if (!isHex64(entry["sha256"])) problems.push(`${at}.sha256: ${JSON.stringify(entry["sha256"])} does not match 64 lowercase hexadecimal digits`);
    if (options.ids === true) {
      if (!isInt(entry["id"]) || entry["id"] < 1) problems.push(`${at}.id: expected an integer of at least 1`);
      else if (ids.has(entry["id"])) problems.push(`${at}.id: duplicate release asset id ${entry["id"]}`);
      else ids.add(entry["id"]);
    }
    if (typeof name === "string" && isInt(entry["bytes"]) && typeof entry["sha256"] === "string") list.push({ name, bytes: entry["bytes"], sha256: entry["sha256"] });
    assets.push(entry);
  }
  return { list, assets, problems };
}
function checkStagedDependency(value, what = "$") {
  const problems = [];
  if (!closedObject(value, what, ["schema", "repository", "tag", "version", "commit", "release_manifest_sha256", "assets"], problems)) return problems;
  if (value["schema"] !== STAGED_DEPENDENCY_SCHEMA) problems.push(`${what}.schema: must equal '${STAGED_DEPENDENCY_SCHEMA}'`);
  if (!isRepository(value["repository"])) problems.push(`${what}.repository: ${JSON.stringify(value["repository"])} does not match ${REPOSITORY_GRAMMAR}`);
  problems.push(...checkReleasePair(value["tag"], value["version"]));
  if (!isHex40(value["commit"])) problems.push(`${what}.commit: expected a 40-character lowercase Git commit OID`);
  if (!isHex64(value["release_manifest_sha256"])) problems.push(`${what}.release_manifest_sha256: expected 64 lowercase hexadecimal digits`);
  const assets = checkAssetList(value["assets"], `${what}.assets`, { forbidden: FORBIDDEN_BUNDLE_NAMES });
  problems.push(...assets.problems);
  const byName = new Map(assets.assets.filter((asset) => typeof asset["name"] === "string").map((asset) => [asset["name"], asset]));
  for (const required of ["release.json", "SHA256SUMS"]) {
    if (!byName.has(required)) problems.push(`${what}.assets: missing required asset '${required}'`);
  }
  const releaseAsset = byName.get("release.json");
  if (releaseAsset !== void 0 && typeof releaseAsset["sha256"] === "string" && releaseAsset["sha256"] !== value["release_manifest_sha256"]) {
    problems.push(`${what}.release_manifest_sha256: does not match the release.json asset digest`);
  }
  return problems;
}
function checkBundle(value, options = {}) {
  const problems = [];
  const keys = ["schema", "repository", "tag", "version", "commit", "profile", "channel", "workflow", "release_manifest_sha256", "files", "bundle_digest", "signing"];
  if (!closedObject(value, "$", keys, problems)) return problems;
  if (value["schema"] !== BUNDLE_SCHEMA) problems.push(`$.schema: must equal '${BUNDLE_SCHEMA}'`);
  if (!isRepository(value["repository"])) problems.push(`$.repository: ${JSON.stringify(value["repository"])} does not match ${REPOSITORY_GRAMMAR}`);
  problems.push(...checkReleasePair(value["tag"], value["version"]));
  if (!isHex40(value["commit"])) problems.push("$.commit: expected a 40-character lowercase Git commit OID");
  if (typeof value["profile"] !== "string" || !RELEASE_PROFILES.includes(value["profile"])) problems.push(`$.profile: ${JSON.stringify(value["profile"])} is not one of ${RELEASE_PROFILES.join(", ")}`);
  if (value["channel"] !== "release") problems.push("$.channel: must equal 'release'");
  checkWorkflow(value["workflow"], "$.workflow", problems);
  if (!isHex64(value["release_manifest_sha256"])) problems.push("$.release_manifest_sha256: expected 64 lowercase hexadecimal digits");
  const assets = checkAssetList(value["files"], "$.files", { forbidden: FORBIDDEN_BUNDLE_NAMES });
  problems.push(...assets.problems);
  const files = assets.assets;
  const names = files.map((entry) => entry["name"]).filter((name) => typeof name === "string");
  if (!jsonEqual(names, [...names].sort((left, right) => left < right ? -1 : left > right ? 1 : 0))) problems.push("$.files: bundle files must be listed in sorted order");
  const byName = new Map(files.filter((entry) => typeof entry["name"] === "string").map((entry) => [entry["name"], entry]));
  for (const required of ["release.json", "SHA256SUMS"]) if (!byName.has(required)) problems.push(`$.files: missing required file '${required}'`);
  const releaseEntry = byName.get("release.json");
  if (releaseEntry !== void 0 && typeof releaseEntry["sha256"] === "string" && releaseEntry["sha256"] !== value["release_manifest_sha256"]) problems.push("$.release_manifest_sha256: does not match release.json");
  const asOf = resolveAsOf(options.asOf, problems);
  if (closedObject(value["signing"], "$.signing", ["disposition", "signature", "exception"], problems)) {
    const signing = value["signing"];
    const signature = signing["signature"];
    if (signing["disposition"] === "signed") {
      if (signature !== "SHA256SUMS.minisig" || !byName.has("SHA256SUMS.minisig")) problems.push("$.signing: signed bundle requires SHA256SUMS.minisig");
      if (signing["exception"] !== null) problems.push("$.signing.exception: contradictory exception on a signed bundle");
    } else if (signing["disposition"] === "exception") {
      if (signature !== null) problems.push("$.signing.signature: an excepted bundle must not carry a signature file");
      if (byName.has("SHA256SUMS.minisig")) problems.push("$.files: an excepted bundle must not carry SHA256SUMS.minisig");
      checkException(signing["exception"], "$.signing.exception", asOf, problems);
    } else problems.push(`$.signing.disposition: ${JSON.stringify(signing["disposition"])} is not one of ["signed", "exception"]`);
  }
  if (!isHex64(value["bundle_digest"])) problems.push("$.bundle_digest: expected 64 lowercase hexadecimal digits");
  else if (assets.list !== void 0) {
    const computed = bundleDigest(assets.list);
    if (computed !== value["bundle_digest"]) problems.push("$.bundle_digest: does not match the canonical sorted bundle files");
  }
  return problems;
}
function checkReceipt(value, options = {}) {
  const problems = [];
  const keys = ["schema", "repository", "tag", "version", "commit", "profile", "tag_object", "release", "manifest_sha256", "bundle_digest", "assets", "state", "verified_at", "verifier"];
  if (!closedObject(value, "$", keys, problems)) return problems;
  if (value["schema"] !== RECEIPT_SCHEMA) problems.push(`$.schema: must equal '${RECEIPT_SCHEMA}'`);
  if (!isRepository(value["repository"])) problems.push(`$.repository: ${JSON.stringify(value["repository"])} does not match ${REPOSITORY_GRAMMAR}`);
  problems.push(...checkReleasePair(value["tag"], value["version"]));
  if (!isHex40(value["commit"])) problems.push("$.commit: expected a 40-character lowercase Git commit OID");
  if (typeof value["profile"] !== "string" || !RELEASE_PROFILES.includes(value["profile"])) problems.push(`$.profile: ${JSON.stringify(value["profile"])} is not one of ${RELEASE_PROFILES.join(", ")}`);
  const receiptAsOf = resolveAsOf(options.asOf, problems);
  if (!isHex40(value["tag_object"])) problems.push("$.tag_object: expected a 40-character lowercase Git commit OID");
  if (!isHex64(value["manifest_sha256"])) problems.push("$.manifest_sha256: expected 64 lowercase hexadecimal digits");
  if (!isHex64(value["bundle_digest"])) problems.push("$.bundle_digest: expected 64 lowercase hexadecimal digits");
  if (typeof value["verified_at"] !== "string" || !TIMESTAMP_PATTERN.test(value["verified_at"])) problems.push("$.verified_at: expected YYYY-MM-DDTHH:MM:SSZ");
  else if (!isTimestamp(value["verified_at"])) problems.push(`$.verified_at: invalid timestamp ${JSON.stringify(value["verified_at"])}`);
  if (!isNonEmpty(value["verifier"])) problems.push("$.verifier: expected a non-empty string");
  if (typeof value["state"] !== "string" || !RECEIPT_STATES.includes(value["state"])) problems.push(`$.state: ${JSON.stringify(value["state"])} is not one of ${RECEIPT_STATES.join(", ")}`);
  const release = value["release"];
  if (closedObject(release, "$.release", ["id", "tag", "draft", "prerelease", "latest"], problems)) {
    if (!isInt(release["id"]) || release["id"] < 1) problems.push("$.release.id: expected an integer of at least 1");
    if (release["tag"] !== value["tag"]) problems.push("$.release.tag: contradicts the receipt tag");
    if (release["draft"] !== false) problems.push("$.release.draft: a published receipt must be non-draft");
    if (release["prerelease"] !== false) problems.push("$.release.prerelease: a plain release receipt must not be a prerelease");
    if (typeof release["latest"] !== "boolean") problems.push("$.release.latest: expected a boolean");
  }
  const assets = checkAssetList(value["assets"], "$.assets", { ids: true, forbidden: FORBIDDEN_BUNDLE_NAMES });
  problems.push(...assets.problems);
  const receiptAssets = assets.assets;
  const byName = new Map(receiptAssets.filter((asset) => typeof asset["name"] === "string").map((asset) => [asset["name"], asset]));
  for (const required of ["release.json", "SHA256SUMS"]) if (!byName.has(required)) problems.push(`$.assets: missing required asset ${JSON.stringify(required)}`);
  const releaseEntry = byName.get("release.json");
  if (releaseEntry !== void 0 && typeof releaseEntry["sha256"] === "string" && releaseEntry["sha256"] !== value["manifest_sha256"]) problems.push("$.manifest_sha256: does not match the release.json asset digest");
  if (assets.list !== void 0 && isHex64(value["bundle_digest"])) {
    if (bundleDigest(assets.list) !== value["bundle_digest"]) problems.push("$.bundle_digest: does not match the canonical sorted receipt asset list");
  }
  if (options.bundle !== void 0) {
    const bundleProblems = checkBundle(options.bundle, { asOf: receiptAsOf });
    problems.push(...bundleProblems);
    if (bundleProblems.length === 0 && plainObject(options.bundle)) {
      const bundle = options.bundle;
      for (const field of ["repository", "tag", "version", "commit", "profile"]) {
        if (value[field] !== bundle[field]) problems.push(`$.${field}: receipt does not match the sealed bundle`);
      }
      if (value["manifest_sha256"] !== bundle["release_manifest_sha256"]) problems.push("$.manifest_sha256: receipt does not match the sealed manifest");
      if (value["bundle_digest"] !== bundle["bundle_digest"]) problems.push("$.bundle_digest: receipt does not match the sealed bundle digest");
      const expected = /* @__PURE__ */ new Set();
      if (Array.isArray(bundle["files"])) for (const entry of bundle["files"]) expected.add(`${String(entry["name"])}\0${String(entry["bytes"])}\0${String(entry["sha256"])}`);
      const observed = /* @__PURE__ */ new Set();
      for (const entry of receiptAssets) observed.add(`${String(entry["name"])}\0${String(entry["bytes"])}\0${String(entry["sha256"])}`);
      if (!sameSet(expected, observed)) problems.push("$.assets: receipt assets do not match the sealed bundle");
      const signature = plainObject(bundle["signing"]) ? bundle["signing"]["signature"] : null;
      if (value["state"] === "verified" && typeof signature === "string" && !byName.has(signature)) problems.push("$.assets: verified receipt is missing the detached signature");
    }
  }
  return problems;
}
function checkVerifiedReceipt(value, options = {}) {
  const problems = checkReceipt(value, options);
  if (plainObject(value) && value["state"] !== "verified") problems.push(`receipt state is ${JSON.stringify(value["state"])}; only a verified, unretracted receipt is pin-eligible`);
  return problems;
}
function checkReleaseAgainstBundle(release, bundle, options = {}) {
  const problems = [...checkReleaseManifest(release, { asOf: options.asOf })];
  const bundleProblems = checkBundle(bundle, { asOf: options.asOf });
  problems.push(...bundleProblems);
  if (problems.length > 0 || !plainObject(release) || !plainObject(bundle)) return [...new Set(problems)];
  for (const field of ["repository", "tag", "version", "commit", "profile"]) {
    if (release[field] !== bundle[field]) problems.push(`$.${field}: release manifest and sealed bundle disagree`);
  }
  if (!jsonEqual(release["workflow"], bundle["workflow"])) problems.push("$.workflow: release manifest and sealed bundle disagree");
  const canonical = canonicalReleaseBytes(release);
  const canonicalSha = sha256Hex(canonical);
  const files = Array.isArray(bundle["files"]) ? bundle["files"] : [];
  const releaseEntry = files.find((entry) => entry["name"] === "release.json");
  if (releaseEntry === void 0 || bundle["release_manifest_sha256"] !== canonicalSha || releaseEntry["sha256"] !== canonicalSha || releaseEntry["bytes"] !== canonical.length) {
    problems.push("release.json canonical bytes and count do not match the sealed bundle manifest digest");
  }
  const bundlePayloads = /* @__PURE__ */ new Map();
  for (const entry of files) {
    if (["release.json", "SHA256SUMS", "SHA256SUMS.minisig"].includes(entry["name"])) continue;
    bundlePayloads.set(`${String(entry["name"])}\0${String(entry["bytes"])}\0${String(entry["sha256"])}`, String(entry["name"]));
  }
  const manifestFiles = /* @__PURE__ */ new Set();
  if (Array.isArray(release["files"])) for (const entry of release["files"]) manifestFiles.add(`${String(entry["name"])}\0${String(entry["bytes"])}\0${String(entry["sha256"])}`);
  if (!sameSet(new Set(bundlePayloads.keys()), manifestFiles)) problems.push("$.files: release manifest file list does not match the sealed payload files");
  const expectedDisposition = plainObject(release["signing"]) && release["signing"]["disposition"] === "minisign" ? "signed" : "exception";
  if (plainObject(bundle["signing"]) && bundle["signing"]["disposition"] !== expectedDisposition) problems.push("$.signing: release manifest and sealed bundle signing dispositions disagree");
  if (expectedDisposition === "exception" && !jsonEqual(plainObject(release["signing"]) ? release["signing"]["exception"] : null, plainObject(bundle["signing"]) ? bundle["signing"]["exception"] : null)) {
    problems.push("$.signing.exception: release manifest and sealed bundle exceptions disagree");
  }
  return [...new Set(problems)];
}
function checkDependencyReceipts(dependencies, receipts, options = {}) {
  if (!Array.isArray(dependencies) || !Array.isArray(receipts)) return ["dependencies and receipts must be lists"];
  const problems = [];
  const validatedDependencies = [];
  for (const [index, dependency] of dependencies.entries()) {
    const found = checkStagedDependency(dependency, `$.dependencies[${index}]`);
    problems.push(...found);
    if (found.length === 0 && plainObject(dependency)) validatedDependencies.push(dependency);
  }
  const validatedReceipts = [];
  for (const [index, receipt] of receipts.entries()) {
    const found = checkReceipt(receipt, { asOf: options.asOf });
    problems.push(...found);
    if (found.length === 0 && plainObject(receipt)) validatedReceipts.push(receipt);
  }
  const dependencyRepositories = /* @__PURE__ */ new Set();
  for (const dependency of validatedDependencies) {
    const repository = String(dependency["repository"]);
    if (dependencyRepositories.has(repository)) problems.push(`duplicate staged dependency for repository ${JSON.stringify(repository)}; one version line per repository at a time`);
    dependencyRepositories.add(repository);
  }
  const seenReceipts = /* @__PURE__ */ new Set();
  const receiptsByRepository = /* @__PURE__ */ new Map();
  for (const receipt of validatedReceipts) {
    const repository = String(receipt["repository"]);
    if (seenReceipts.has(repository)) problems.push(`duplicate receipt for repository ${JSON.stringify(repository)}`);
    seenReceipts.add(repository);
    receiptsByRepository.set(repository, receipt);
  }
  for (const repository of [...seenReceipts].filter((name) => !dependencyRepositories.has(name)).sort()) problems.push(`unexpected publication receipt for repository ${JSON.stringify(repository)} with no staged dependency`);
  for (const dependency of validatedDependencies) {
    const repository = String(dependency["repository"]);
    const receipt = receiptsByRepository.get(repository);
    if (receipt === void 0) {
      problems.push(`missing publication receipt for dependency ${JSON.stringify(repository)}`);
      continue;
    }
    if (receipt["state"] !== "verified") problems.push(`receipt for dependency ${JSON.stringify(repository)} is ${JSON.stringify(receipt["state"])}, not verified and unretracted`);
    for (const field of ["tag", "version", "commit"]) if (receipt[field] !== dependency[field]) problems.push(`receipt for dependency ${JSON.stringify(repository)} has a mismatched ${field}`);
    if (receipt["manifest_sha256"] !== dependency["release_manifest_sha256"]) problems.push(`receipt for dependency ${JSON.stringify(repository)} has a mismatched manifest digest`);
    const expected = /* @__PURE__ */ new Set();
    if (Array.isArray(dependency["assets"])) for (const asset of dependency["assets"]) expected.add(`${String(asset["name"])}\0${String(asset["bytes"])}\0${String(asset["sha256"])}`);
    const observed = /* @__PURE__ */ new Set();
    if (Array.isArray(receipt["assets"])) for (const asset of receipt["assets"]) observed.add(`${String(asset["name"])}\0${String(asset["bytes"])}\0${String(asset["sha256"])}`);
    if (!sameSet(expected, observed)) problems.push(`receipt for dependency ${JSON.stringify(repository)} has mismatched assets`);
  }
  return problems;
}
function parseSha256Sums(text) {
  if (typeof text !== "string") return { ok: false, problems: ["SHA256SUMS is not text"] };
  const problems = [];
  const entries = [];
  const names = /* @__PURE__ */ new Set();
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (line === "") continue;
    const at = `SHA256SUMS line ${index + 1}`;
    const match = /^([0-9a-f]{64}) [ *](.+)$/.exec(line);
    if (match === null) {
      problems.push(`${at} is not 64 lowercase hex digits, two spaces or a space and star, then a bare file name`);
      continue;
    }
    const sha256 = match[1];
    const name = match[2];
    if (!isSafeName(name)) {
      problems.push(`${at} names ${JSON.stringify(name)}, which does not match a safe bare file name`);
      continue;
    }
    if (names.has(name)) {
      problems.push(`${at} lists ${JSON.stringify(name)} again`);
      continue;
    }
    names.add(name);
    entries.push({ name, sha256 });
  }
  if (entries.length === 0 && problems.length === 0) problems.push("SHA256SUMS lists no file");
  return problems.length === 0 ? { ok: true, entries } : { ok: false, problems };
}
function checkStagedFiles(pin, files, releaseManifest, sumsText, options = {}) {
  const problems = checkStagedDependency(pin);
  if (problems.length > 0) return problems;
  const dependency = pin;
  const expected = /* @__PURE__ */ new Map();
  for (const asset of dependency.assets) expected.set(asset.name, asset);
  for (const name of Object.keys(files).sort()) {
    if (!expected.has(name)) problems.push(`staged directory has unexpected file ${JSON.stringify(name)}`);
  }
  for (const [name, wanted] of expected) {
    const actual = files[name];
    if (actual === void 0) {
      problems.push(`staged directory is missing ${JSON.stringify(name)}`);
      continue;
    }
    if (actual.bytes !== wanted.bytes) problems.push(`staged file ${JSON.stringify(name)} is ${actual.bytes} bytes, not ${wanted.bytes}`);
    if (actual.sha256 !== wanted.sha256) problems.push(`staged file ${JSON.stringify(name)} SHA-256 is ${actual.sha256}, not ${wanted.sha256}`);
  }
  const canonicalProblems = checkReleaseManifest(releaseManifest, {
    repository: dependency.repository,
    tag: dependency.tag,
    commit: dependency.commit,
    asOf: options.asOf
  });
  problems.push(...canonicalProblems);
  if (canonicalProblems.length === 0 && plainObject(releaseManifest)) {
    if (releaseManifest["version"] !== dependency.version) problems.push(`release manifest version ${JSON.stringify(releaseManifest["version"])} is not ${JSON.stringify(dependency.version)}`);
    const canonical = canonicalReleaseBytes(releaseManifest);
    const canonicalSha = sha256Hex(canonical);
    if (canonicalSha !== dependency.release_manifest_sha256) problems.push("release.json canonical bytes do not match release_manifest_sha256");
    const releaseFile = files["release.json"];
    if (releaseFile !== void 0 && (releaseFile.sha256 !== canonicalSha || releaseFile.bytes !== canonical.length)) problems.push("staged release.json is not the canonical release manifest bytes");
    const manifestFiles = /* @__PURE__ */ new Map();
    if (Array.isArray(releaseManifest["files"])) {
      for (const entry of releaseManifest["files"]) {
        if (typeof entry["name"] === "string" && isInt(entry["bytes"]) && typeof entry["sha256"] === "string") manifestFiles.set(entry["name"], { name: entry["name"], bytes: entry["bytes"], sha256: entry["sha256"] });
      }
    }
    const payloads = dependency.assets.filter((asset) => asset.name !== "release.json" && asset.name !== "SHA256SUMS" && asset.name !== "SHA256SUMS.minisig");
    if (manifestFiles.size !== payloads.length) problems.push("release manifest file list does not match the staged payload assets");
    for (const payload of payloads) {
      const declared = manifestFiles.get(payload.name);
      if (declared === void 0) problems.push(`release manifest does not list payload ${payload.name}`);
      else if (declared.bytes !== payload.bytes || declared.sha256 !== payload.sha256) problems.push(`release manifest digest for ${payload.name} differs from the staged asset`);
    }
    for (const name of manifestFiles.keys()) {
      if (!payloads.some((payload) => payload.name === name)) problems.push(`release manifest lists ${name}, which is not a staged payload asset`);
    }
    if (sumsText === void 0) problems.push("staged directory is missing SHA256SUMS");
    else {
      const sumsAsset = expected.get("SHA256SUMS");
      const sumsBytes = Buffer.from(sumsText, "utf8");
      if (sumsAsset === void 0 || sumsBytes.length !== sumsAsset.bytes || sha256Hex(sumsBytes) !== sumsAsset.sha256) {
        problems.push("SHA256SUMS bytes do not match the lock's SHA256SUMS asset digest");
      }
      const parsed = parseSha256Sums(sumsText);
      if (!parsed.ok) problems.push(...parsed.problems);
      else {
        const expectedNames = /* @__PURE__ */ new Set(["release.json", ...manifestFiles.keys()]);
        const actualNames = new Set(parsed.entries.map((entry) => entry.name));
        for (const name of expectedNames) if (!actualNames.has(name)) problems.push(`SHA256SUMS does not cover ${name}`);
        for (const name of actualNames) if (!expectedNames.has(name)) problems.push(`SHA256SUMS lists ${name}, which is not a payload or release.json`);
        for (const entry of parsed.entries) {
          const actual = files[entry.name];
          if (actual === void 0) problems.push(`SHA256SUMS lists ${entry.name}, which is not staged`);
          else if (actual.sha256 !== entry.sha256) problems.push(`SHA256SUMS digest for ${entry.name} is ${entry.sha256}, not the staged ${actual.sha256}`);
        }
      }
    }
  }
  return [...new Set(problems)];
}
function verifyStagedDirectory(pin, directory, options = {}) {
  const problems = checkStagedDependency(pin);
  if (problems.length > 0) return problems;
  const dependency = pin;
  let entries;
  try {
    entries = readdirSync(directory).sort();
  } catch (error) {
    return [`staged directory ${directory} is not readable: ${error instanceof Error ? error.message : String(error)}`];
  }
  const files = {};
  const expected = /* @__PURE__ */ new Map();
  for (const asset of dependency.assets) expected.set(asset.name, asset);
  for (const name of entries) {
    const path = join(directory, name);
    let stat;
    try {
      stat = lstatSync(path);
    } catch (error) {
      problems.push(`staged entry ${JSON.stringify(name)} is not readable: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (!stat.isFile() || stat.isSymbolicLink()) {
      problems.push(`staged entry ${JSON.stringify(name)} is not a regular file`);
      continue;
    }
    if (!isSafeName(name)) {
      problems.push(`staged entry has unsafe name ${JSON.stringify(name)}`);
      continue;
    }
    if (!expected.has(name)) {
      problems.push(`staged directory has unexpected file ${JSON.stringify(name)}`);
      continue;
    }
    files[name] = fileDigest(path, name);
  }
  let releaseManifest;
  try {
    const raw = readFileSync(join(directory, "release.json"));
    releaseManifest = JSON.parse(raw.toString("utf8"));
    if (plainObject(releaseManifest)) {
      const canonical = canonicalReleaseBytes(releaseManifest);
      if (!raw.equals(canonical)) problems.push("staged release.json is not the canonical UTF-8 release manifest bytes with one final newline");
    }
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
      problems.push(`staged release.json is not readable JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  let sumsText;
  try {
    sumsText = readFileSync(join(directory, "SHA256SUMS"), "utf8");
  } catch {
  }
  problems.push(...checkStagedFiles(dependency, files, releaseManifest, sumsText, options));
  return [...new Set(problems)];
}
function stagedLockFromDirectory(directory, identity) {
  const manifestPath = join(directory, "release.json");
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    throw new Error(`${directory} has no readable release.json: ${error instanceof Error ? error.message : String(error)}`);
  }
  const manifestProblems = checkReleaseManifest(manifest);
  if (manifestProblems.length > 0) throw new Error(`cannot stage release.json: ${manifestProblems.join("; ")}`);
  const record = manifest;
  if (identity?.repository !== void 0 && identity.repository !== record.repository) throw new Error("staged repository does not match release.json");
  if (identity?.tag !== void 0 && identity.tag !== record.tag) throw new Error("staged tag does not match release.json");
  if (identity?.version !== void 0 && identity.version !== record.version) throw new Error("staged version does not match release.json");
  if (identity?.commit !== void 0 && identity.commit !== record.commit) throw new Error("staged commit does not match release.json");
  const names = readdirSync(directory).sort();
  const assets = [];
  for (const name of names) {
    if (!isSafeName(name)) throw new Error(`${directory} has unsafe file name ${JSON.stringify(name)}`);
    const stat = lstatSync(join(directory, name));
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${join(directory, name)} is not a regular file`);
    assets.push(fileDigest(join(directory, name), name));
  }
  const manifestDigest = assets.find((asset) => asset.name === "release.json");
  if (manifestDigest === void 0) throw new Error(`${directory} has no release.json`);
  const pin = {
    schema: STAGED_DEPENDENCY_SCHEMA,
    repository: record.repository,
    tag: record.tag,
    version: record.version,
    commit: record.commit,
    release_manifest_sha256: manifestDigest.sha256,
    assets
  };
  const problems = verifyStagedDirectory(pin, directory);
  if (problems.length > 0) throw new Error(`cannot stage ${record.repository} ${record.tag}: ${problems.join("; ")}`);
  return pin;
}

export {
  RELEASE_TAG_PATTERN,
  RELEASE_VERSION_PATTERN,
  COMMIT_OID_PATTERN,
  SHA256_PATTERN,
  STAGED_DEPENDENCY_SCHEMA,
  RELEASE_SCHEMA,
  BUNDLE_SCHEMA,
  RECEIPT_SCHEMA,
  RELEASE_PROFILES,
  FILE_ROLES,
  parseReleaseTag,
  parseReleaseVersion,
  isReleaseTag,
  isReleaseVersion,
  releaseTagOf,
  releaseVersionOf,
  releasePatchOf,
  compareReleaseTags,
  checkReleasePair,
  isSafeReleaseName,
  sha256Hex,
  fileDigest,
  checkFileDigest,
  canonicalReleaseBytes,
  canonicalReleaseSha256,
  canonicalBundleList,
  bundleDigest,
  checkReleaseProfile,
  checkInventory,
  checkReleaseManifest,
  checkStagedDependency,
  checkBundle,
  checkReceipt,
  checkVerifiedReceipt,
  checkReleaseAgainstBundle,
  checkDependencyReceipts,
  parseSha256Sums,
  checkStagedFiles,
  verifyStagedDirectory,
  stagedLockFromDirectory
};
