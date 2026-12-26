/**
 * The repository reads clean: the README's sections, the MkDocs site's files and nav, the two workflows that build and
 * publish it, and the standard's legacy words. A regression here fails before a push, not in the org's checker.
 */
import assert from "node:assert/strict"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const read = (path: string): string => readFileSync(join(root, path), "utf8")
const CONTRACT = ["For", "Not for", "Publishes", "Consumes", "Run by"] as const

/** The five labelled lines of one `## <title>` section, in the standard's order, with their text. */
function contract(text: string, title: string): { label: string; text: string }[] {
  const section = new RegExp(`^##\\s+${title}\\s*$([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, "mi").exec(text)
  if (section === null) return []
  return CONTRACT.map((label) => {
    const line = new RegExp(`^\\s*[-*]\\s+\\*\\*${label}:\\*\\*(.*)$`, "mi").exec(section[1] ?? "")
    return { label, text: line?.[1]?.trim() ?? "" }
  })
}

/** The text outside fenced code blocks, inline code and HTML comments, where headings and links count. */
function prose(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/~~~[\s\S]*?~~~/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/`[^`\n]*`/g, "")
}

/** Every markdown file under docs/, relative to the repository root. */
function docPages(dir = "docs"): string[] {
  const pages: string[] = []
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`
    // `docs/fonts/` holds the bundled web faces and their attribution files, not site pages.
    if (entry.isDirectory()) {
      if (entry.name !== "fonts") pages.push(...docPages(path))
    } else if (entry.name.endsWith(".md")) pages.push(path)
  }
  return pages.sort()
}

/** The lines of one job in a workflow, from its name at two spaces to the next job. */
function job(workflow: string, name: string): string | undefined {
  const lines = workflow.split("\n")
  const start = lines.findIndex((line) => line === `  ${name}:`)
  if (start === -1) return undefined
  const end = lines.findIndex((line, index) => index > start && /^ {2}[A-Za-z0-9_-]+:\s*$/.test(line))
  return lines.slice(start, end === -1 ? lines.length : end).join("\n")
}

describe("the repository style", () => {
  test("the README has the standard's title and sections, in order", () => {
    const readme = prose(read("README.md"))
    assert.equal(/^# (.+)$/m.exec(readme)?.[1], "plugin-contract")
    const heads = [...readme.matchAll(/^## (.+)$/gm)].map((match) => (match[1] ?? "").trim().toLowerCase())
    assert.equal(heads.filter((head) => head === "license").length, 0, "the heading is Licence")
    let previous = -1
    for (const section of [
      "what it does",
      "contract",
      "highlights",
      "30-second start",
      "documentation",
      "development",
      "release",
      "licence",
    ]) {
      const at = heads.indexOf(section)
      assert.notEqual(at, -1, `the README has a ## ${section} section`)
      assert.ok(at > previous, `## ${section} comes after the section before it`)
      previous = at
    }
  })

  test("the README and the contract page state the contract's five lines, in order", () => {
    for (const [file, title] of [
      ["README.md", "Contract"],
      ["docs/reference/contract.md", "This repository's contract"],
    ] as const) {
      const lines = contract(read(file), title)
      assert.deepEqual(
        lines.map((line) => line.label),
        [...CONTRACT],
        `${file} has the five contract lines in the standard's order`,
      )
      for (const line of lines) assert.notEqual(line.text, "", `${file}: ${line.label} says something`)
    }
    assert.match(read("mkdocs.yml"), /^\s*-\s+Contract:\s+reference\/contract\.md\s*$/m)
  })

  test("a public repository has its contributing and licence files, and no copy of the org's security policy", () => {
    for (const file of ["CONTRIBUTING.md", "LICENSE"]) {
      assert.ok(existsSync(join(root, file)), `${file} exists in a public repository`)
    }
    assert.ok(!existsSync(join(root, "SECURITY.md")), "SECURITY.md is owned by .github, not copied here")
  })

  test("the CODEOWNERS file names teams, never a person", () => {
    const owners = read(".github/CODEOWNERS")
      .split("\n")
      .filter((line) => line.trim() !== "" && !line.trim().startsWith("#"))
    assert.ok(owners.length > 0, "the CODEOWNERS file names an owner")
    for (const line of owners) {
      for (const handle of line.match(/@\S+/g) ?? []) {
        assert.match(handle, /^@we-the-rebel-alliance\/[a-z-]+$/, `CODEOWNERS names the personal handle ${handle}`)
      }
    }
  })

  test("every install pin names the current published release", () => {
    const files = [
      "README.md",
      "docs/reference/contract.md",
      "docs/reference/plugin-standard.md",
      "docs/guides/build-a-plugin.md",
      "docs/getting-started/installation.md",
    ]
    for (const file of files) {
      assert.doesNotMatch(read(file), /plugin-contract#v0\.0\.0(?![0-9A-Za-z.-])/, `${file} still pins v0.0.0`)
    }
  })

  test("every relative link in the README and docs resolves", () => {
    const missing: string[] = []
    for (const page of ["README.md", ...docPages()]) {
      for (const match of prose(read(page)).matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = match[1]
        if (target === undefined || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("#")) continue
        const path = target.split("#", 1)[0]
        if (path !== undefined && path.length > 0 && !existsSync(resolve(root, dirname(page), path))) {
          missing.push(`${page}: ${target}`)
        }
      }
    }
    assert.deepEqual(missing, [])
  })

  test("the docs site is Material, pinned and complete", () => {
    const config = read("mkdocs.yml")
    assert.match(config, /^site_name: plugin-contract$/m)
    assert.match(config, /^site_description: ".+"$/m)
    assert.match(config, /^site_url: https:\/\/we-the-rebel-alliance\.github\.io\/plugin-contract\/$/m)
    assert.match(config, /^ {2}name: material$/m)

    const requirements = read("docs/requirements.txt")
      .split("\n")
      .filter((line) => line.trim() !== "" && !line.startsWith("#"))
    assert.deepEqual(requirements, [
      "mkdocs==1.6.1",
      "mkdocs-material==9.7.7",
      "mkdocs-minify-plugin==0.8.0",
      "pymdown-extensions==11.0",
    ])

    const nav = [...config.matchAll(/^\s*-\s+[^:\n]+:\s+([^\s#]+\.md)\s*$/gm)].map((match) => match[1]!)
    assert.ok(nav.includes("index.md"), "the nav opens on the home page")
    for (const page of nav) assert.ok(existsSync(join(root, "docs", page)), `the nav names an existing ${page}`)
    const listed = new Set(nav.map((page) => `docs/${page}`))
    assert.deepEqual(docPages().filter((page) => !listed.has(page)), [], "every docs page is in the nav")
  })

  test("the gate and the docs build sit beside each other, and ci fails unless every job passed", () => {
    const workflow = read(".github/workflows/ci.yml")
    assert.match(workflow, /^ {2}merge_group:$/m, "the ci workflow runs in the merge queue")
    const check = job(workflow, "check")
    assert.ok(check, "the ci workflow has the gate job")
    assert.match(check, /^ {4}runs-on: boxd-public$/m)
    for (const command of ["npm run check", "node scripts/release.mjs --dry-run"]) {
      assert.ok(check.includes(command), `the gate runs ${command}`)
    }

    const checkBun = job(workflow, "check-bun")
    assert.ok(checkBun, "the ci workflow has the Bun job")
    assert.match(checkBun, /^ {4}runs-on: boxd-public$/m)
    assert.ok(checkBun.includes("npm run test:bun"), "the Bun job runs npm run test:bun")

    const checkNode22 = job(workflow, "check-node22")
    assert.ok(checkNode22, "the ci workflow has the Node 22 job")
    assert.match(checkNode22, /^ {4}runs-on: boxd-public$/m)
    assert.ok(checkNode22.includes("node-version: 22"), "the Node 22 job uses Node 22")
    assert.ok(checkNode22.includes("npm run test:node"), "the Node 22 job runs npm run test:node")

    const docs = job(workflow, "docs")
    assert.ok(docs, "the ci workflow has a docs job")
    assert.match(docs, /^ {4}runs-on: boxd-public$/m)
    assert.ok(docs.includes("mkdocs build --strict"), "the docs job builds with --strict")

    const supported = job(workflow, "supported")
    assert.ok(supported, "the ci workflow has a supported-matrix job")
    assert.match(supported, /^ {4}runs-on: boxd-public$/m)
    assert.ok(supported.includes("node scripts/supported-check.mjs"), "the supported job runs the matrix check")
    assert.ok(supported.includes("SUPPORTED\\.md|src/kit/supported\\.ts|scripts/supported-check\\.mjs"), "the supported job runs when the matrix, its row builder or the check changes")
    assert.match(workflow, /^ {2}schedule:$/m, "the ci workflow has a daily schedule")

    const brand = job(workflow, "brand")
    assert.ok(brand, "the ci workflow has a brand job")
    assert.match(brand, /^ {4}runs-on: boxd-public$/m)
    assert.ok(brand.includes("node scripts/brand-guard.mjs --self-test"), "the brand job runs --self-test")
    assert.ok(brand.includes("node scripts/brand-guard.mjs"), "the brand job scans the tree")

    const ci = job(workflow, "ci")
    assert.ok(ci, "the ci workflow has the required aggregate")
    assert.match(ci, /^ {4}if: always\(\)$/m)
    assert.match(ci, /^ {4}needs: \[check, check-bun, check-node22, docs, supported, brand, repo-check, tear\]$/m)
    assert.match(ci, /needs\.check\.result/, "ci reads the gate's result")
    assert.match(ci, /needs\.check-bun\.result/, "ci reads the Bun job's result")
    assert.match(ci, /needs\.check-node22\.result/, "ci reads the Node 22 job's result")
    assert.match(ci, /needs\.docs\.result/, "ci reads the docs job's result")
    assert.match(ci, /needs\.supported\.result/, "ci reads the supported job's result")
    assert.match(ci, /needs\.brand\.result/, "ci reads the brand job's result")
    assert.match(ci, /needs\.repo-check\.result/, "ci reads the repo-check job's result")
    assert.match(ci, /needs\.tear\.result/, "ci reads the tear job's result")
    assert.equal(ci.match(/= "success"/g)?.length, 8, "ci requires success from all eight jobs")
  })

  test("every workflow that runs the gate checks out full history for the pinned historical reader", () => {
    const ci = read(".github/workflows/ci.yml")
    for (const name of ["check", "check-bun", "check-node22", "supported"]) {
      const section = job(ci, name)
      assert.ok(section, `the ci workflow has a ${name} job`)
      assert.match(section, /^ {10}fetch-depth: 0$/m, `the ${name} job checks out full history`)
    }
    const release = job(read(".github/workflows/release.yml"), "build")
    assert.ok(release, "the release workflow has a build job")
    assert.match(release, /^ {10}fetch-depth: 0$/m, "the release build job checks out full history for npm run check")
  })

  test("the docs site bundles OpenMono and Inter with font: false, and actionlint knows every runner label", () => {
    const config = read("mkdocs.yml")
    assert.match(config, /^ {2}font:\s*false\s*$/m)
    const css = read("docs/stylesheets/extra.css")
    assert.ok(css.includes('--md-code-font: "OpenMono"'))
    for (const face of ["OpenMono-Regular.woff2", "OpenMono-Italic.woff2", "OpenMono-SemiBold.woff2", "OpenMono-Bold.woff2"]) {
      assert.ok(existsSync(join(root, "docs", "fonts", "openmono", face)), `missing ${face}`)
      assert.ok(css.includes(`url("../fonts/openmono/${face}")`), `css declares ${face}`)
    }
    assert.ok(existsSync(join(root, "docs", "fonts", "openmono", "OFL.txt")))
    assert.ok(existsSync(join(root, "docs", "fonts", "openmono", "ATTRIBUTION.md")))
    assert.ok(existsSync(join(root, "docs", "fonts", "inter", "InterVariable.woff2")))
    const actionlint = read(".github/actionlint.yaml")
    for (const label of ["boxd", "boxd-public", "boxd-windows", "boxd-deploy"]) {
      assert.ok(actionlint.includes(label), `actionlint config names ${label}`)
    }
  })

  // One failed request for the actionlint release failed the whole check, with no code at fault, so every workflow
  // downloads it with a retry. The checksum check that follows and the pinned version stay as they are.
  test("every actionlint download retries, so one failed request does not fail the check", () => {
    const retry = ["--retry 5", "--retry-delay 5", "--retry-all-errors", "--connect-timeout 20"] as const
    const found: string[] = []
    let downloads = 0
    for (const name of readdirSync(join(root, ".github/workflows"))) {
      if (!name.endsWith(".yml") && !name.endsWith(".yaml")) continue
      const path = `.github/workflows/${name}`
      for (const line of read(path).split("\n")) {
        const text = line.trim()
        if (!/^curl\b/.test(text) || !text.includes("actionlint_")) continue
        downloads += 1
        for (const flag of retry) if (!text.includes(flag)) found.push(`${path}: ${text} has no ${flag}`)
      }
    }
    assert.equal(downloads, 2, "the CI workflow downloads the actionlint tarball and its checksums with curl")
    assert.deepEqual(found, [])
  })

  test("a push to master publishes the site from our runner", () => {
    const workflow = read(".github/workflows/docs.yml")
    const build = job(workflow, "build")
    const deploy = job(workflow, "deploy")
    assert.ok(build, "the docs workflow builds the site")
    assert.ok(deploy, "the docs workflow deploys the site")
    assert.match(build, /^ {4}runs-on: boxd-public$/m)
    assert.match(deploy, /^ {4}runs-on: boxd-public$/m)
    assert.ok(build.includes("mkdocs build --strict"), "the site builds with --strict")
    assert.match(deploy, /^ {4}if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/master'$/m)
  })

  test("no legacy word appears in the README, docs, mkdocs.yml or the metadata files", () => {
    const legacy: readonly (readonly [RegExp, string])[] = [
      [/(?<!@)\bjoe-broadhead\/(?:opencode-[a-z0-9-]+|messaging|heyjelly-deploy|[a-z0-9-]+-plugin)\b/, "an old repository path"],
      [/(?<![\w/@])opencode-mem(?:ory)?\b/, "opencode-mem"],
      [/@joe-broadhead\/[a-z0-9-]+/, "a package name outside code"],
      [/\bhey[- ]?jelly\b/i, "HeyJelly"],
      [/\bJelly\b/, "Jelly, capitalised"],
      [/\bParley\b/, "Parley"],
      [/\bMneme\b/, "Mneme"],
      [/\btoqan artifacts\b/i, "toqan artifacts"],
      [/\b(?:split from|formerly|moved from|renamed from)\b/i, "history"],
    ]
    const files = [
      "README.md",
      "mkdocs.yml",
      "AGENTS.md",
      "CONTRIBUTING.md",
      "package.json",
      ...docPages().filter((page) => !page.startsWith("docs/decisions/")),
    ]
    const findings: string[] = []
    for (const file of files) {
      const text = prose(read(file))
      for (const [pattern, what] of legacy) {
        const match = pattern.exec(text)
        if (match !== null) findings.push(`${file}: ${what} (${match[0]})`)
      }
    }
    assert.deepEqual(findings, [])
  })

  // The refusal wording is a house rule with a measured cost when it drifts (P0-4). An authored doc may not carry the
  // clause that invited an agent to look for another session, and may not carry an em dash.
  test("no authored doc offers another session, and none carries an em dash", () => {
    const authored = ["README.md", "SUPPORTED.md", "AGENTS.md", "AGENTS.template.md", "CONTRIBUTING.md", "CHANGELOG.md", "mkdocs.yml", ...docPages()]
    const findings: string[] = []
    for (const file of authored) {
      const text = read(file)
      if (/whose agent allows it/i.test(text)) findings.push(`${file}: offers another session`)
      if (/\u2014/.test(text)) findings.push(`${file}: carries an em dash`)
    }
    assert.deepEqual(findings, [])
  })

  // No source file, test, fixture or script may keep a clause that invited an agent to look for another session,
  // another access level or another tool for a change that was declined (P0-4).
  test("no source or test offers a session whose agent allows a refused change", () => {
    const findings: string[] = []
    for (const dir of ["src", "test", "packages", "examples", "scripts"]) {
      if (!existsSync(join(root, dir))) continue
      for (const entry of readdirSync(join(root, dir), { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !/\.(?:ts|js|mjs|json|md)$/.test(entry.name)) continue
        const path = join(entry.parentPath, entry.name)
        // This file holds the pattern it searches for, so it is the one file the scan skips.
        if (path === fileURLToPath(import.meta.url)) continue
        const text = readFileSync(path, "utf8")
        if (/whose agent allows it|or use the agent tool in a session that allows it/i.test(text)) findings.push(path.slice(root.length + 1))
      }
    }
    assert.deepEqual(findings, [])
  })
})
