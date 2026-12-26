// Owned private output creation, verification and rollback for staged payloads.
//
// Every file is created exclusively and tracked by inode plus its exact bytes and metadata. Success verifies the
// directory identity, the exact file set and every file's identity and bytes. Rollback never unlinks directly from
// the output path: it creates a private 0700 same-filesystem quarantine directory inside the still-owned output
// directory, moves each candidate there with rename, verifies the moved inode/metadata/bytes, and verifies again
// immediately before unlinking inside quarantine. Mismatched or changed files are restored by hard link without
// overwriting any existing path, or left in quarantine; owned and external directories are removed only with
// non-recursive rmdir after identity and emptiness checks, never recursively.
//
// Residual assumption: the 0700 quarantine directory is not accessible to other users. A same-UID process could still
// race the final verify-to-unlink instruction inside quarantine, or swap the output/quarantine directory between
// separate pathname checks; those final-instant same-UID races are outside this isolation boundary.
import { chmodSync, closeSync, constants as fsConstants, fstatSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export function directoryMatches(path, identity) {
  if (identity === undefined) return false
  let stat
  try {
    stat = lstatSync(path)
  } catch {
    return false
  }
  return stat.isDirectory() && !stat.isSymbolicLink() && stat.dev === identity.dev && stat.ino === identity.ino && (stat.mode & 0o777) === identity.mode
}

function fileMatches(path, owned, includeCtime) {
  let stat
  try {
    stat = lstatSync(path)
  } catch {
    return false
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.dev !== owned.dev || stat.ino !== owned.ino) return false
  if (stat.size !== owned.size || (stat.mode & 0o777) !== owned.mode || stat.mtimeMs !== owned.mtimeMs) return false
  if (includeCtime && stat.ctimeMs !== owned.ctimeMs) return false
  try {
    return readFileSync(path).equals(owned.bytes)
  } catch {
    return false
  }
}

export function ownedFileMatches(path, owned) {
  return fileMatches(path, owned, true)
}

function movedFileMatches(path, owned) {
  // rename updates ctime even though the inode, metadata, size and bytes are the same file.
  return fileMatches(path, owned, false)
}

function restoreQuarantinedFile(movedPath, originalPath) {
  try {
    linkSync(movedPath, originalPath)
  } catch {
    // The original path is occupied or restoration failed: leave the unknown/changed bytes in quarantine.
    return
  }
  try {
    const restored = lstatSync(originalPath)
    const moved = lstatSync(movedPath)
    if (restored.dev === moved.dev && restored.ino === moved.ino) unlinkSync(movedPath)
  } catch {
    // Leave the extra quarantine link rather than risk deleting changed content.
  }
}

export function rollbackOwnedOutput(out, directoryIdentity, ownedFiles) {
  if (!directoryMatches(out, directoryIdentity)) return
  let quarantineDir
  let quarantineIdentity
  try {
    quarantineDir = mkdtempSync(join(out, ".owned-quarantine-"))
    chmodSync(quarantineDir, 0o700)
    const stat = lstatSync(quarantineDir)
    if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o700) throw new Error("quarantine directory has an unexpected identity or mode")
    quarantineIdentity = { dev: stat.dev, ino: stat.ino, mode: stat.mode & 0o777 }
  } catch {
    if (quarantineDir !== undefined) {
      try {
        rmdirSync(quarantineDir)
      } catch {
        // Leave any unexpected evidence; never delete recursively.
      }
    }
    return
  }
  for (const [index, owned] of [...ownedFiles].reverse().entries()) {
    if (!directoryMatches(out, directoryIdentity)) break
    const originalPath = join(out, owned.name)
    if (!ownedFileMatches(originalPath, owned)) continue
    const movedPath = join(quarantineDir, `owned-${index}`)
    try {
      renameSync(originalPath, movedPath)
    } catch {
      continue
    }
    if (!movedFileMatches(movedPath, owned)) {
      restoreQuarantinedFile(movedPath, originalPath)
      continue
    }
    try {
      // Re-verify after the move and immediately before removal; changed content stays quarantined.
      if (movedFileMatches(movedPath, owned)) unlinkSync(movedPath)
    } catch {
      // Leave any changed or unknown content in quarantine.
    }
  }
  if (directoryMatches(quarantineDir, quarantineIdentity)) {
    try {
      if (readdirSync(quarantineDir).length === 0 && directoryMatches(quarantineDir, quarantineIdentity)) rmdirSync(quarantineDir)
    } catch {
      // Keep quarantine evidence; never delete recursively.
    }
  }
  if (!directoryMatches(out, directoryIdentity)) return
  try {
    if (readdirSync(out).length === 0 && directoryMatches(out, directoryIdentity)) rmdirSync(out)
  } catch {
    // Keep any raced, preexisting or unexpected evidence rather than deleting recursively.
  }
}

export function createOwnedOutput(out, entries) {
  let createdOut = false
  let directoryIdentity
  const ownedFiles = []
  try {
    mkdirSync(out, { mode: 0o700 })
    createdOut = true
    chmodSync(out, 0o700)
    const directoryStat = lstatSync(out)
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink() || (directoryStat.mode & 0o777) !== 0o700) {
      throw new Error("new output directory has an unexpected identity or mode")
    }
    directoryIdentity = { dev: directoryStat.dev, ino: directoryStat.ino, mode: directoryStat.mode & 0o777 }
    for (const entry of entries) {
      if (!directoryMatches(out, directoryIdentity)) throw new Error("output directory identity changed during staging")
      const destination = join(out, entry.name)
      const bytes = entry.bytes
      const fd = openSync(destination, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0), 0o600)
      let inode
      try {
        inode = fstatSync(fd)
        writeFileSync(fd, bytes)
      } finally {
        closeSync(fd)
      }
      const pathStat = lstatSync(destination)
      if (!pathStat.isFile() || pathStat.isSymbolicLink() || pathStat.dev !== inode.dev || pathStat.ino !== inode.ino || (pathStat.mode & 0o777) !== 0o600) {
        throw new Error(`output file ${entry.name} changed identity or mode while being created`)
      }
      ownedFiles.push({
        name: entry.name,
        dev: inode.dev,
        ino: inode.ino,
        size: pathStat.size,
        mode: pathStat.mode & 0o777,
        mtimeMs: pathStat.mtimeMs,
        ctimeMs: pathStat.ctimeMs,
        bytes,
      })
      if (!directoryMatches(out, directoryIdentity)) throw new Error("output directory identity changed during staging")
    }
    return { ok: true, directoryIdentity, ownedFiles }
  } catch (error) {
    if (createdOut) rollbackOwnedOutput(out, directoryIdentity, ownedFiles)
    return { ok: false, error, directoryIdentity, ownedFiles }
  }
}

export function verifyOwnedOutput(out, directoryIdentity, ownedFiles, expectedNames) {
  if (!directoryMatches(out, directoryIdentity)) return { ok: false, error: "output directory identity changed during staging" }
  const expected = [...expectedNames].sort()
  const entries = readdirSync(out).sort()
  if (JSON.stringify(entries) !== JSON.stringify(expected)) {
    return { ok: false, error: `output directory entries changed during staging: expected ${JSON.stringify(expected)}, found ${JSON.stringify(entries)}` }
  }
  const ownedNames = ownedFiles.map((owned) => owned.name).sort()
  if (JSON.stringify(ownedNames) !== JSON.stringify(expected)) {
    return { ok: false, error: `owned output file set is incomplete: expected ${JSON.stringify(expected)}, found ${JSON.stringify(ownedNames)}` }
  }
  for (const owned of ownedFiles) {
    if (!ownedFileMatches(join(out, owned.name), owned)) {
      return { ok: false, error: `output file ${owned.name} was modified or replaced during staging` }
    }
  }
  return { ok: true }
}
