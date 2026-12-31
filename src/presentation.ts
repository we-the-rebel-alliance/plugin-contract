/** Versioned package metadata, a native view model and two browser surfaces. */
export { parsePresentation, PRESENTATION_SCHEMA } from "./presentation/schema.ts"
export type { PluginPresentation } from "./presentation/schema.ts"
export { connectionView } from "./presentation/view.ts"
export type {
  ConnectionBrand, ConnectionInput, ConnectionSelection, ConnectionSelectionInput, ConnectionStage, ConnectionTarget, ConnectionView,
} from "./presentation/view.ts"
export { connectionCard, connectionPage } from "./presentation/render.ts"
export { defineConnectionElement } from "./presentation/element.ts"
