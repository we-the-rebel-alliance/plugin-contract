/**
 * The default brand of the shared sign-in page (D996).
 *
 * The marks are the two horizontal lockups from the brand kit, inline SVG with no external reference: one for a light
 * ground and one for a night ground. A deployment replaces the whole brand through `signInPage`'s `brand`, so this
 * default is the only place in the package that names the brand.
 */
/** The brand a sign-in page draws: its name, and one mark for each ground. */
export interface SignInBrand {
    /** The name a person reads, and the accessible label of each mark. */
    readonly name: string;
    /** The mark for a light ground, as inline SVG markup. */
    readonly markLight: string;
    /** The mark for a dark ground, as inline SVG markup. */
    readonly markDark: string;
}
/** The default brand: the name and the two horizontal lockups, as inline SVG. */
export declare const TOQAN_BRAND: SignInBrand;
