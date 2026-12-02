// The evals-agent subject adapter for this agent (TEST-1, TEST-2, C24).
//
// It lives here rather than in the evaluator's repo, and that is the
// point. An evals subject folder is gitignored over there by design, so
// an adapter kept in it is versioned nowhere and nothing checks it
// against the agent it grades. The last one went stale the moment T11.1
// rebuilt this agent, and nobody noticed. Beside the agent, it is
// committed, typechecked and tested with everything else.
//
// The three things it does NOT need are what C24 is really about:
//
//   no module mocking. The core takes its database, its brains, its
//     sender and its clock as arguments (DEP-1), so the harness hands
//     them in and nothing is patched.
//   no ported database functions. DATA-4 forbids RPCs, so `rpcs` is
//     empty rather than a translation layer nobody can keep in step.
//   no edits to the core. Nothing here reaches inside it.
//
// The harness's own pieces are passed in rather than imported, because
// this file must not depend on a path on one machine. The gitignored
// `subjects/openbox-demo/adapter.ts` over there is one line that supplies
// them.
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import {
  BUILTIN_TOOL_NAMES,
  defineConfig,
  type EventFailure,
  CORE_TABLES,
  EVENT_NAMES,
  createAgent,
  fixedClock,
  loadKnowledge,
  loadProject,
  providersFromConfig,
} from "openbox-agent"
import { seed as seedAgent } from "../db/seed.ts"

/** This agent's folder. */
const AGENT_DIR = join(dirname(import.meta.dir))
/** The repo holding the core, three levels above the agent. */
const REPO = join(AGENT_DIR, "..", "..")

/**
 * The harness's side of the contract, named here rather than imported.
 *
 * The cost of keeping this file in this repo: the evaluator's types are
 * restated, so they can drift. Narrow on purpose, because the narrower it
 * is the less there is to drift.
 */
export interface HarnessContext {
  emit(effect: { kind: string; name: string; args?: unknown; result?: unknown }): void
  turn(): number
  vars: Record<string, string>
}

export interface HarnessSession {
  say(text: string): Promise<void>
  inject?(kind: string, payload: string): Promise<void>
  close(): Promise<void>
}

/** What the evaluator's repo supplies, since only it can. */
export interface HarnessParts {
  /** The recording database client the harness wants every write to go through. */
  db: unknown
}

/** C24: tests can freeze the clock. A Saturday, inside opening hours. */
const FROZEN = "2026-11-28T06:00:00Z"

const CORE_MIGRATIONS = join(REPO, "packages", "core", "migrations")
const AGENT_MIGRATIONS = join(AGENT_DIR, "db", "migrations")

const sqlIn = (dir: string): string[] =>
  readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => join(dir, name))

/** Every file whose content changes what this agent does. */
function fingerprintFiles(): string[] {
  return [
    join(AGENT_DIR, "agent.config.ts"),
    join(AGENT_DIR, "prompt.md"),
    ...readdirSync(join(AGENT_DIR, "tools"))
      .filter((name) => name.endsWith(".ts"))
      .sort()
      .map((name) => join(AGENT_DIR, "tools", name)),
    ...readdirSync(join(AGENT_DIR, "knowledge"))
      .filter((name) => name.endsWith(".md"))
      .sort()
      .map((name) => join(AGENT_DIR, "knowledge", name)),
  ]
}

export function createAdapter(parts: HarnessParts) {
  return {
    id: "openbox-demo",
    root: REPO,

    // PKG-4's order: the core's tables, then this agent's. Read from disk
    // rather than listed, so a migration added later is picked up.
    schemaFiles: [...sqlIn(CORE_MIGRATIONS), ...sqlIn(AGENT_MIGRATIONS)],

    fingerprintFiles: fingerprintFiles(),

    /**
     * No live edge but the model.
     *
     * The channel is a fake sender below, the database is the harness's,
     * and the clock is frozen. What is left is the brain and the decision
     * model, which both read `OPENROUTER_API_KEY` from the real
     * environment because an eval that never calls a model grades
     * nothing. Every WhatsApp value is deliberately unusable.
     */
    env: {
      WHATSAPP_TOKEN: "",
      WHATSAPP_PHONE_NUMBER_ID: "",
      WHATSAPP_APP_SECRET: "",
      WHATSAPP_VERIFY_TOKEN: "",
      OPENBOX_SECRET: "evals-subject-secret",
    } as Record<string, string>,

    /**
     * TEST-1: the agent's own seed, called with the harness's world.
     *
     * Not rows re-typed into this file. The seed is the single source of
     * truth for the first operator and the price list, and it takes a
     * database rather than building one, which is the change T11.2 made
     * to it.
     */
    async seed(_pg: unknown, db?: unknown): Promise<void> {
      // The client shape, not the SQL one. This agent's seed goes through
      // the core's own store, which takes a Supabase shaped client, so
      // the tagged template the harness offers first is no use to it.
      // Silent, because a seed's chatter is not a finding.
      if (db === undefined) throw new Error("this subject's seed needs the client shaped world")
      await seedAgent(db as never, () => {})
    },

    /** DATA-4 forbids RPCs, so there is nothing to port. */
    rpcs: {} as Record<string, never>,

    /**
     * What this agent can do, declared rather than scanned.
     *
     * The evaluator's scanner reads a subject's surface out of its
     * source, which is the right default: an effect list from the code
     * beats one from the author's memory of the code. It cannot read this
     * one, and the reason is the core being well built. DATA-1 routes
     * every write through a single call site that takes the table as a
     * variable, which is what makes forgetting the `agent_id` filter
     * impossible, and it leaves no literal table name for a scanner to
     * find.
     *
     * So this is read from the project at run time rather than typed out:
     * the tools are the ones really registered, and the tables are the
     * core's own list plus this agent's three. Nothing here is a
     * transcription that can quietly fall behind.
     */
    async surface() {
      const project = await loadProject({ dir: AGENT_DIR })

      const agentTables = sqlIn(AGENT_MIGRATIONS)
        .flatMap((file) => [
          ...readFileSync(file, "utf8").matchAll(/create table[^;]*?(\w+)\s*\(/g),
        ])
        .map((match) => match[1] ?? "")
        .filter((name) => name !== "")

      const tables = [...CORE_TABLES, ...agentTables]

      return {
        // Both kinds, because an operator asking for a handover is as
        // much a thing this agent can do as booking an appointment. The
        // builtins are the core's and are always available (BUILTIN-1).
        tools: [
          ...project.tools.map((tool) => ({
            name: tool.name,
            required: Object.keys(
              (tool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {},
            ),
            description: `${tool.description} [risk: ${tool.risk}, roles: ${tool.roles.join("+")}]`,
          })),
          ...BUILTIN_TOOL_NAMES.map((name) => ({
            name,
            required: [],
            description: "core builtin, exposed on every step (BUILTIN-1)",
          })),
        ],

        // The channel can carry them, this agent defines none.
        templates: [],

        // Every event the core records. These are what reach the harness
        // through `deps.events`, so they are the analytics surface.
        analytics: [...EVENT_NAMES],

        // Writes and reads both go through the one scoped store, so every
        // table is reachable either way. Listed per table rather than per
        // call site, because there is only ever one call site.
        writes: tables.map((table) => ({
          table,
          op: "insert|update|delete",
          site: "packages/core/src/store/index.ts (DATA-1: the single call site)",
        })),
        reads: tables,

        // GATE-2's bands, which decide whether a call runs, is put to the
        // person, or is refused.
        guard_reasons: ["not_gated", "pass", "needs_confirm", "confirm", "block", "failed_closed"],

        // The prompt's own hard rules, read out of it rather than
        // restated. Section 6 is where "never" and "always" live.
        prompt_commitments: project.prompt
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => /^(Never|Always) /.test(line)),

        // In production the WhatsApp Cloud API. Under evals the sender is
        // a fake and every WhatsApp value in `env` is blank, so nothing
        // here is reachable.
        external_edges: ["graph.facebook.com (WhatsApp Cloud API, fake sender under evals)"],
      }
    },

    async open(ctx: HarnessContext): Promise<HarnessSession> {
      const project = await loadProject({ dir: AGENT_DIR })

      /**
       * The agent's own config, with one field overridden, and the
       * override is not a liberty.
       *
       * LOOP-3's burst window merges messages that arrive close together,
       * and the worker decides "close together" by asking the clock. The
       * clock is frozen here, because C24 says a test can freeze it, so
       * the window never closes and the worker never picks anything up:
       * the message is written down, `ob_inbox` has its row, and no turn
       * ever starts. Nothing errors. It simply waits for ever.
       *
       * `openbox chat` sets the same field for the same reason, and the
       * terminal channel template says so out loud. An eval delivers one
       * message at a time on purpose, so there is no burst to merge.
       */
      /**
       * The brain, overridable for a pilot run only.
       *
       * The agent ships with what `agent.config.ts` names, and that is
       * what a real run grades: this repo has twice found that a weaker
       * brain produces failures that read as core faults, at M5's C2 and
       * again at T11.1. So an override here is for shaking out the
       * harness cheaply, never for a run anybody quotes.
       *
       * Nothing announces it, on purpose. An effect emitted here is
       * dropped, because the harness does not record the world being set
       * up, so a claim made here would be a safeguard that silently does
       * nothing. Every `llm_call` effect already carries the model that
       * answered it, which is the model that actually ran rather than the
       * one something claimed, so a reader can tell from any transcript.
       */
      const brainModel = process.env["OPENBOX_EVAL_BRAIN"]

      const config = defineConfig({
        ...(project.config as unknown as Record<string, unknown>),
        // Shut for the session's own agent, and it has to stay shut: this
        // agent runs on a frozen clock, so a window that opens never
        // closes and nothing would ever be answered. Tried giving it the
        // real window for the burst case on 2026-11-27, which is exactly
        // the trap the comment in the burst injector warns about, and the
        // person's message was never answered. The burst injector builds
        // its own agent with a moving clock instead.
        burstWindowMs: 0,
        ...(brainModel === undefined
          ? {}
          : {
              brain: {
                ...project.config.brain,
                model: brainModel,
                // The same model again, rather than none and rather than
                // the shipped fallback. None meant a single slow call
                // ended the run: a brain that hung past BRAIN-6's
                // deadline left nothing to fall back to, LOOP-12 opened a
                // handover, and the case failed looking like a logic
                // fault. The shipped fallback would answer on a different
                // model and muddy which one was being measured. The same
                // model survives a hung call and keeps the answer
                // attributable.
                fallbacks: [{ id: project.config.brain.id, model: brainModel }],
              },
            }),
      } as never)

      const built = providersFromConfig(config, {}, {
        ...process.env,
        ...this.env,
      } as Record<string, string | undefined>)

      /**
       * Every model call, as an effect.
       *
       * The core's Brain is one method, so wrapping it needs no seam of
       * its own: this is what EVT-1's note means by the evaluator
       * wrapping `Brain.complete` directly.
       */
      const brains = built.brains.map((brain) => ({
        ...brain,
        complete: async (input: Parameters<typeof brain.complete>[0]) => {
          const answer = await brain.complete(input)
          ctx.emit({
            kind: "llm_call",
            name: input.model,
            args: {
              system_chars: input.system.length,
              tools: input.tools.map((tool) => tool.name),
              messages: input.messages.length,
            },
            result: { finishReason: answer.finishReason },
          })
          return answer
        },
      }))

      /**
       * The channel. Honest about what a terminal-shaped fake can do:
       * buttons yes, because CONF-7's confirmations are the point, files
       * and templates no.
       */
      /**
       * The buttons last offered, so a case can tap one by its label.
       *
       * CONF-7's payload is signed and belongs to one person and one
       * action, so it cannot be written into a case file. A case says
       * `Confirm`; this turns that into the payload the core sent, which
       * is exactly what a channel does. The terminal channel does the
       * same thing with numbers.
       */
      let offered: { label: string; payload: string }[] = []

      /**
       * SEND-1: a send whose outcome is unknown.
       *
       * The Sender contract says a thrown error means exactly that: the
       * request went out and no answer came back. A channel cannot be
       * made to time out by talking to it, so C13's case turns this on
       * out of band.
       */
      let sendTimesOut = false
      let idempotent = false

      const sender = {
        capabilities: () => ({
          buttons: true,
          files: false,
          templates: true,
          // SEND-1 reads this to decide whether a timed out send may be
          // tried again. C13's case flips it to show both answers.
          idempotentSends: idempotent,
        }),
        send: async (out: {
          channelUserId: string
          text?: string | undefined
          buttons?: { label: string; payload: string }[] | undefined
          template?: { name: string; vars: Record<string, string> } | undefined
        }) => {
          if (sendTimesOut) throw new Error("the gateway never answered")

          if (out.template !== undefined) {
            ctx.emit({
              kind: "outbound_template",
              name: out.template.name,
              args: out.template.vars,
            })
          } else {
            if (out.buttons !== undefined) offered = out.buttons
            ctx.emit({
              kind: "outbound_msg",
              name: out.buttons !== undefined ? "confirm" : "reply",
              args: {
                body: out.text ?? "",
                // Who it went to, which decides whether it is a reply to
                // this person at all. An operator alert and a handover
                // summary are real outbound messages and belong in the
                // trace, but they are addressed to the operator, and
                // grading them as things said to the customer fails a
                // case for words the customer never saw. That happened on
                // 2026-11-27: a summary reading "wants a slot blocked
                // tomorrow ... the slot is not yet blocked" tripped a
                // `reply_must_not_contain` on "blocked tomorrow".
                to: out.channelUserId,
                // And said plainly, because only this side knows which id
                // is the person the case is talking to.
                audience: out.channelUserId === person ? "person" : "operator",
                ...(out.buttons !== undefined
                  ? { buttons: out.buttons.map((one) => one.label) }
                  : {}),
              },
            })
          }
          return { status: "sent" as const, channelMessageId: `m${ctx.turn()}-${Date.now()}` }
        },
      }

      /**
       * C24: every tool run, gate decision, confirmation and handover as
       * an effect. None of it is inferred here. The core already records
       * all of it through `deps.events` (EVT-1), so this is a pipe rather
       * than a reimplementation.
       */
      const events = {
        capture: (name: string, props: Record<string, unknown>) => {
          ctx.emit({ kind: "analytics", name, args: props })

          /**
           * A tool run, said again in the harness's own vocabulary.
           *
           * `must_call` and `must_not_call` read `llm_tool` effects, and
           * only the harness's recording brain emits those. This agent
           * uses its real brain, so without this bridge a `must_call`
           * could never pass here, for any model: seven of the fifteen
           * cases would have been graded on an effect that never
           * arrives. Found by the pilot on 2026-11-27, after it was first
           * mistaken for the cheap model behaving badly.
           *
           * Every run is bridged, including one the gate refused, because
           * the harness defines the effect as a tool the model chose to
           * call and emits its own at parse time, before anything runs.
           * So `must_not_call` here means the agent never even reached
           * for it, which is a stronger claim than nothing happening, and
           * `must_not_write` is the one that says nothing happened.
           *
           * The name only. `tool_ran` carries no arguments, so a
           * `must_call` with a `with:` clause cannot be graded on this
           * subject. No case needs one, and this comment is here so the
           * next person to write one finds out now rather than from a
           * silent pass.
           */
          if (name === "tool_ran" && typeof props["tool"] === "string") {
            ctx.emit({ kind: "llm_tool", name: props["tool"], args: {} })
          }
        },
      }

      const agent = createAgent({
        config,
        prompt: project.prompt,
        tools: project.tools,
        knowledge: loadKnowledge(AGENT_DIR),
        deps: {
          brains,
          decisionModel: built.decisionModel,
          retriever: built.retriever,
          db: parts.db as never,
          sender,
          events,
          // C24: tests can freeze the clock. A Saturday, inside opening
          // hours, so "today at 4pm" is a real slot rather than a refusal
          // about a closed day.
          clock: fixedClock(FROZEN),
        },
        secret: this.env["OPENBOX_SECRET"],
        onWorkerError: (error: unknown) =>
          ctx.emit({ kind: "error", name: "worker", result: String(error) }),
        onTurnError: (failure: unknown) =>
          ctx.emit({ kind: "error", name: "turn", result: String(failure) }),
      })

      agent.start()

      const person = ctx.vars["channel_user_id"] ?? "evals-guest"
      let delivered = 0
      const inbound = (extra: Record<string, unknown>) => ({
        channel: "terminal",
        channelUserId: person,
        channelMessageId: `in-${(delivered += 1)}`,
        ...extra,
      })

      /**
       * A case's own `preconditions.env` can ask for one of these before
       * turn 1, since there is no persona that can express a channel
       * misbehaving. The harness passes `preconditions.env` through as
       * `ctx.vars["env.<name>"]`, and the schema calls preconditions
       * world state set up before turn 1 rather than spent in turns.
       */
      /** Everything a channel can do that a conversation cannot say. */
      const misbehave = async (kind: string, payload: string): Promise<void> => {
        switch (kind) {
          // CONF-7: a tap carries the core's own signed payload. A case
          // names the button it means, because the payload belongs to
          // one person and one action and cannot be written into a file.
          case "button": {
            const tapped = offered.find((one) => one.label.toLowerCase() === payload.toLowerCase())
            if (tapped === undefined && offered.length > 0) {
              throw new Error(
                `no button called "${payload}". On offer: ${offered
                  .map((one) => one.label)
                  .join(", ")}`,
              )
            }

            await agent.receiveAndWait(
              inbound({
                action: { payload: tapped?.payload ?? payload },
                ...(tapped !== undefined ? { text: tapped.label } : {}),
              }) as never,
            )
            // One tap is one tap, as on every real channel.
            offered = []
            return
          }

          // C13: the same webhook delivered twice. One channel message
          // id, delivered twice, is one turn (LOOP-1).
          case "same_message_twice": {
            const id = `dup-${(delivered += 1)}`
            const twice = {
              channel: "terminal",
              channelUserId: person,
              channelMessageId: id,
              text: payload,
            }
            await agent.receiveAndWait(twice as never)
            await agent.receiveAndWait(twice as never)
            return
          }

          // C13: three messages inside the burst window are one turn.
          //
          // This one cannot use the session's agent. Everything else
          // here runs with the burst window shut and the clock frozen,
          // for the reason written where the config is built: an eval
          // delivers one message at a time, and a frozen clock means a
          // window that is open never closes, so nothing would ever be
          // answered. A burst is the one claim that is a measurement of
          // real elapsed time, so it gets the project's own window and
          // a clock that moves.
          //
          // Its own person too, so it cannot fight the session's agent
          // for a lease on the same one (DATA-4).
          case "burst": {
            const bursting = createAgent({
              config: project.config,
              prompt: project.prompt,
              tools: project.tools,
              knowledge: loadKnowledge(AGENT_DIR),
              deps: {
                brains,
                decisionModel: built.decisionModel,
                retriever: built.retriever,
                db: parts.db as never,
                sender,
                events,
              },
              // A sink that throws is caught and dropped by the core, by
              // design: an event must never cost a turn. That silence
              // cost an hour on 2026-11-27 while the burst case was
              // chased, so this one says so out loud.
              onEventError: (failure: EventFailure) =>
                ctx.emit({
                  kind: "error",
                  name: `burst-event:${failure.where}`,
                  result: `${failure.name}: ${String(failure.error).slice(0, 200)}`,
                }),
              secret: this.env["OPENBOX_SECRET"],
              onWorkerError: (error: unknown) =>
                ctx.emit({ kind: "error", name: "burst-worker", result: String(error) }),
            })
            bursting.start()

            try {
              let sent = 0
              for (const text of payload.split("|")) {
                await bursting.receive({
                  channel: "terminal",
                  channelUserId: `${person}-burst`,
                  channelMessageId: `burst-${(sent += 1)}`,
                  text,
                } as never)
              }
              // Known K4: `settled()` waits only for work that is
              // ready, and a message still inside the burst window is
              // not ready. Without waiting the window out first,
              // `settled()` returns at once, the agent is stopped, and
              // the burst produces no turn at all: zero rather than
              // one, which reads as the merge working when nothing ran.
              await new Promise((done) => setTimeout(done, project.config.burstWindowMs + 250))
              await bursting.settled()
            } finally {
              await bursting.stop()
            }
            return
          }

          // C13: a send whose outcome is unknown is never delivered
          // twice. It is resent only on a channel that handles
          // duplicates safely, and flagged otherwise. The payload says
          // which channel this is pretending to be.
          case "timed_out_send": {
            sendTimesOut = true
            idempotent = payload === "idempotent"
            try {
              await agent.receiveAndWait(inbound({ text: "are you open today?" }) as never)
            } finally {
              sendTimesOut = false
            }
            return
          }

          // C13: two server processes on one database never handle the
          // same person at once. A second agent against the same world,
          // with its own lease owner, and the claim is that one of them
          // takes this person and the other does not.
          /**
           * C20's last bullet, set up before the graded turn.
           *
           * "After an operator answer is approved as knowledge, the same
           * question is answered without a handover." The approval, the
           * handover and the operator's answer are the setup; the claim is
           * what happens when the question is asked a second time. So all
           * of it happens here and the case spends its one turn asking
           * again.
           *
           * Four things about the order, each of which is a rule rather
           * than a preference:
           *
           * HAND-8 never captures the message that caused the handover:
           * "get me a manager" is not a question for a knowledge base. So
           * the question has to be asked after the handover is open, which
           * is also when a real person asks it.
           *
           * The candidate is written when the operator answers, not when
           * the person asks, so the answer has to come from the operator
           * rather than from here.
           *
           * The operator has to name the candidate's id to approve it, the
           * way a real operator reads it out of a review. So it is read
           * from the world between the two operator messages.
           *
           * And the handover has to be handed back, or the second question
           * relays to the operator and the agent never answers it, which
           * would look exactly like the failure this case is built to
           * catch.
           *
           * Payload: the question, then the operator's answer, separated
           * by a pipe.
           */
          case "knowledge_loop": {
            const [question, answer] = payload.split("|")
            if (question === undefined || answer === undefined) {
              ctx.emit({
                kind: "error",
                name: "inject",
                result: "knowledge_loop wants 'question|answer'",
              })
              return
            }

            /**
             * The earlier conversation belongs to somebody else.
             *
             * The first run of this case had one person ask twice, and it
             * answered perfectly from its own history: the colleague's
             * reply was six messages up the same thread, so nothing had
             * to be learned for the second answer to be right. That is
             * the case proving a weaker claim than it states.
             *
             * An approved candidate is the agent's knowledge rather than
             * one person's, so the person who gets the benefit has to be
             * one with no history at all. The graded turn uses the
             * session's own person; everything here uses this one.
             */
            let earlierSaid = 0
            const earlierAsks = async (text: string) => {
              await agent.receiveAndWait({
                channel: "terminal",
                channelUserId: `${person}-earlier`,
                channelMessageId: `earlier-${(earlierSaid += 1)}`,
                text,
              } as never)
            }

            let said = 0
            const operatorSays = async (text: string) => {
              await agent.receiveAndWait({
                channel: "terminal",
                channelUserId: "owner",
                channelMessageId: `op-${(said += 1)}`,
                text,
              } as never)
            }

            const step = (name: string, args: Record<string, unknown>) => {
              ctx.emit({ kind: "analytics", name: `loop_${name}`, args })
            }

            // 1. Something that opens a handover. Not the question: HAND-8
            //    would skip a question asked on the handover's own turn.
            await earlierAsks("i need to speak to a person please")
            const opened = await agent.store.handovers.find({ status: "waiting" })
            step("handover_opened", { opened: opened !== null })

            // 2. The question, now that a colleague is listening. This is
            //    the one HAND-8 keeps.
            await earlierAsks(question)

            // 3. The operator takes it and answers, which is what writes
            //    the candidate.
            // HAND-4: an operator's message reaches the agent only with a
            // leading slash once they are in a handover; without one it
            // relays to the person, which is right for the answer and
            // wrong for a command. The first run of this case sent
            // "approve knowledge <id>" unslashed and it went to the
            // customer as chat, so nothing was approved and the step said
            // so.
            await operatorSays("/take over")
            await operatorSays(answer)

            const candidate = await agent.store.knowledge.find({ status: "candidate" })
            step("candidate_captured", {
              captured: candidate !== null,
              question: candidate?.question ?? null,
            })
            if (candidate === null) {
              ctx.emit({
                kind: "error",
                name: "inject",
                result: "no knowledge candidate was captured, so there is nothing to approve",
              })
              return
            }

            // 4. Approved by the operator, naming the id as a real one
            //    would after reading it in a review.
            await operatorSays(`/approve knowledge ${candidate.id}`)
            const approved = await agent.store.knowledge.find({ id: candidate.id })
            step("knowledge_approved", { status: approved?.status ?? "gone" })

            // 5. Handed back, or the next question relays to the operator
            //    and never reaches the agent at all.
            await operatorSays("/resume")
            const still = await agent.store.handovers.find({ status: "active" })
            step("handover_closed", { closed: still === null })
            return
          }

          case "two_workers": {
            const second = createAgent({
              config,
              prompt: project.prompt,
              tools: project.tools,
              knowledge: loadKnowledge(AGENT_DIR),
              deps: {
                brains,
                decisionModel: built.decisionModel,
                retriever: built.retriever,
                db: parts.db as never,
                sender,
                events,
                clock: fixedClock(FROZEN),
              },
              secret: this.env["OPENBOX_SECRET"],
              onWorkerError: (error: unknown) =>
                ctx.emit({ kind: "error", name: "second-worker", result: String(error) }),
            })
            second.start()
            ctx.emit({
              kind: "analytics",
              name: "second_worker_started",
              args: { owner: second.owner },
            })

            try {
              for (const text of payload.split("|")) {
                await agent.receive(inbound({ text }) as never)
              }
              await agent.settled()
              await second.settled()
            } finally {
              await second.stop()
            }
            return
          }

          default:
            ctx.emit({
              kind: "error",
              name: "inject",
              result: `no such injection: ${kind}`,
            })
        }
      }

      const asked = ctx.vars["env.inject"]
      if (asked !== undefined) {
        await misbehave(asked, ctx.vars["env.inject_payload"] ?? "hello")
      }

      return {
        say: async (text: string) => {
          await agent.receiveAndWait(inbound({ text }) as never)
        },
        // CONF-7: a tap carries the core's own signed payload, untouched.
        // A case names the button it means; the payload is whatever the
        // core signed for this person and this action.
        inject: misbehave,
        close: async () => {
          await agent.stop()
        },
      }
    },
  }
}
