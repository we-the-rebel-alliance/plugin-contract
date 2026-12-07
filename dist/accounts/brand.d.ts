/**
 * The brand shape a deployment passes to the shared sign-in page (D996).
 *
 * The contract stays strictly brand-neutral and ships no product name or mark of its own. A deployment passes its own
 * `SignInBrand` (inline SVG marks for light and dark grounds) through `signInPage`'s `brand` option when it wants its
 * mark on the callback page.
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
