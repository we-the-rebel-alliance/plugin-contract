// @we-the-rebel-alliance/plugin-contract 0.0.0-beta. Built by scripts/build.mjs; do not edit.
import {
  SHORTFALL_FIXES,
  redactReason
} from "./chunk-VV6RAEBH.js";

// src/internal/shortfall.ts
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function shortfallOf(value) {
  if (!plain(value)) return void 0;
  const what = value["what"];
  const fix = value["fix"];
  if (typeof what !== "string" || what.trim() === "" || !SHORTFALL_FIXES.includes(fix)) return void 0;
  const signIn = value["signIn"];
  if (signIn !== void 0 && !plain(signIn)) return void 0;
  return { what: redactReason(what), fix, ...signIn === void 0 ? {} : { signIn } };
}

export {
  shortfallOf
};
