import { type Plugin } from "./plugin.js";
import type { Finding } from "./types.js";
/** Index an unpacked, immutable package without loading plugin code or returning any SVG markup. */
export declare function indexPresentation(dir: string): {
    name: string;
    version: string;
    manifestHash: string;
    presentationHash: string;
    presentation: import("../presentation/schema.js").PluginPresentation;
    artwork: {
        src: string;
        type: string;
        bytes: number;
        hash: string;
        iconIndex: number;
        purpose: "plugin" | "provider";
        background: "light" | "dark" | "either";
        size?: number | undefined;
    }[];
};
/** Existing plugins opt in by shipping the sidecar or declaring the subpath. */
export declare function presentationFindings(plugin: Plugin): Finding[];
