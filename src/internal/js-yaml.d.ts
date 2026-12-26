declare module "js-yaml" {
  const yaml: {
    readonly DEFAULT_SAFE_SCHEMA: unknown
    safeLoad(input: string, options?: { readonly filename?: string; readonly json?: boolean; readonly schema?: unknown }): unknown
  }
  export default yaml
}
