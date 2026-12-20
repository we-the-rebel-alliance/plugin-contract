import { type ConnectionInput } from "./view.js";
/** Self-contained, passive browser return page. Only the host decides where a person goes next. */
export declare function connectionPage(input: ConnectionInput): string;
/** An embeddable fragment. The optional button has no default navigation, form or sign-in behaviour. */
export declare function connectionCard(input: ConnectionInput, action?: string): string;
