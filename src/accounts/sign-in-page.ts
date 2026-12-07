/**
 * The one sign-in page a plugin serves when its sign-in comes back to a browser tab (D996).
 *
 * The plugin brings its own words; an optional deployment brand supplies the mark. By default the page is neutral and
 * unbranded, so the contract and every plugin bundle stay free of product names and marks. The answer is one
 * self-contained HTML document: no external request, no script, and every caller-supplied string escaped. A brand is
 * trusted markup from the deployment's product profile, not provider text.
 */
import type { SignInBrand } from "./brand.ts"

/** What the page says, and the optional brand it says it in. */
export interface SignInPageInput {
  /** The page's heading, and the tab's title. */
  readonly title: string
  /** One sentence under the heading, in the plugin's own words. */
  readonly body: string
  /** The deployment's brand. Omit for a neutral, unbranded page. */
  readonly brand?: SignInBrand | undefined
}

/** The characters that would end a text node or an attribute, as the entities that keep them text. */
const HTML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}

/** `text` as HTML text, or as a quoted attribute's value. */
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character)
}

/** One mark, with the brand's name as its `alt` and `aria-label`; a person sees only the ground's own mark. */
function markHtml(mark: string, brand: SignInBrand, ground: "light" | "dark"): string {
  return `<span class="mark mark-${ground}" role="img" alt="${escapeHtml(brand.name)}" aria-label="${escapeHtml(brand.name)}">${mark}</span>`
}

/** The page's styles: the two grounds, the two marks and one card, with nothing fetched and nothing run. */
const STYLE = `:root{color-scheme:light dark;--ground:#f4f1ec;--ink:#211d1d;--quiet:#6f6862;--line:#d4d0cb}
@media (prefers-color-scheme:dark){:root{--ground:#121110;--ink:#f4f1ec;--quiet:#b7b0a8;--line:#3a3632}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--ground);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:100%;max-width:28rem;padding:36px 32px;border:1px solid var(--line)}
.brand{min-height:44px;margin-bottom:26px}
.mark{display:none}
.mark-light{display:block}
.mark svg,.mark img{display:block;width:190px;height:auto}
@media (prefers-color-scheme:dark){.mark-light{display:none}.mark-dark{display:block}}
h1{margin:0 0 10px;font-size:28px;font-weight:400;line-height:1.2;letter-spacing:-.01em}
p{margin:0;max-width:38ch;color:var(--quiet);white-space:pre-line}
@media (max-width:480px){body{padding:16px;place-items:start center}main{padding:28px 8px;border:0}h1{font-size:24px}}`

/**
 * The page for one sign-in: the optional brand's mark on its light or dark ground, the title and the body. The title
 * is the tab's title and the heading; the body is one paragraph. When no brand is passed, the page is neutral and
 * unbranded.
 */
export function signInPage(input: SignInPageInput): string {
  const brand = input.brand
  const title = escapeHtml(input.title)
  const brandBlock =
    brand === undefined
      ? ""
      : `<div class="brand">\n${markHtml(brand.markLight, brand, "light")}\n${markHtml(brand.markDark, brand, "dark")}\n</div>\n`
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${brandBlock}<h1>${title}</h1>
<p>${escapeHtml(input.body)}</p>
</main>
</body>
</html>
`
}
