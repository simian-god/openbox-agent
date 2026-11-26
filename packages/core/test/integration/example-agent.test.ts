// The example agent as a thing other tools have to be able to drive.
//
// REL-1 says it exists for the README quickstart, the core's end to end
// tests and the measurements that need a real tool set. TEST-1 adds a
// fourth reader: an evals-agent adapter, which seeds "using the SUBJECT's
// own seed code (single source of truth)" rather than re-typing the rows.
//
// That only works if the seed can be pointed at a world it did not
// choose. Until T11.2 it could not: it built a client from the
// environment at module level and ran its work on import, so importing it
// fired it at whatever database the environment happened to name.
import { beforeEach, expect, test } from "bun:test"
import { join } from "node:path"
import { createStore } from "../../src/store/index.ts"
import { describeDatabase, localSupabase, resetDatabase } from "../support/db.ts"

const ROOT = join(import.meta.dir, "..", "..", "..", "..")
const AGENT = "demo-salon"

type ServiceRow = { slug: string; name: string; price_inr: number; duration_min: number }

describeDatabase("the example agent's seed", (sql) => {
  beforeEach(async () => {
    await resetDatabase(sql())
  })

  test("TEST-1: the seed is a function, so a harness can point it at its own world", async () => {
    const mod = (await import(join(ROOT, "examples", "demo-agent", "db", "seed.ts"))) as {
      seed?: (db: unknown, log?: (line: string) => void) => Promise<void>
    }

    // Importing it must not have run anything. If it had, the rows would
    // be there already and the count below would not distinguish the two.
    const store = createStore(localSupabase(), AGENT)
    expect(await store.table<ServiceRow>("services").count()).toBe(0)

    expect(mod.seed).toBeTypeOf("function")
    await mod.seed?.(localSupabase(), () => {})

    const services = await store.table<ServiceRow>("services").list()
    expect(services).toHaveLength(6)
    expect(services.map((row) => row.slug).sort()).toEqual([
      "beard_trim",
      "facial",
      "hair_colour",
      "haircut",
      "head_massage",
      "manicure",
    ])

    // ROLE-2: the first operator, which is the other thing a seed is for.
    // Without one an agent has nobody to hand a conversation to.
    const owner = await store.people.find({ channel: "terminal", channel_user_id: "owner" })
    expect(owner?.role).toBe("operator")
  })

  test("TEST-1: seeding twice changes nothing, so a harness can reset and reseed", async () => {
    const mod = (await import(join(ROOT, "examples", "demo-agent", "db", "seed.ts"))) as {
      seed: (db: unknown, log?: (line: string) => void) => Promise<void>
    }

    await mod.seed(localSupabase(), () => {})
    await mod.seed(localSupabase(), () => {})

    const store = createStore(localSupabase(), AGENT)
    expect(await store.table<ServiceRow>("services").count()).toBe(6)
    expect(await store.people.count({ channel: "terminal", channel_user_id: "owner" })).toBe(1)
  })
})
