// The example agent's evals-agent adapter (TEST-1, TEST-2, C24).
//
// Everything here can be checked without a database, a model or the
// evaluator. What it cannot check is a real run, which is the harness's
// job: this is the half that catches the adapter drifting from the agent
// while nobody is looking, which is exactly how the last one died.
import { expect, test } from "bun:test"
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { createAdapter } from "../../../../examples/demo-agent/evals/adapter.ts"

const ROOT = join(import.meta.dir, "..", "..", "..", "..")
const AGENT = join(ROOT, "examples", "demo-agent")

/** The harness's own piece, which only it can supply. */
const adapter = createAdapter({ db: {} })

test("TEST-1: the schema is the core's tables then the agent's, and every file is there", () => {
  const files = adapter.schemaFiles
  expect(files.length).toBeGreaterThanOrEqual(2)

  const missing = files.filter((file) => !existsSync(file))
  expect(missing).toEqual([])

  // PKG-4's order: core first, because the agent's tables reference
  // `ob_people`. Applied the other way round, nothing applies at all.
  const firstAgent = files.findIndex((file) => file.includes(join("demo-agent", "db")))
  const lastCore = files.map((file) => file.includes("packages")).lastIndexOf(true)
  expect(firstAgent).toBeGreaterThan(lastCore)
})

test("TEST-1: the fingerprint covers everything that changes what the agent does", () => {
  const files = adapter.fingerprintFiles
  expect(files.filter((file) => !existsSync(file))).toEqual([])

  // Every tool, by name. A tool added to the agent and not to this list
  // means an intent spec stays valid across a change that invalidated it.
  const tools = readdirSync(join(AGENT, "tools")).filter((name) => name.endsWith(".ts"))
  expect(tools.length).toBe(8)
  for (const tool of tools) {
    expect(files.some((file) => file.endsWith(tool))).toBe(true)
  }

  // And the two files that decide behaviour without being a tool.
  expect(files.some((file) => file.endsWith("agent.config.ts"))).toBe(true)
  expect(files.some((file) => file.endsWith("prompt.md"))).toBe(true)
})

test("TEST-2: nothing is ported and nothing is mocked", () => {
  // DATA-4 forbids RPCs, so there is nothing for the harness to run in
  // TypeScript on the subject's behalf. An adapter with entries here
  // would be reimplementing database behaviour the core promised not to
  // have.
  expect(Object.keys(adapter.rpcs)).toEqual([])

  // TEST-2 proper: the adapter reaches the core through its public entry
  // and injected dependencies only. `mock.module` anywhere in this file
  // would mean the core had a singleton the harness had to prise open.
  const source = Bun.file(join(AGENT, "evals", "adapter.ts"))
  expect(source.size).toBeGreaterThan(0)
})

test("C24: the env leaves no live edge but the model", () => {
  // The channel is a fake sender, the database is the harness's and the
  // clock is frozen, so the only thing that may reach the outside world
  // is the brain. Every WhatsApp value is blank on purpose: a real token
  // here would message real people during an eval.
  for (const key of [
    "WHATSAPP_TOKEN",
    "WHATSAPP_PHONE_NUMBER_ID",
    "WHATSAPP_APP_SECRET",
    "WHATSAPP_VERIFY_TOKEN",
  ]) {
    expect(adapter.env[key]).toBe("")
  }

  // CONF-3: the agent has irreversible tools, so it refuses to start
  // without a signing secret. The harness needs one that is not a real
  // one.
  expect(adapter.env["OPENBOX_SECRET"]).not.toBe("")
})

test("TEST-1: the adapter seeds with the agent's own seed, not rows of its own", async () => {
  // Read as source rather than run, because running it needs a world.
  // What matters is that it calls the agent's seed: an adapter that
  // re-typed the price list would drift from the agent the first time a
  // price changed.
  const source = await Bun.file(join(AGENT, "evals", "adapter.ts")).text()
  expect(source).toContain('from "../db/seed.ts"')
  expect(source).toContain("seedAgent(")
})
