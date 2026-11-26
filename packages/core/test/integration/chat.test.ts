// SKILL-6: `openbox chat` end to end, against Postgres and the demo agent.
//
// Everything is real except the brain and the terminal: a scripted brain so
// no key or network is needed (TEST-3), and a fake io so no tty is needed.
import { test, expect, beforeEach } from "bun:test"
import { scriptedDecisionModel } from "../../src/testing/scripted-decision.ts"
import { join } from "node:path"
import { describe } from "bun:test"
import { describeDatabase, localSupabase, resetDatabase } from "../support/db.ts"
import { trackAgents } from "../support/agents.ts"
import { type Agent, type AgentOptions, type Deps } from "../../src/runtime/index.ts"
import { createStore } from "../../src/store/index.ts"
import { defineConfig, type OpenboxConfig } from "../../src/config/index.ts"
import {
  scriptedBrain,
  type ScriptedBrain,
  type ScriptedStep,
} from "../../src/testing/scripted-brain.ts"
import { fixedClock } from "../../src/testing/clock.ts"
import { terminalChannel, TERMINAL_CHANNEL } from "../../src/cli/terminal.ts"
import { fakeIo, type FakeIo } from "../support/chat.ts"
import { chatConfig, runChat } from "../../src/cli/chat.ts"
import { loadProject } from "../../src/cli/project.ts"

// See the note in turn.test.ts: every agent is started and stopped here.
const agents = trackAgents("chat.test.ts")

function createAgent(options: AgentOptions): Agent {
  return agents.create(options)
}

const DEMO = join(import.meta.dir, "..", "..", "..", "..", "examples", "demo-agent")

function config(over: Record<string, unknown> = {}): OpenboxConfig {
  return defineConfig({
    name: "demo-restaurant",
    mode: "development",
    timezone: "Asia/Kolkata",
    hours: { mon: [["11:00", "23:00"]] },
    brain: { id: "openrouter", model: "test/model" },
    decisionModel: { id: "jev" },
    retriever: { id: "local" },
    limits: { dailySpendUsd: 5 },
    notice: "We store your messages.",
    retentionDays: 365,
    ...over,
  })
}

describeDatabase("openbox chat", (sql) => {
  const clock = fixedClock("2026-10-19T06:00:00Z")

  beforeEach(async () => {
    await resetDatabase(sql())
  })

  /** A chat session over a real agent with a scripted brain. */
  async function chat(
    typed: string[],
    script: ScriptedStep[],
    over: Record<string, unknown> = {},
  ): Promise<{ io: FakeIo; brain: ScriptedBrain; agent: ReturnType<typeof createAgent> }> {
    const io = fakeIo(typed)
    const brain = scriptedBrain(script)
    const channel = terminalChannel({ io, sessionId: "s1" })
    const deps: Deps = {
      decisionModel: scriptedDecisionModel([]),
      brains: [brain],
      db: localSupabase(),
      sender: channel.sender,
      clock,
    }
    const agent = createAgent({
      config: chatConfig(config(over)),
      deps,
      prompt: "You are the host.",
      tools: [],
    })

    await channel.run(agent)
    return { io, brain, agent }
  }

  test("SKILL-6: a typed line is answered, and the answer is printed", async () => {
    const { io } = await chat(["Are you open now?"], [{ reply: "We open at 11." }])

    expect(io.text()).toContain("demo-restaurant> We open at 11.")
  })

  test("SKILL-6: the session opens with the agent's name and how to leave", async () => {
    const { io } = await chat([], [])

    expect(io.text()).toContain("openbox chat - demo-restaurant")
    expect(io.text()).toContain(":quit")
  })

  test("SKILL-6: the conversation is stored, so a second line has history", async () => {
    const { brain } = await chat(
      ["Are you open now?", "And tomorrow?"],
      [{ reply: "We open at 11." }, { reply: "Same tomorrow." }],
    )

    expect(brain.calls[1]?.messages).toEqual([
      { role: "person", text: "Are you open now?" },
      { role: "agent", text: "We open at 11." },
      { role: "person", text: "And tomorrow?" },
    ])
  })

  test("ROLE-1: whoever is typing is created as an end user on the terminal channel", async () => {
    const { agent } = await chat(["hello"], [{ reply: "hi" }])

    const person = await agent.store.people.find({ channel: TERMINAL_CHANNEL })
    expect(person?.role).toBe("end_user")
    expect(person?.channel_user_id).toBe("local")
  })

  test("SKILL-6: :quit leaves, and nothing after it is sent", async () => {
    const { brain } = await chat([":quit", "this is never typed"], [{ reply: "one" }])

    expect(brain.calls).toHaveLength(0)
  })

  test("SKILL-6: a blank line sends nothing", async () => {
    const { brain } = await chat(["", "   ", "hello"], [{ reply: "hi" }])

    expect(brain.calls).toHaveLength(1)
  })

  test("SKILL-6: :version shows the version the agent is running", async () => {
    const { io, agent } = await chat([":version"], [])

    expect(io.text()).toContain(agent.versionHash)
  })

  test("SKILL-6: :trace shows what the turn recorded", async () => {
    const { io } = await chat(["hello", ":trace"], [{ reply: "hi" }])

    expect(io.text()).toContain("turn_started")
    expect(io.text()).toContain("turn_ended")
  })

  test("SKILL-6: :trace before anything happened says so", async () => {
    const { io } = await chat([":trace"], [])

    expect(io.text()).toContain("Nothing recorded yet")
  })

  test("SKILL-6: an unknown command is reported, not sent to the agent", async () => {
    const { io, brain } = await chat([":nope"], [{ reply: "hi" }])

    expect(io.text()).toContain("No command :nope")
    expect(brain.calls).toHaveLength(0)
  })

  test("SKILL-6: a line starting with a slash reaches the agent", async () => {
    // HAND's operator commands are messages. Chat must not swallow them.
    const { brain } = await chat(["/take"], [{ reply: "ok" }])

    expect(brain.calls[0]?.messages).toEqual([{ role: "person", text: "/take" }])
  })

  test("LOOP-1: two identical lines are two messages, not a duplicate", async () => {
    // Each typed line gets its own channel message id, so saying the same
    // thing twice is answered twice.
    const { brain } = await chat(["hello", "hello"], [{ reply: "one" }, { reply: "two" }])

    expect(brain.calls).toHaveLength(2)
  })

  test("SKILL-6: a button the agent offered is tapped by number, as its payload", async () => {
    const io = fakeIo(["1"])
    const brain = scriptedBrain([{ reply: "Booked." }])
    const channel = terminalChannel({ io, sessionId: "s1" })
    const agent = createAgent({
      config: chatConfig(config()),
      deps: {
        decisionModel: scriptedDecisionModel([]),
        brains: [brain],
        db: localSupabase(),
        sender: channel.sender,
        clock,
      },
      prompt: "You are the host.",
      tools: [],
    })

    // The core's confirm flow is M4, so the buttons are put on the wire
    // here the way CONF-3 will put them. What this proves is the terminal
    // half: a printed button typed back reaches the agent as its payload.
    await channel.sender.send({
      channel: TERMINAL_CHANNEL,
      channelUserId: "local",
      text: "Confirm the booking?",
      buttons: [
        { label: "Confirm", payload: "confirm:abc" },
        { label: "Cancel", payload: "cancel:abc" },
      ],
      idempotencyKey: "k",
    })
    await channel.run(agent)

    expect(io.text()).toContain("[1] Confirm")
    // The payload is passed through untouched (API-3's Inbound.action).
    const row = await agent.store.inbox.find({ channel_message_id: "s1-in-1" })
    expect(row?.action).toEqual({ payload: "confirm:abc" })
    // And the brain sees the label, which is what the person actually did.
    expect(brain.calls[0]?.messages).toEqual([{ role: "person", text: "Confirm" }])
  })
})

describeDatabase("openbox chat against the demo agent", (sql) => {
  beforeEach(async () => {
    await resetDatabase(sql())
  })

  test("SKILL-6: the demo agent loads from its own folder", async () => {
    const project = await loadProject({ dir: DEMO })

    expect(project.config.name).toBe("demo-salon")
    expect(project.prompt).toContain("Identity and goal")

    // Eight tools of its own since T11.1, which is what REL-1 now asks
    // for: below `routingMinTools` an example cannot demonstrate routing
    // at all. Listed rather than counted, so a tool quietly disappearing
    // from the example is a failure here and not a smaller number.
    expect(project.tools.map((tool) => tool.name)).toEqual([
      "block_slot",
      "book_appointment",
      "cancel_appointment",
      "check_availability",
      "get_my_appointments",
      "list_services",
      "reschedule_appointment",
      "unblock_slot",
    ])
    expect(project.tools.length).toBeGreaterThan(project.config.routingMinTools)
  })

  test("SKILL-6: runChat answers a question through one of the agent's tools", async () => {
    // The price list the tool reads. Seeded here rather than by the
    // agent's own seed script, because a test owns the rows it depends on.
    await createStore(localSupabase(), "demo-salon").table("services").insert({
      slug: "haircut",
      name: "Haircut",
      duration_min: 45,
      price_inr: 400,
    })

    const io = fakeIo(["how much for a haircut?"])
    const brain = scriptedBrain([
      { tool: "list_services", input: { service: "haircut" } },
      { reply: "A haircut is 400 rupees and takes about 45 minutes." },
    ])

    const code = await runChat({
      dir: DEMO,
      io,
      decisionModel: scriptedDecisionModel([]),
      brains: [brain],
      db: localSupabase(),
      sessionId: "s1",
      env: { OPENBOX_SECRET: "chat-test-secret" },
    })

    expect(code).toBe(0)
    expect(io.text()).toContain("8 tools loaded")
    expect(io.text()).toContain("400 rupees")

    // The tool really ran, and really read the row rather than a constant
    // compiled into the agent.
    const result = brain.calls[1]?.messages.at(-1) as { result?: unknown }
    expect(result.result).toMatchObject({
      ok: true,
      services: [{ name: "Haircut", priceInr: 400, minutes: 45 }],
    })
  })

  test("KNOW-1: openbox chat can search the agent's own knowledge", async () => {
    // Found by T11.1, by asking the rebuilt example whether it was open on
    // Saturday. `search_knowledge` came back with nothing every time, and
    // the agent retracted a price it had already read correctly from a
    // tool, because it decided it could not check anything.
    //
    // The cause was in the command, not the agent: `openbox chat` built a
    // retriever from config and threw it away, and never read the
    // `knowledge/` folder at all. `main.ts` did both. So an agent's
    // documents worked in production and were invisible in the one place
    // a builder tries their agent (SKILL-6).
    const io = fakeIo(["are you open on monday?"])
    const brain = scriptedBrain([
      { tool: "search_knowledge", input: { query: "opening hours monday" } },
      { reply: "Mondays we are closed. We are open Tuesday to Sunday." },
    ])

    const code = await runChat({
      dir: DEMO,
      io,
      decisionModel: scriptedDecisionModel([]),
      brains: [brain],
      db: localSupabase(),
      sessionId: "know",
      env: { OPENBOX_SECRET: "chat-test-secret" },
    })

    expect(code).toBe(0)

    const result = brain.calls[1]?.messages.at(-1) as {
      result?: { results?: { source?: string; text?: string }[] }
    }
    const found = result.result?.results ?? []

    // Something was found, and it came from the document that holds it.
    expect(found.length).toBeGreaterThan(0)
    // The source names the file and the heading the chunk came from, as
    // `opening-hours.md#When the salon is open`, so this matches the file
    // rather than demanding the whole string.
    expect(found.some((one) => (one.source ?? "").startsWith("opening-hours.md"))).toBe(true)
    expect(found.map((one) => one.text ?? "").join(" ")).toContain("Monday")
  })

  test("EVT-1: a chat turn writes its events and its version", async () => {
    const io = fakeIo(["hello"])
    const code = await runChat({
      dir: DEMO,
      io,
      decisionModel: scriptedDecisionModel([]),
      brains: [scriptedBrain([{ reply: "Hello." }])],
      db: localSupabase(),
      env: { OPENBOX_SECRET: "chat-test-secret" },
    })
    expect(code).toBe(0)

    const store = createStore(localSupabase(), "demo-salon")

    const written = await store.events.list({}, { orderBy: "seq" })

    // Two more events than before T11.1, and both are the example being a
    // real agent rather than a one tool stub.
    //
    // `route_decided` is routing actually running, which it never did on
    // the old demo agent: ROUTE-1 runs it only above `routingMinTools`,
    // and one tool is below it. That was Known K13, and this line is it
    // closing.
    //
    // `fallback_used` is ROUTE-5, because this test scripts no routing
    // answer: the decision model has nothing to say, so routing falls
    // back to offering every tool and records why.
    expect(written.map((row) => row.name)).toEqual([
      "turn_started",
      "route_decided",
      "fallback_used",
      "turn_ended",
    ])
    expect(written.find((row) => row.name === "fallback_used")?.props).toMatchObject({
      what: "decision_model",
    })
    expect(await store.versions.count()).toBe(1)
    expect((await store.turns.list())[0]?.version_id).not.toBeNull()
  })
})

describe("openbox chat when something is wrong", () => {
  test("SKILL-6: a folder with no agent in it says what is missing", async () => {
    const io = fakeIo([])
    const code = await runChat({ dir: import.meta.dir, io, env: {} })

    expect(code).toBe(1)
    expect(io.text()).toContain("agent.config.ts")
    expect(io.text()).toContain("prompt.md")
  })

  test("SKILL-6: a missing API key is named, not a stack trace", async () => {
    const io = fakeIo([])
    const code = await runChat({ dir: DEMO, io, db: localSupabase(), env: {} })

    expect(code).toBe(1)
    expect(io.text()).toContain("OPENROUTER_API_KEY")
  })

  test("SKILL-6: a missing database is named too", async () => {
    const io = fakeIo([])
    // Both providers are passed in, so the only thing left missing is the
    // database. Without the decision model override this would stop at its
    // key instead, which is correct but is not what this test is about.
    const code = await runChat({
      dir: DEMO,
      io,
      brains: [scriptedBrain([])],
      decisionModel: scriptedDecisionModel([]),
      env: { OPENBOX_SECRET: "chat-test-secret" },
    })

    expect(code).toBe(1)
    expect(io.text()).toContain("SUPABASE_URL")
  })
})
