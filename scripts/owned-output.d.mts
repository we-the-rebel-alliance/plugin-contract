export interface DirectoryIdentity {
  readonly dev: number
  readonly ino: number
  readonly mode: number
}

export interface OwnedFile {
  readonly name: string
  readonly dev: number
  readonly ino: number
  readonly size: number
  readonly mode: number
  readonly mtimeMs: number
  readonly ctimeMs: number
  readonly bytes: Buffer
}

export interface OwnedOutputEntry {
  readonly name: string
  readonly bytes: Buffer
}

export function directoryMatches(path: string, identity: DirectoryIdentity | undefined): boolean
export function ownedFileMatches(path: string, owned: OwnedFile): boolean
export function rollbackOwnedOutput(out: string, directoryIdentity: DirectoryIdentity | undefined, ownedFiles: readonly OwnedFile[]): void
export function createOwnedOutput(out: string, entries: readonly OwnedOutputEntry[]): { readonly ok: true; readonly directoryIdentity: DirectoryIdentity; readonly ownedFiles: readonly OwnedFile[] } | { readonly ok: false; readonly error: unknown; readonly directoryIdentity: DirectoryIdentity | undefined; readonly ownedFiles: readonly OwnedFile[] }
export function verifyOwnedOutput(out: string, directoryIdentity: DirectoryIdentity | undefined, ownedFiles: readonly OwnedFile[], expectedNames: readonly string[]): { readonly ok: true } | { readonly ok: false; readonly error: string }
