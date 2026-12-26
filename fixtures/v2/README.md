# Manifest v2 vectors

These are synthetic JSON inputs. Use the same files in TypeScript and Rust.

- `capabilities.json` is a complete valid declaration, including a strict scope descriptor, a bare exact-set scope
  key and param bindings. `legacy.json` is a v1 declaration for the separate installation test. Each reader accepts
  only its own declaration. Scope descriptors and param bindings have strict closed fields and are part of both
  `manifestHash` and `consentHash`; a bare scope key is the exact non-independent set shorthand.
- For each row in `validation.json`, start with a fresh copy of `capabilities.json`. Walk `path` from the root.
  Interpret a component as a decimal index only when its parent is an array. Replace or add the last member with
  `value` if the row has that key, including literal null. A path component named `__proto__` adds an own JSON
  member named `__proto__`, never a prototype assignment. Otherwise delete the member. A row with `nonfinite`
  installs the named IEEE 754 value (`NaN`, `Infinity` or `-Infinity`) as the last member instead of `value`.
  Compare the full validator result with `valid`. Reject a `__proto__` member, undefined, non-finite numbers,
  inherited or exotic declarations, accessors, non-enumerable or symbol members, and any input that is not plain
  own JSON data recursively. JSON Schema alone cannot check references between declarations. Check own declared
  callable method references, read-only source, detail, suggestion, plan and preview methods, non-read action
  commits, one owning action per preview and commit, one commit method per plan, the valid metered read commit pair
  outside actions, product labels, source prefixes, nested field titles and undo rules too. A concrete `mcp:<tool>` declaration is a reviewed pass-through tool kind with its own class,
  effect, operations and optional description and input; `mcp:*` is the wildcard policy. Neither pass-through kind
  is a callable plugin gateway: it cannot be a plan, commit, action preview or commit, source method, detail method
  or suggestion method. A row marked `registration: true` must also be refused by `register` before any host
  interaction when `valid` is false.
- Valid declarations preserve every accepted JSON value through validation: `manifestHash(checked.value)` equals
  `manifestHash(input)`, `consentHash(checked.value)` equals `consentHash(input)`, canonical full JSON matches
  before any consent or registration path, and an installed package reports the same hash as its validated manifest.
- In `hashes.json` parse `canonical` to obtain the complete input. Compare both serialisations byte for byte
  with `canonical` and `consentCanonical`, then compare their SHA-256 digests with `manifestHash` and `consentHash`.
  The input bytes are the decoded strings in UTF-8, without quotes around the document or a final newline.
  Sort object keys recursively by UTF-16 code units (`encode_utf16` in Rust). Preserve array order and Unicode
  sequences. Use ECMAScript JSON escaping and number formatting. The projection retains version 2 and drops
  only `plugin.title`, `plugin.summary`, `plugin.icons` and `sources[*].service.label`.
- `identity.json` supplies host evidence separately from the manifest. Only `quill` is registered. Require the exact
  verified issuer for the tenant. Split the actor id at the first colon and preserve the nonempty subject exactly.
  `lookup` is the expected read-only key or null for unresolved attribution. A successful lookup grants no access.
  A reused alias cannot identify the workspace. Preserve opaque provider subjects such as `provider:urn:example:123`
  byte for byte. Conformance requires at least one genuine provider subject across the accepted recording, permits
  legal address-only observations on other pages, and rejects every invalid declared provider subject even beside a
  valid one; an address observation never becomes identity proof.

The examples claim no stock binary test. Empty `tested` means pending verification and blocks release.
