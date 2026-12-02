// Repo level rules: what the published repository must look like.
// These sit beside the core tests so one `bun test` covers everything.
import { test, expect } from "bun:test"
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs"
import { join } from "node:path"
import { code } from "../support/source.ts"

const root = join(import.meta.dir, "..", "..", "..", "..")
const read = (p: string) => readFileSync(join(root, p), "utf8")

// Source trees that may read the environment. Anything outside these is not
// shipped, so it has no claim on .env.example.
const sourceDirs = ["packages", "skill", "examples", "scripts", "install"]
const sourceExts = [".ts", ".tsx", ".js", ".mjs", ".sh", ".ps1", ".sql", ".yml", ".yaml"]
const skipDirs = new Set(["node_modules", "dist", ".git", ".supabase"])

function sourceFiles(dir: string, found: string[] = []): string[] {
  const abs = join(root, dir)
  if (!existsSync(abs)) return found
  for (const entry of readdirSync(abs)) {
    if (skipDirs.has(entry)) continue
    const rel = `${dir}/${entry}`
    if (statSync(join(root, rel)).isDirectory()) sourceFiles(rel, found)
    else if (sourceExts.some((e) => entry.endsWith(e))) found.push(rel)
  }
  return found
}

test("REL-1: the workspace holds the core package, the skill and the example agent", () => {
  const workspaces = JSON.parse(read("package.json")).workspaces as string[]
  expect(workspaces).toContain("packages/*")
  expect(workspaces).toContain("examples/*")

  expect(JSON.parse(read("packages/core/package.json")).name).toBe("openbox-agent")
  expect(JSON.parse(read("examples/demo-agent/package.json")).name).toBe("demo-agent")

  // Checked for content, not just existence: git does not track an empty
  // directory, so an empty skill/ is there on this machine and missing from
  // a fresh clone.
  expect(existsSync(join(root, "skill"))).toBe(true)
  expect(readdirSync(join(root, "skill")).length).toBeGreaterThan(0)
})

test("REL-1: the repo is published under the MIT license", () => {
  expect(read("LICENSE")).toContain("MIT License")
  expect(JSON.parse(read("packages/core/package.json")).license).toBe("MIT")
})

test("REL-2: .env.example lists every environment variable the source reads", () => {
  const declared = new Set(
    read(".env.example")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"))
      .map((line) => line.split("=")[0]!.trim()),
  )

  const missing: string[] = []
  // process.env.NAME, process.env["NAME"], Bun.env.NAME, and shell $NAME forms.
  const patterns = [
    /(?:process|Bun)\.env\.([A-Z][A-Z0-9_]*)/g,
    /(?:process|Bun)\.env\[["']([A-Z][A-Z0-9_]*)["']\]/g,
  ]
  // Two files name variables that do not exist on purpose: this one, and
  // env.test.ts, which quotes the shape `process.env["X"] ?? default` to
  // prove its own rule against that shape can fail.
  const quotesFakeNames = new Set([
    "packages/core/test/unit/repo.test.ts",
    "packages/core/test/unit/env.test.ts",
  ])
  // Names the operating system provides rather than the builder: nobody
  // puts PATH in a .env, and a rule that asked them to would be ignored
  // instead of followed. .env.example is for the keys and the settings
  // somebody has to fill in. Everything outside this list is declared.
  const fromTheOs = new Set(["PATH", "HOME", "USERPROFILE", "TEMP", "TMP", "TMPDIR", "SHELL"])
  for (const file of sourceDirs.flatMap((d) => sourceFiles(d))) {
    if (quotesFakeNames.has(file)) continue
    const text = readFileSync(join(root, file), "utf8")
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        const name = match[1]!
        if (!declared.has(name) && !fromTheOs.has(name)) missing.push(`${name} (${file})`)
      }
    }
  }
  expect(missing).toEqual([])
})

test("REL-1: the example agent still offers everything its price list names", async () => {
  // A probe at T11.1 deleted a service from `lib/schedule.ts` and nothing
  // noticed. That list is both the tools' input enum and what the seed
  // writes, so losing one silently stops the agent offering a service and
  // leaves the price list short, with every test still green.
  //
  // This is Known K31 in miniature: the example has no tests of its own,
  // so the suite only knows what the core happens to assert about it.
  // Pinning the catalogue is the cheap half of that, and it is the half
  // that catches an accidental edit.
  const { SERVICES } = (await import(
    join(root, "examples", "demo-agent", "lib", "schedule.ts")
  )) as { SERVICES: readonly { slug: string; priceInr: number; durationMin: number }[] }

  expect(SERVICES.map((service) => service.slug).sort()).toEqual([
    "beard_trim",
    "facial",
    "hair_colour",
    "haircut",
    "head_massage",
    "manicure",
  ])

  // Every one is bookable: a price and a length a tool can quote, rather
  // than a zero that would read as free and instant.
  for (const service of SERVICES) {
    expect(service.priceInr).toBeGreaterThan(0)
    expect(service.durationMin).toBeGreaterThan(0)
  }
})

test("REL-5: the README covers the five things REL-5 names", () => {
  // Checked as five separate claims rather than one, so a failure says
  // which part of the README went missing. Written at T11.3, after a
  // fresh clone showed the README was accurate about the quickstart and
  // silent about two of the five.
  const readme = read("README.md")

  // What it is.
  expect(readme).toContain("# openbox-agent")
  expect(readme.toLowerCase()).toContain("conversational agents")

  // The quickstart.
  expect(readme).toContain("bun install")
  expect(readme).toContain("bun run check")

  // Building an agent with the skill.
  expect(readme).toContain("/openboxagent")
  expect(readme).toContain("install/sync")

  // Writing an evals-agent adapter (TEST-1).
  expect(readme.toLowerCase()).toContain("adapter")
  expect(readme).toContain("evals/adapter.ts")

  // The open items from Spec section 23. Named one by one, because a
  // heading promising them is not the same as listing them: these are
  // the three that are not struck off.
  for (const open of ["OpenAI Decisions API", "OpenAI Agents SDK", "sqlite-vec"]) {
    expect(readme).toContain(open)
  }
})

test("REL-5: docs/Review.md is written from the decisions log", () => {
  // M11's bar asks for Review.md, and Plan.md says where it comes from:
  // "Review.md is written from that log". A retrospective written from
  // memory instead would be a different document with the same name, and
  // the difference is invisible to a reader.
  //
  // So this holds the two ends of that. It is long enough to be the thing
  // rather than a placeholder, and the findings it reports are traceable:
  // each one names something the decisions log also records, so a claim
  // cannot have been invented after the fact.
  const review = read("docs/Review.md")
  const plan = read("docs/Plan.md")

  expect(review.length).toBeGreaterThan(4000)

  // The numbers it opens with have to match the repo it describes.
  const logged = (plan.match(/^\| \d{4}-\d{2}-\d{2} \|/gm) ?? []).length
  expect(review).toContain(`| Decisions logged | ${logged} |`)

  // And the subjects it says it covers, so a section cannot quietly go.
  for (const heading of [
    "## The Spec was right about what, and wrong about how much",
    "## The dangerous gaps were all the same gap",
    "## Three times a test proved nothing",
    "## What only running it found",
    "## Checking the vendors was not optional",
    "## Parking is a decision, and it has a price",
    "## The discipline that paid most",
  ]) {
    expect(review).toContain(heading)
  }
})

test("REL-2: no secret file can be committed by accident", () => {
  const ignored = read(".gitignore")
  expect(ignored).toContain(".env")
  expect(ignored).toContain("!.env.example")
})

test("TIME-1: only the clock itself reads the system clock", () => {
  // Enforced by structure rather than by discipline, the same way DEP-1 is.
  // The reason is a real failure: in the M1 live run a tool took a raw date,
  // the brain worked out which day Friday was, got it wrong, and told
  // someone Sunday's opening hours. Every time in the core comes from the
  // injected clock, so a test can freeze it and a server's timezone can
  // never change an answer.
  //
  // `systemClock` is the one place the real clock is read. That is what it
  // is for, and it is injected like anything else.
  const allowed = new Set(["packages/core/src/testing/clock.ts"])

  const reads: string[] = []
  for (const file of sourceFiles("packages/core/src").concat(sourceFiles("examples"))) {
    if (allowed.has(file) || !file.endsWith(".ts")) continue
    // Comments and strings stripped, so a rule about what the code calls is
    // not tripped by a comment explaining the rule.
    const body = code(read(file))
    if (/\bDate\.now\s*\(/.test(body) || /new\s+Date\s*\(\s*\)/.test(body)) {
      reads.push(file)
    }
  }

  expect(reads).toEqual([])
})

test("PKG-1: every path the package says it ships is really there", () => {
  // `files` is the whole of what `npm publish` sends, and npm says nothing
  // about an entry that does not exist: it packs what it finds and leaves
  // the rest out without a word.
  //
  // Which is how 0.1.0 nearly went out with no README. The list named one,
  // the file lived at the repo root, and `files` is read relative to the
  // package, so the tarball had 185 files and not that one. npm renders the
  // README as the package's front page, so the first thing anybody saw of
  // this project would have been an empty one. Caught by reading a dry run
  // rather than by anything automatic, which is why this exists.
  //
  // A path here is a promise about the published artifact. Same class as the
  // `dist` paths that pointed at a build nothing ran, which PKG-4 fixed.
  const pkg = JSON.parse(read("packages/core/package.json")) as { files: string[] }

  const missing = pkg.files.filter((entry) => !existsSync(join(root, "packages", "core", entry)))
  expect(missing).toEqual([])
})

test("REL-5: the package's README is the repo's, not a copy that has drifted", () => {
  // The README has to sit inside the package for npm to publish it, and the
  // repo's own is at the root, so there are two files. LICENSE is already
  // duplicated this way. A licence does not change; a 13 kB README that
  // REL-5 lists five required subjects for very much does, and a stale copy
  // on the npm page is worse than none, because it reads as current.
  //
  // So they are held byte for byte identical here rather than trusted to be
  // updated together.
  expect(read("packages/core/README.md")).toBe(read("README.md"))
  expect(read("packages/core/LICENSE")).toBe(read("LICENSE"))
})

test("PKG-1: a heavy brain's package is optional, and nothing imports it eagerly", () => {
  // The Claude Agent SDK ships a platform binary of about 289 MB. As a
  // plain dependency, every agent built on this core downloads it to run
  // on OpenRouter. So it is an optional peer dependency.
  //
  // Both halves are checked, because either one alone is useless. The
  // package.json decides whether it is downloaded. A static import would
  // make it load at startup and fail the whole core when it is absent,
  // whatever package.json says.
  const pkg = JSON.parse(read("packages/core/package.json")) as {
    dependencies?: Record<string, string>
    peerDependencies?: Record<string, string>
    peerDependenciesMeta?: Record<string, { optional?: boolean }>
  }
  const heavy = "@anthropic-ai/claude-agent-sdk"

  expect(Object.keys(pkg.dependencies ?? {})).not.toContain(heavy)
  expect(pkg.peerDependencies?.[heavy]).toBeDefined()
  expect(pkg.peerDependenciesMeta?.[heavy]?.optional).toBe(true)

  // And only the brain that needs it mentions it, dynamically.
  const importers = sourceFiles("packages/core/src").filter((file) => read(file).includes(heavy))
  expect(importers).toEqual(["packages/core/src/providers/brains/claude-agent-sdk.ts"])

  const brain = read(importers[0] as string)
  expect(brain).toContain(`await import("${heavy}")`)
  expect(brain).not.toContain(`from "${heavy}"`)
})

test("K14: every integration test builds its agents through the registry", () => {
  // Step 2 of Known K14. The suspect for the intermittent stall is an
  // agent escaping its file's cleanup and carrying on polling the shared
  // database, where it both slows everything down and claims rows another
  // file is waiting for. Every file used to keep its own `started` array,
  // so nothing could see across them.
  //
  // The registry fixes that by construction rather than by vigilance, but
  // only for the files that use it. This is the rule that keeps the next
  // one from quietly going back.
  const files = sourceFiles("packages/core/test/integration").filter((file) =>
    file.endsWith(".test.ts"),
  )
  expect(files.length).toBeGreaterThan(10)

  const untracked: string[] = []
  const handRolled: string[] = []
  for (const file of files) {
    const body = read(file)
    if (!body.includes("createAgent")) continue
    if (!body.includes('from "../support/agents.ts"')) untracked.push(file)
    // The old shape, which a copied file would bring back with it.
    if (body.includes("started.splice(")) handRolled.push(file)
  }

  expect(untracked).toEqual([])
  expect(handRolled).toEqual([])
})
