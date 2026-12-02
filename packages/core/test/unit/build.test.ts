// The build that turns `src` into the package an agent installs, and the
// one trap inside it (PKG-1, PKG-2, PKG-4).
//
// Every other test in the suite runs the source. This file runs
// `bun run build` and then holds what it wrote to what
// `packages/core/package.json` promises whoever installs the package: an
// entry at `main`, types beside it, and an `openbox` command at `bin`.
// None of those paths existed before this row. They were promises with
// nothing behind them, which is why an agent project written by the skill
// could not import the core at all.
//
// The trap is the migrations. `CORE_MIGRATIONS_DIR` is two directories up
// from the file that declares it, so a built tree has to stand at the
// same depth as the source tree or `openbox migrate` looks in a folder
// that does not exist. That is why the build mirrors `src` file by file
// instead of bundling it into one entry, and the PKG-4 test below is what
// holds it there.
import { beforeAll, describe, expect, test } from "bun:test"
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { rule } from "../support/spec.ts"

const root = join(import.meta.dir, "..", "..", "..", "..")
const core = join(root, "packages", "core")
const dist = join(core, "dist")

type Pkg = {
  main: string
  module: string
  types: string
  files: string[]
  bin: Record<string, string>
  exports: Record<string, Record<string, string>>
}
const pkg = JSON.parse(readFileSync(join(core, "package.json"), "utf8")) as Pkg

/** The built public entry, imported once for the file. */
let built: Record<string, unknown> = {}

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

beforeAll(async () => {
  const build = Bun.spawnSync(["bun", "run", "build"], { cwd: root })
  const said = decode(build.stdout) + decode(build.stderr)
  if (build.exitCode !== 0) throw new Error(`bun run build failed:\n${said}`)
  built = (await import(Bun.pathToFileURL(join(dist, "index.js")).href)) as Record<string, unknown>
})

describe("PKG-1: the package a build produces", () => {
  test("PKG-1: a bin path is written the way npm keeps it, with no leading ./", () => {
    // `bin` was `./dist/cli/index.js` and npm threw it away on publish:
    //
    //   npm warn publish "bin[openbox]" script name dist/cli/index.js
    //   was invalid and removed
    //
    // It auto-corrects the manifest it uploads, so 0.1.0 would have gone
    // out with no `openbox` command at all, and nothing here would have
    // noticed: a tarball installed from disk keeps the bin, because that
    // normalisation happens only on publish. The leading "./" is the
    // whole of it.
    //
    // The warning was in both dry runs before the real attempt and was
    // missed, because those runs were read by grepping for the lines
    // expected rather than reading what npm said. So this is the guard
    // for the path, and the lesson about the output is in Known K39.
    for (const [name, path] of Object.entries(pkg.bin ?? {})) {
      expect(typeof path).toBe("string")
      expect(path as string).not.toStartWith("./")
      expect(path as string).not.toStartWith("/")
      // And it still has to be a file the build wrote, which the next
      // test holds for every other promised path.
      expect(existsSync(join(core, path as string))).toBe(true)
      expect(name).not.toContain("/")
    }
  })

  test("PKG-1: every path the package promises an installer is a file the build wrote", () => {
    // Read out of package.json rather than listed here, so a field that
    // starts pointing somewhere new is held to the same rule.
    const promised = [
      pkg.main,
      pkg.module,
      pkg.types,
      pkg.exports["."]?.["import"] ?? "",
      pkg.exports["."]?.["types"] ?? "",
      ...Object.values(pkg.bin),
    ]
    expect(promised).not.toContain("")

    const missing = promised.filter((path) => !existsSync(join(core, path)))
    expect(missing).toEqual([])
  })

  test("PKG-1: what the build wrote points at itself, not back at the source", () => {
    // The source imports `./config/index.ts`, which an installer cannot
    // run: the published package has no TypeScript in it. If the rewrite
    // stops happening, the entry still exists and still parses, and every
    // import inside it dangles.
    const entry = readFileSync(join(dist, "index.js"), "utf8")
    const specifiers = [...entry.matchAll(/from "([^"]+)"/g)].map((match) => match[1] ?? "")
    expect(specifiers.length).toBeGreaterThan(10)
    expect(specifiers.filter((from) => from.endsWith(".ts"))).toEqual([])

    // And the declarations are there beside it, or a project in strict
    // TypeScript cannot see a single type.
    expect(existsSync(join(dist, "index.d.ts"))).toBe(true)
  })

  test("PKG-2: every import in the declarations lands on a file beside them", () => {
    // The declarations keep the source's `./config/index.ts` spelling,
    // which looks wrong and is not: TypeScript resolves that specifier to
    // the `.d.ts` next to it, which is why a consumer typechecks. What
    // would be wrong is a specifier with nothing at the end of it, so
    // this follows each one to a file rather than reading the spelling.
    const entry = readFileSync(join(dist, "index.d.ts"), "utf8")
    const relative = [...entry.matchAll(/from "(\.[^"]+)"/g)].map((match) => match[1] ?? "")
    expect(relative.length).toBeGreaterThan(10)

    const dangling = relative.filter((from) => {
      const base = join(dist, from.replace(/\.ts$/, ""))
      return !existsSync(`${base}.d.ts`) && !existsSync(`${base}.ts`)
    })
    expect(dangling).toEqual([])
  })

  test("PKG-1: the build clears what it wrote last time, so nothing stale ships", () => {
    // Two probes walked straight past this file before this test existed:
    // one moved the built tree to a different depth, one turned the type
    // declarations off, and both stayed invisible because the last good
    // build was still lying in `dist` and every test read that instead.
    // A stale file is also a file that ships, since `files` names the
    // whole folder rather than a list.
    const stray = join(dist, "a-build-ago.js")
    writeFileSync(stray, "// left over from a build that is gone\n")

    const build = Bun.spawnSync(["bun", "run", "build"], { cwd: root })
    expect(build.exitCode).toBe(0)
    expect(existsSync(stray)).toBe(false)
  })

  test("PKG-4: the published package carries the migrations as well as the code", () => {
    // PKG-4: the core's tables ship inside the package. Code without them
    // installs cleanly and then cannot migrate.
    expect(pkg.files).toContain("dist")
    expect(pkg.files).toContain("migrations")
  })
})

describe("PKG-2: the public entry, as built", () => {
  test("PKG-2: the built entry exports every name the Spec's public entry promises", () => {
    // Read from the Spec, so a name added to PKG-2 and not to the code
    // fails here. `openbox` in that sentence is the command, which the
    // test below runs instead.
    const named = [...rule("PKG-2").matchAll(/`([A-Za-z][A-Za-z0-9]*)`/g)]
      .map((match) => match[1] ?? "")
      .filter((name) => name !== "openbox")
    expect(named).toContain("createAgent")
    expect(named.length).toBeGreaterThanOrEqual(4)

    const missing = named.filter((name) => !(name in built))
    expect(missing).toEqual([])
  })

  test("PKG-2: the built entry exports a factory for each kind of provider", () => {
    // PKG-2 names the five kinds rather than the factories, so one
    // factory per kind stands for it. A build that dropped a provider
    // directory would still pass every test above this one.
    for (const factory of [
      "openRouterBrain",
      "jevDecisionModel",
      "openRouterTranscriber",
      "localRetriever",
      "openaiEmbedder",
      "providersFromConfig",
    ]) {
      expect(built[factory]).toBeTypeOf("function")
    }
  })

  test("PKG-2: the built entry exports the testing fakes, so an adapter can be written", () => {
    // TEST-1 is written against these. Left out of the build, the core
    // installs and then cannot be tested by the agent that installed it.
    // `systemClock` is the real clock rather than a factory, so this asks
    // only that each one arrived.
    for (const fake of ["fakeSender", "fakeToolContext", "fixedClock", "systemClock"]) {
      expect(built[fake]).toBeDefined()
    }
  })

  test("PKG-2: the built CLI is the command the source is, and keeps its shebang", () => {
    const binPath = pkg.bin["openbox"] ?? ""
    const file = readFileSync(join(core, binPath), "utf8")
    // Without the shebang the bin an installer links is not executable on
    // macOS or Linux, and the error names the file rather than the cause.
    expect(file.split("\n")[0]).toBe("#!/usr/bin/env bun")

    // Held against the source rather than against a number written here,
    // so the test is "the build changed nothing" instead of a second
    // opinion about what the CLI should do with no arguments.
    const built = Bun.spawnSync(["bun", join(core, binPath)], { cwd: root })
    const source = Bun.spawnSync(["bun", join(core, "src", "cli", "index.ts")], { cwd: root })
    const said = decode(built.stdout) + decode(built.stderr)

    expect(said).toContain("openbox migrate")
    expect(said).toContain("openbox chat")
    expect(said).toBe(decode(source.stdout) + decode(source.stderr))
    expect(built.exitCode).toBe(source.exitCode)
  })
})

describe("PKG-4: the migrations a built tree has to find", () => {
  test("PKG-4: the built tree resolves the migrations that ship beside it", () => {
    // The depth trap, and the reason the build mirrors `src` rather than
    // bundling. `CORE_MIGRATIONS_DIR` is `../../migrations` from the file
    // that declares it: right from `dist/migrate/index.js`, wrong from a
    // bundle at `dist/index.js`, where it points at `packages/migrations`
    // and `openbox migrate` finds nothing to apply.
    expect(built["CORE_MIGRATIONS_DIR"]).toBe(join(core, "migrations"))

    const files = readdirSync(join(core, "migrations")).filter((name) => name.endsWith(".sql"))
    expect(files).toContain("0001_core.sql")
  })
})
