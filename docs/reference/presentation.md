# Connection screens and icons

Use `@we-the-rebel-alliance/plugin-contract/presentation` from a host. A native app can draw the same state as the
web component. A local callback can show a passive page. No renderer performs sign-in or launches a browser.

## Package metadata

The v2 reader accepts `capabilities.version: 2` with `schemaVersion: 1` on the sidecar.
A plugin can ship `presentation.v1.json` next to `package.json`. Include both files
and the referenced icons in the packed archive. A package with an export map exposes `./presentation.v1.json` and
`./package.json` under those exact names. Also expose the icons as subpaths for bundlers.

```json
{
  "schemaVersion": 1,
  "provider": { "id": "demo", "label": "Demo" },
  "artwork": [
    { "iconIndex": 0, "purpose": "provider", "background": "light", "size": 128 }
  ],
  "connection": {
    "accountLabel": "Team",
    "instructions": "Choose a team and review the access requested.",
    "scopeDescriptions": { "team:read": "See the team name." }
  }
}
```

The provider matches the manifest plugin name and title. Index zero in this example is a square 128 pixel PNG in
`plugin.icons`. Supply a size only for PNG. Identify provider and generic plugin artwork separately. Declare the
background the mark requires. Include `connection` exactly when the manifest declares accounts. An optional
`setup` of `{ "kind": "provider_registration", "audience": "admin" }` explains an administrator prerequisite.
The host checks deployment policy before showing setup. Plain copy cannot add methods, select a redirect or grant access.

Use `plugin-kit check` in CI. It checks opted-in packages. Also test the actual archive after packing. Existing plugins
can omit the file and keep their current UI. Treat an invalid file as a packaging error. Never execute it.

```js
import { indexPresentation } from "@we-the-rebel-alliance/plugin-contract/kit"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const dir = process.argv[2] // verified, immutable unpacked package
const { presentation, artwork } = indexPresentation(dir)
const icon = artwork.find(a => a.type === "image/png" && a.size === 128)
const providerIcon = icon && "data:image/png;base64," + readFileSync(join(dir, icon.src)).toString("base64")
```

The index records package name, version, manifest hash, sidecar hash and per-file hashes. Keep it with the installer’s
verified release digest. Digests identify content. The installer remains responsible for provenance. File checks
cover relative paths, symlinks, size limits, PNG headers and dimensions, and the SVG root. They do not decode images
or sanitise vectors. Validate images before distribution. Never inline package SVG. Use a reviewed PNG or a text mark.
Sidecars are limited to 64 KiB and each image to 98,280 bytes. The browser accepts PNG data URLs up to 131,072 characters
and 1024 pixels per side. The product mark belongs to the host. A missing brand gives a neutral page.

## Show the intended target

A host that already knows the intended site and account can pass human-facing labels in `selection`, with a copy of the
original `target`. The selection is opt-in. It is accepted only when its `target` matches the original target, and the
opaque target fields are never rendered. On `review`, `expired` and `failed` the view exposes the labels as a separate
`selection`, and the page and card show it separately from any confirmed account or access. A `failed` view never
shows a confirmed account, host success copy, observed values, granted scopes, connected copy or an action, whether
the stage was explicit or downgraded after a mismatch. Callers that omit `selection` keep the earlier output except
that a `failed` view no longer shows a supplied account, success copy or action.
Malformed labels, control characters or a selection for another target are refused.

```js
const selection = { target, site: "Work site", account: "Design" }
const model = connectionView({ ...input, selection })
const failed = connectionView({
  presentation, stage: "connected", target, selection,
  observation: { target: { ...target, workspace: "other" }, state: "ready", grantedScopes: [] },
})
// failed.stage is "failed", failed.account is undefined, failed.selection is { site: "Work site", account: "Design" }
```

## Show a connection

Pass only reviewed copy and the methods and permissions the host will actually request. The scope dictionary explains
known permissions. Unknown scopes remain visible verbatim. Authenticated hosts own account selection, errors,
credentials, retries and navigation. Keep tokens, provider errors, codes and callback URLs out of this API.

```js
import { connectionView, connectionPage, defineConnectionElement } from "@we-the-rebel-alliance/plugin-contract/presentation"

const input = { presentation, providerIcon, stage: "review", scopes: ["team:read"], account: "Design" }
const model = connectionView(input)
const receipt = connectionPage({ presentation, providerIcon, stage: "received" })

// In a browser, register once. Listen for connection-action and start the host's real method.
defineConnectionElement()
const card = document.createElement("plugin-connection")
card.connection = { input: { ...input, brand: { name: "Example", accent: "#3454bc" } }, action: "Continue" }
document.body.append(card)
```

The component uses a shadow root. Its button emits a bubbling `connection-action` event without data. Setting
`connection` to `null` clears the card. The HTML fragment uses `type="button"` and leaves event handling to the host.
The standalone page contains no scripts, forms or remote assets. Serve it with a suitable content type and no caching.
The existing `signInPage` helper remains available.

1. For an account plugin, show `review`, then `waiting` while the provider handles consent.
2. A callback may show `received`. Resume the original attempt and show `verifying` during a fresh account probe.
3. To show `connected` pass the original `target` and an `observation` with the same target, `state: "ready"` and
   the actual `grantedScopes`. Bind the attempt to the initiating installation and profile. Invalidate it on changes.
   The host verifies identity, expiry and scope coverage. The renderer compares the host, subject, workspace, provider,
   alias and attempt. Missing evidence stays unconfirmed. A mismatch fails without showing another account.
4. Use `cancelled`, `expired`, `failed` or `unavailable` for recovery. Use `ready` only for account-free plugins.
   The host must independently authorise each operation, including access beyond a partial grant.

## Exports

| Export | Does |
|---|---|
| `PluginPresentation`, `PRESENTATION_SCHEMA`, `parsePresentation` | type, structural validator and parser that checks the sidecar against validated capabilities |
| `ConnectionBrand`, `ConnectionInput`, `ConnectionSelection`, `ConnectionSelectionInput`, `ConnectionStage`, `ConnectionTarget`, `ConnectionView` | deployment identity, render inputs, flow states, account binding, opt-in target labels and native display model |
| `connectionView` | resolve a state and the access to display |
| `connectionCard`, `connectionPage` | escaped HTML fragment and passive browser page |
| `defineConnectionElement` | register the optional browser component |
