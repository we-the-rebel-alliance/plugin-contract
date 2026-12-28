// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.10. Built by scripts/build.mjs; do not edit.

// src/grant/text.ts
var CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
var ACCOUNT_ALIAS = /^[a-z][a-z0-9_]{0,31}$/;
var KID = /^[A-Za-z0-9._:-]{1,64}$/;
var JTI = /^[A-Za-z0-9._:-]{1,128}$/;
var HASH = /^sha256:[0-9a-f]{64}$/;
function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function surrogateProblem(text) {
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    if (unit >= 55296 && unit <= 56319) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 56320 && next <= 57343)) return "holds a lone surrogate";
      index++;
    } else if (unit >= 56320 && unit <= 57343) {
      return "holds a lone surrogate";
    }
  }
  return void 0;
}
function textProblem(value, what, max = 200) {
  if (typeof value !== "string") return `${what} is not a string`;
  if (value.length === 0) return `${what} is empty`;
  if (value.length > max) return `${what} is over ${max} characters`;
  if (CONTROL.test(value)) return `${what} holds a control character`;
  const surrogate = surrogateProblem(value);
  if (surrogate !== void 0) return `${what} ${surrogate}`;
  return void 0;
}
function accountProblem(value) {
  const text = textProblem(value, "the account", 32);
  if (text !== void 0) return text;
  return ACCOUNT_ALIAS.test(value) ? void 0 : "the account is not an alias: lowercase letters, digits and underscores, starting with a letter";
}
function kidProblem(value) {
  const text = textProblem(value, "the key id", 64);
  if (text !== void 0) return text;
  return KID.test(value) ? void 0 : "the key id holds a character other than letters, digits, dot, underscore, colon or hyphen";
}
function jtiProblem(value) {
  const text = textProblem(value, "the grant id", 128);
  if (text !== void 0) return text;
  return JTI.test(value) ? void 0 : "the grant id holds a character other than letters, digits, dot, underscore, colon or hyphen";
}
function hashProblem(value, what) {
  return typeof value === "string" && HASH.test(value) ? void 0 : `${what} is not a sha256:<64 lowercase hex digits> hash`;
}

export {
  isPlainObject,
  surrogateProblem,
  textProblem,
  accountProblem,
  kidProblem,
  jtiProblem,
  hashProblem
};
