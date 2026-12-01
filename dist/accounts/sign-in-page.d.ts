/**
 * The one sign-in page a plugin serves when its sign-in comes back to a browser tab (D996).
 *
 * The plugin brings its own words; the mark, the grounds and the layout are the deployment's brand. The answer is one
 * self-contained HTML document: no external request, no script, and every caller-supplied string escaped. A brand is
 * trusted markup from the deployment's product profile, not provider text.
 */
import { type SignInBrand } from "./brand.js";
/** What the page says, and the brand it says it in. */
export interface SignInPageInput {
    /** The page's heading, and the tab's title. */
    readonly title: string;
    /** One sentence under the heading, in the plugin's own words. */
    readonly body: string;
    /** The deployment's brand. Default: `TOQAN_BRAND`. */
    readonly brand?: SignInBrand | undefined;
}
/**
 * The page for one sign-in: the brand's mark on its light or dark ground, the title and the body. The title is the
 * tab's title and the heading; the body is one paragraph. Nothing else of ours is named.
 */
export declare function signInPage(input: SignInPageInput): string;
