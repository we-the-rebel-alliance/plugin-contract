/**
 * The one sign-in page a plugin serves when its sign-in comes back to a browser tab (D996).
 *
 * The plugin brings its own words; an optional deployment brand supplies the mark. By default the page is neutral and
 * unbranded, so the contract and every plugin bundle stay free of product names and marks. The answer is one
 * self-contained HTML document: no external request, no script, and every caller-supplied string escaped. A brand is
 * trusted markup from the deployment's product profile, not provider text.
 */
import type { SignInBrand } from "./brand.js";
/** What the page says, and the optional brand it says it in. */
export interface SignInPageInput {
    /** The page's heading, and the tab's title. */
    readonly title: string;
    /** One sentence under the heading, in the plugin's own words. */
    readonly body: string;
    /** The deployment's brand. Omit for a neutral, unbranded page. */
    readonly brand?: SignInBrand | undefined;
}
/**
 * The page for one sign-in: the optional brand's mark on its light or dark ground, the title and the body. The title
 * is the tab's title and the heading; the body is one paragraph. When no brand is passed, the page is neutral and
 * unbranded.
 */
export declare function signInPage(input: SignInPageInput): string;
