import assert from "node:assert/strict"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { readInstalledManifest, type Manifest } from "../src/manifest.ts"
import { FrontmatterError, parseStrictFrontmatter, stripOneTerminalLineBreak } from "../src/internal/conformance/frontmatter.ts"
import { skillsOf, staticFindings } from "../src/internal/conformance/static.ts"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..")
const fixtureDirectory = join(here, "fixtures", "fixture-plugin")
const scratch = mkdtempSync(join(tmpdir(), "frontmatter-parity-"))
after(() => rmSync(scratch, { recursive: true, force: true }))
let sequence = 0
function copyFixture(): string {
  const directory = join(scratch, `fixture-${++sequence}`)
  cpSync(fixtureDirectory, directory, { recursive: true })
  return directory
}
function manifestOfFixture(): Manifest {
  const installed = readInstalledManifest(fixtureDirectory)
  assert.ok(installed.ok, installed.ok ? "" : installed.problems.join("\n"))
  return installed.value.manifest
}

describe("strict SKILL.md frontmatter parity with evals-65-skills (c7b6358) on js-yaml 3.15.3", () => {
  test("folded and literal chomping, indentation, escapes and single terminal LF stripping match the pinned vectors", () => {
    const keep = parseStrictFrontmatter("---\nname: sample\ndescription: >+\n  line one\n  line two\n\n---\n# Body\n")
    assert.equal(keep.fields["description"], "line one line two\n\n")
    assert.equal(stripOneTerminalLineBreak(keep.fields["description"]), "line one line two\n", "only one terminal LF is stripped")
    assert.equal(keep.body, "# Body\n")

    const extraIndent = parseStrictFrontmatter("---\nname: sample\ndescription: >\n  first line\n    indented line\n  third line\n---\n# Body\n")
    assert.equal(stripOneTerminalLineBreak(extraIndent.fields["description"]), "first line\n  indented line\nthird line")

    const literalIndent = parseStrictFrontmatter("---\nname: sample\ndescription: |2\n    first\n  second\n---\n# Body\n")
    assert.equal(stripOneTerminalLineBreak(literalIndent.fields["description"]), "  first\nsecond")

    const quoted = parseStrictFrontmatter('---\nname: sample\ndescription: "caf\\u00e9 \\x41 \\"quote\\" and \\nnext"\n---\n# Body\n')
    assert.equal(stripOneTerminalLineBreak(quoted.fields["description"]), 'café A "quote" and \nnext')

    const folded = parseStrictFrontmatter("---\nname: sample\ndescription: >\n  Read the sample queue.\n---\n# Body\n")
    assert.equal(folded.fields["description"], "Read the sample queue.\n")
    assert.equal(stripOneTerminalLineBreak(folded.fields["description"]), "Read the sample queue.")
  })

  test("BOM, non-exact delimiters and malformed YAML are refused", () => {
    const malformed = [
      "\uFEFF---\nname: sample\ndescription: x\n---\n",
      "--- \nname: sample\ndescription: x\n---\n",
      "---\t\nname: sample\ndescription: x\n---\n",
      "---\nname: sample\ndescription: x\n--- \n",
      "---\nname: sample\ndescription: x\n----\n",
      "---\nname: sample\ndescription: x\n--- # end\n",
      "---\nname: sample\ndescription: x\n---extra\n",
      "---\nname: sample\ndescription: x\n",
      "name: sample\ndescription: x\n---\n",
      "---\nname: a\nname: b\ndescription: x\n---\n",
      "---\nname: a\ndescription: Load this: for a change\n---\n",
      '---\nname: a\ndescription: "bad \\q escape"\n---\n',
      "---\n- one\n---\n",
      "---\nscalar\n---\n",
    ]
    for (const text of malformed) assert.throws(() => parseStrictFrontmatter(text), FrontmatterError, JSON.stringify(text))
  })

  test("CRLF is normalized before delimiter parsing, and the header keeps its terminal LF", () => {
    const parsed = parseStrictFrontmatter("---\r\nname: sample\r\ndescription: >\r\n  folded line\r\n---\r\n# Body\r\n")
    assert.equal(parsed.fields["name"], "sample")
    assert.equal(parsed.fields["description"], "folded line\n")
    assert.equal(stripOneTerminalLineBreak(parsed.fields["description"]), "folded line")
    const empty = parseStrictFrontmatter("---\n---\nbody")
    assert.deepEqual(empty.fields, {})
    assert.equal(empty.body, "body")
  })

  test("T0 refuses BOM and bad delimiters, and folded/multiline descriptions keep only one stripped terminal LF", () => {
    const manifest = manifestOfFixture()
    const directory = copyFixture()
    const file = join(directory, "skills", "fixture", "SKILL.md")
    const ids = (): readonly string[] => staticFindings(directory, manifest, { namespace: "fixture" }).map((finding) => finding.id)
    writeFileSync(file, "\uFEFF---\nname: fixture\ndescription: A fixture skill.\n---\n")
    assert.ok(ids().includes("T0.skill-yaml"))
    writeFileSync(file, "--- \nname: fixture\ndescription: A fixture skill.\n---\n")
    assert.ok(ids().includes("T0.skill-yaml"))
    writeFileSync(file, "---\nname: fixture\ndescription: A fixture skill.\n--- \n")
    assert.ok(ids().includes("T0.skill-yaml"))
    writeFileSync(file, "---\n- one\n---\n")
    assert.ok(ids().includes("T0.skill-yaml"))
    writeFileSync(file, "---\r\nname: fixture\r\ndescription: >\r\n  A folded fixture skill.\r\n---\r\n")
    assert.equal(ids().includes("T0.skill-yaml"), false)
    assert.equal(ids().includes("T0.skill-length"), false)
    writeFileSync(file, "---\nname: fixture\ndescription: >+\n  first line\n  second line\n\n---\n")
    const kept = staticFindings(directory, manifest, { namespace: "fixture" })
    assert.ok(kept.some((finding) => finding.id === "T0.skill-length" && /more than one line/.test(finding.message)), kept.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    writeFileSync(file, "---\nname: fixture\ndescription: |\n  first line\n  second line\n---\n")
    assert.ok(ids().includes("T0.skill-length"))
    writeFileSync(file, '---\nname: fixture\ndescription: "first line\\nsecond line"\n---\n')
    assert.ok(ids().includes("T0.skill-length"))
  })

  test("T0 refuses invalid UTF-8 skill files instead of replacing bytes", () => {
    const manifest = manifestOfFixture()
    const directory = copyFixture()
    const file = join(directory, "skills", "fixture", "SKILL.md")
    writeFileSync(file, Buffer.concat([Buffer.from("---\nname: fixture\ndescription: A fixture skill.\n---\n"), Buffer.from([0xff])]))
    const found = staticFindings(directory, manifest, { namespace: "fixture" })
    assert.ok(
      found.some((finding) => finding.id === "T0.skill-yaml" && /SKILL\.md must be UTF-8/.test(finding.message)),
      found.map((finding) => `${finding.id}: ${finding.message}`).join("\n"),
    )
    assert.equal(skillsOf(directory)[0]?.problem, "SKILL.md must be UTF-8")
  })

  test("the shipped fixture and example skills parse cleanly with the aligned parser", () => {
    const roots = [fixtureDirectory, join(here, "fixtures", "provider-plugin"), join(root, "examples", "integration"), join(root, "examples", "mcp"), join(root, "examples", "tools")]
    for (const directory of roots) {
      const skills = skillsOf(directory)
      assert.ok(skills.length > 0, `${directory} ships a skill`)
      for (const skill of skills) {
        assert.equal(skill.problem, undefined, `${skill.file}: ${skill.problem}`)
        assert.ok(typeof skill.name === "string" && skill.name !== "")
        assert.ok(typeof skill.description === "string" && skill.description.length > 0 && skill.description.length <= 300)
        assert.equal(/[\r\n]/.test(skill.description), false, `${skill.file} description is one line`)
      }
    }
    const fixtureSkill = skillsOf(fixtureDirectory)[0]
    assert.equal(fixtureSkill?.description, "Read the fixture's messages and pick an account. Use this fixture only to prove conformance; it is not a connector to any service.")
  })
})

describe("strict skill layout, names, descriptions and references", () => {
  const findings = (directory: string, manifest = manifestOfFixture()) =>
    staticFindings(directory, manifest, { namespace: manifest.plugin.summary })
  const writeSkill = (directory: string, id: string, front: string, body = "# Skill\n") => {
    const skillDirectory = join(directory, "skills", id)
    mkdirSync(skillDirectory, { recursive: true })
    writeFileSync(join(skillDirectory, "SKILL.md"), `---\n${front}\n---\n${body}`)
  }
  const writeFile = (directory: string, path: string, text: string) => {
    const target = join(directory, path)
    mkdirSync(join(target, ".."), { recursive: true })
    writeFileSync(target, text)
  }

  test("T0 requires a genuine string name equal to the skill directory id", () => {
    const missing = copyFixture()
    writeFile(join(missing), "skills/fixture/SKILL.md", "---\ndescription: A fixture skill.\n---\n# Fixture\n")
    const missingFindings = findings(missing).filter((finding) => finding.id === "T0.skill-name")
    assert.equal(missingFindings.length, 1)
    assert.match(missingFindings[0]?.message ?? "", /declares no name/)
    assert.match(missingFindings[0]?.message ?? "", /equal its directory id/)

    const mismatch = copyFixture()
    writeSkill(mismatch, "fixture-other", "name: fixture-something\ndescription: A fixture skill.")
    const mismatchFindings = findings(mismatch).filter((finding) => finding.id === "T0.skill-name")
    assert.equal(mismatchFindings.length, 1)
    assert.match(mismatchFindings[0]?.message ?? "", /declares name "fixture-something"/)
    assert.match(mismatchFindings[0]?.message ?? "", /not its directory id "fixture-other"/)

    const numeric = copyFixture()
    writeFile(join(numeric), "skills/fixture/SKILL.md", "---\nname: 42\ndescription: A fixture skill.\n---\n")
    assert.ok(findings(numeric).some((finding) => finding.id === "T0.skill-yaml" && /name in front matter must be a string/.test(finding.message)))

    const matching = copyFixture()
    writeSkill(matching, "fixture-other", "name: fixture-other\ndescription: A fixture skill.")
    assert.equal(findings(matching).some((finding) => finding.id === "T0.skill-name" || finding.id === "T0.skill-yaml"), false)
  })

  test("T0 rejects missing, empty, folded-empty, whitespace-only and non-string descriptions", () => {
    const cases: readonly { readonly front: string; readonly id: string; readonly pattern: RegExp }[] = [
      { front: "", id: "T0.skill-length", pattern: /no description/ },
      { front: "description: \"\"", id: "T0.skill-length", pattern: /empty description/ },
      { front: "description: ''", id: "T0.skill-length", pattern: /empty description/ },
      { front: "description: >", id: "T0.skill-length", pattern: /empty description/ },
      { front: "description: >-", id: "T0.skill-length", pattern: /empty description/ },
      { front: "description: >\n  ", id: "T0.skill-length", pattern: /empty description/ },
      { front: "description: \"   \"", id: "T0.skill-length", pattern: /empty description/ },
      { front: "description: 123", id: "T0.skill-yaml", pattern: /description in front matter must be a string/ },
      { front: "description: null", id: "T0.skill-yaml", pattern: /description in front matter must be a string/ },
      { front: "description: [a, b]", id: "T0.skill-yaml", pattern: /description in front matter must be a string/ },
    ]
    for (const item of cases) {
      const directory = copyFixture()
      writeFile(join(directory), "skills/fixture/SKILL.md", `---\nname: fixture\n${item.front}\n---\n# Fixture\n`)
      const found = findings(directory)
      assert.ok(
        found.some((finding) => finding.id === item.id && item.pattern.test(finding.message)),
        `${JSON.stringify(item.front)}: ${found.map((finding) => `${finding.id}: ${finding.message}`).join("\n")}`,
      )
    }
    const valid = copyFixture()
    writeFile(join(valid), "skills/fixture/SKILL.md", "---\nname: fixture\ndescription: >\n  A folded single line.\n---\n# Fixture\n")
    assert.equal(findings(valid).some((finding) => finding.id === "T0.skill-length"), false)
    writeFile(join(valid), "skills/fixture/SKILL.md", "---\nname: fixture\ndescription: \"123\"\n---\n# Fixture\n")
    assert.equal(findings(valid).some((finding) => finding.id === "T0.skill-length" || finding.id === "T0.skill-yaml"), false)
    assert.equal(skillsOf(valid)[0]?.description, "123")
  })

  test("T0 accepts only top-level visible skills and rejects root .md, nested and duplicate layouts", () => {
    assert.equal(findings(copyFixture()).some((finding) => finding.id === "T0.skill-layout"), false)

    const rootFile = copyFixture()
    writeFile(rootFile, "skills/loose.md", "---\nname: loose\ndescription: A root skill.\n---\n")
    const rootFindings = findings(rootFile).filter((finding) => finding.id === "T0.skill-layout")
    assert.ok(rootFindings.some((finding) => /top-level skill file/.test(finding.message) && /skills\/loose\.md/.test(finding.message)))
    writeFile(rootFile, "skills/SKILL.md", "---\nname: skills\ndescription: A root skill.\n---\n")
    assert.ok(findings(rootFile).some((finding) => finding.id === "T0.skill-layout" && /skills\/SKILL\.md/.test(finding.message)))

    const nested = copyFixture()
    writeSkill(nested, "group/sub", "name: sub\ndescription: A nested skill.")
    const nestedFindings = findings(nested).filter((finding) => finding.id === "T0.skill-layout")
    assert.ok(nestedFindings.some((finding) => /nested skill/.test(finding.message) && /skills\/group\/sub\/SKILL\.md/.test(finding.message)))
    assert.deepEqual(skillsOf(nested).map((skill) => skill.id), ["fixture"])

    const duplicate = copyFixture()
    writeSkill(duplicate, "group/fixture", "name: fixture\ndescription: A duplicate nested skill.")
    const duplicateFindings = findings(duplicate).filter((finding) => finding.id === "T0.skill-layout")
    assert.ok(duplicateFindings.some((finding) => /duplicate skill id "fixture"/.test(finding.message)))
    assert.ok(duplicateFindings.some((finding) => /nested skill/.test(finding.message)))

    const hidden = copyFixture()
    writeSkill(hidden, ".draft", "name: fixture-draft\ndescription: A hidden skill.")
    assert.ok(findings(hidden).some((finding) => finding.id === "T0.skill-layout" && /hidden or ignored/.test(finding.message)))
    const ignored = copyFixture()
    writeSkill(ignored, "node_modules/tool", "name: fixture-tool\ndescription: An ignored skill.")
    assert.ok(findings(ignored).some((finding) => finding.id === "T0.skill-layout" && /hidden or ignored/.test(finding.message)))

    for (const emptyDirectory of [".git", "venv", "__pycache__"]) {
      const directory = copyFixture()
      mkdirSync(join(directory, "skills", emptyDirectory), { recursive: true })
      const found = findings(directory).filter((finding) => finding.id === "T0.skill-layout")
      assert.ok(
        found.some((finding) => /hidden or ignored/.test(finding.message) && finding.path === `skills/${emptyDirectory}`),
        `${emptyDirectory}: ${found.map((finding) => `${finding.path}: ${finding.message}`).join("\n")}`,
      )
    }

    const withoutSkill = copyFixture()
    mkdirSync(join(withoutSkill, "skills", "empty"), { recursive: true })
    const missingFindings = findings(withoutSkill).filter((finding) => finding.id === "T0.skill-layout")
    assert.ok(missingFindings.some((finding) => finding.path === "skills/empty/SKILL.md" && /is missing/.test(finding.message)))
    const markerDirectory = copyFixture()
    mkdirSync(join(markerDirectory, "skills", "odd", "SKILL.md"), { recursive: true })
    assert.ok(
      findings(markerDirectory).some(
        (finding) => finding.id === "T0.skill-layout" && finding.path === "skills/odd/SKILL.md" && /not an ordinary file/.test(finding.message),
      ),
    )

    const rootNotDirectory = copyFixture()
    rmSync(join(rootNotDirectory, "skills"), { recursive: true, force: true })
    writeFileSync(join(rootNotDirectory, "skills"), "not a directory\n")
    assert.ok(findings(rootNotDirectory).some((finding) => finding.id === "T0.skill-layout" && finding.path === "skills" && /not a directory/.test(finding.message)))

    const rootSymlink = copyFixture()
    const linkedSkills = join(scratch, `linked-skills-${++sequence}`)
    cpSync(join(fixtureDirectory, "skills"), linkedSkills, { recursive: true })
    rmSync(join(rootSymlink, "skills"), { recursive: true, force: true })
    symlinkSync(linkedSkills, join(rootSymlink, "skills"))
    assert.ok(findings(rootSymlink).some((finding) => finding.id === "T0.skill-layout" && finding.path === "skills" && /symbolic link/.test(finding.message)))

    const linkedSkillFile = copyFixture()
    const skillTarget = join(linkedSkillFile, "skill-target.md")
    writeFileSync(skillTarget, "---\nname: fixture\ndescription: A fixture skill.\n---\n")
    rmSync(join(linkedSkillFile, "skills", "fixture", "SKILL.md"))
    symlinkSync(skillTarget, join(linkedSkillFile, "skills", "fixture", "SKILL.md"))
    assert.ok(findings(linkedSkillFile).some((finding) => finding.id === "T0.skill-layout" && /symbolic link/.test(finding.message)))
  })

  test("a nested SKILL.md inside a top-level skill is a resource: inventory, scan and no layout error", () => {
    const directory = copyFixture()
    writeFile(directory, "skills/fixture/references/SKILL.md", "---\nname: fixture\n---\nRead with `tools.fixture.events_list`.\n")
    assert.equal(findings(directory).some((finding) => finding.id === "T0.skill-layout"), false)
    assert.equal(findings(directory).some((finding) => finding.id === "T0.skill-yaml"), false)
    writeFile(directory, "skills/fixture/references/SKILL.md", "Use `tools.fixture.ghost_tool`.\n")
    const found = findings(directory)
    assert.ok(found.some((finding) => finding.id === "T0.tools" && finding.path === "skills/fixture/references/SKILL.md" && /ghost_tool/.test(finding.message)))
    assert.equal(found.some((finding) => finding.id === "T0.skill-layout"), false)
  })

  test("T0 scans every supporting resource and preserves the full valid reference DSL", () => {
    const directory = copyFixture()
    const valid = [
      "Use `tools.fixture.events_list`, `fixture.events_list`, `fixture_events_list`, `tools.fixture.list_files`,",
      "`fixture_list_files`, `fixture.messages`, `fixture.messages.send`, `fixture.users.get`, `fixture.messages.message`,",
      "`docusign.gov`, `docs.example.com`, `fixture.example`, `docs.fixture.example`, `@scope/pkg@latest`, `PLAN_INVALID`, `fixture_items_id`,",
      "`tools.fixture.queue_${name}`, `tools.fixture.<method>`, `fixture_${name}`, and `rpc.fixture.changed`.",
    ].join("\n")
    writeFile(directory, "skills/fixture/references/guide.md", valid)
    writeFile(directory, "skills/fixture/assets/notes.txt", "Read with `tools.fixture.read_message`.\n")
    assert.deepEqual(findings(directory).filter((finding) => finding.id === "T0.tools"), [])

    writeFile(
      directory,
      "skills/fixture/assets/notes.txt",
      "Run `tools.fixture.ghost_tool`, `tools.other.events_list`, `fixture.ghost_tool`, `other.events_list`, and `read_something`.\n",
    )
    const bad = findings(directory).filter((finding) => finding.id === "T0.tools")
    assert.ok(bad.some((finding) => finding.path === "skills/fixture/assets/notes.txt" && /ghost_tool/.test(finding.message)))
    assert.ok(bad.some((finding) => /foreign namespace "other"; expected fixture/.test(finding.message) && /tools\.other\.events_list/.test(finding.message)))
    assert.ok(bad.some((finding) => /foreign namespace "other" for "events_list"/.test(finding.message) && /other\.events_list/.test(finding.message)))
    assert.ok(bad.some((finding) => /no declared tool or method named "ghost_tool" under fixture\./.test(finding.message)))
    assert.ok(bad.some((finding) => /no declared tool named "read_something"/.test(finding.message)))

    writeFile(directory, "AGENTS.md", "Never write `tools.other.events_list`.\n")
    assert.ok(findings(directory).some((finding) => finding.id === "T0.tools" && finding.path === "AGENTS.md" && /foreign namespace "other"/.test(finding.message)))
  })

  test("a symbolic link supporting resource is refused and not followed", () => {
    const directory = copyFixture()
    const target = join(directory, "outside.md")
    writeFileSync(target, "Use `tools.fixture.ghost_link`.\n")
    symlinkSync(target, join(directory, "skills", "fixture", "linked.md"))
    const found = findings(directory)
    assert.ok(found.some((finding) => finding.id === "T0.skill-layout" && /symbolic link/.test(finding.message)))
    assert.equal(found.some((finding) => finding.id === "T0.tools" && /ghost_link/.test(finding.message)), false)
  })
})
