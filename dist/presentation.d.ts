/** Versioned package metadata, a native view model and two browser surfaces. */
export { parsePresentation, PRESENTATION_SCHEMA } from "./presentation/schema.js";
export type { PluginPresentation } from "./presentation/schema.js";
export { connectionView } from "./presentation/view.js";
export type { ConnectionBrand, ConnectionInput, ConnectionSelection, ConnectionSelectionInput, ConnectionStage, ConnectionTarget, ConnectionView, } from "./presentation/view.js";
export { connectionCard, connectionPage } from "./presentation/render.js";
export { defineConnectionElement } from "./presentation/element.js";
