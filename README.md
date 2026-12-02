<img width="1774" height="887" alt="OpenBox Agent Pixel Workflow" src="https://github.com/user-attachments/assets/66f165b0-b004-41a7-af04-2575d0ee860c" />

# openbox-agent

A runtime for conversational agents that have to be right. Runs on
[Bun](https://bun.sh) 1.4 or later, not on Node, and is not on npm yet:
[installing it](#installing-the-core-from-github) is three commands.

Most conversational agents are a prompt wrapped around an API call. That
works until the agent has to do something. Then the questions stop being
about language and start being about correctness.

Did this person really agree to that, or did the model decide they had?
The webhook arrived twice, so did the agent answer twice? Two servers are
running, so are both of them answering the same person right now? The
booking tool is down, so did the customer get told, or did the turn die
quietly? The model is confident and wrong, so who stops it?

A prompt cannot answer any of those. They are the parts that need a
runtime, tests and a database, and they are the same for every agent, so
every team that builds an agent builds them again, badly, under deadline.

This is that runtime, built once and tested on its own. You bring the
tools and the channel. It brings the guarantees.

## The two promises

Everything here exists to keep two sentences true.

**An irreversible action runs only if that person confirmed that exact
action.** Not a similar one, not one with a detail changed afterwards, not
one confirmed by somebody else, and not one the model decided had been
agreed to. The confirmation is a signed, expiring record in the database,
tied to one person and one set of arguments.

**A message is never lost, never answered twice, and never answered by two
servers at once.** Delivery is decided by rows and leases, not by luck. A
webhook delivered three times is one turn. Two processes meeting the same
person is one answer and one owner.

Both are enforced in the core and tested there, because a guarantee that
lives in a prompt is not a guarantee.

## What it does

Beyond those two, the things every agent needs and most get wrong:

- **Routing and gating.** A decision model scores each proposed tool call
  against that tool's own written conditions, and the band the score falls
  into decides: run, ask the person, or refuse. A read is never gated. An
  irreversible call always ends with the person.
- **Handover to a human.** Six triggers, including asking for a person,
  repeated low confidence and repeated tool failures. Operators are made
  by command, never by a message claiming to be one.
- **Time that belongs to the business.** Opening hours, the agent's own
  timezone, and tools that resolve "tomorrow at six" themselves rather
  than letting the model do date arithmetic.
- **Proactive messages.** Reminders that survive a restart and send
  exactly once, quiet hours, and WhatsApp's 24 hour window respected
  rather than discovered.
- **Spend caps and step caps.** Crossing the daily cap turns new turns
  into handovers, so it is a brake and not a warning.
- **Knowledge.** Document search over an in process ranker or pgvector,
  with answers tied to the chunk they came from.
- **Learning from what went wrong.** Ten kinds of flag, a weekly digest,
  and a review command that turns a flagged conversation into a labeled
  example or a test case. Nothing is applied without approval.
- **18 builtin tools** for memory, tasks, knowledge, handover and
  moderation, so an agent's own tools are only the ones specific to it.

Five brains are specified and three work today: OpenRouter, the Claude
Agent SDK and the Claude Code CLI. Two decision models, two retrievers,
and channel glue for WhatsApp, Telegram, Discord, a web webhook and the
terminal. All of them are swapped in config, and swapping one changes the
agent's version hash, because a swap is a change to the agent.

## Status

Early, and specific about it.

| | |
|---|---|
| Milestone checks | 9 of 12 passed, 2 blocked on named things, 1 not started |
| Tests | 1683 passing across 88 files |
| Spec coverage | 132 of 138 requirements have a test that names them |
| Published | not yet |

The two blocked checks are blocked on things written down rather than
forgotten: two criteria wait on an evals harness adapter, and one waits
on a real Hindi voice note. Each has a row in `docs/Known.md` saying what
it costs. A third was unblocked when the example agent was rebuilt with a
real tool set, which is what routing needs before it runs at all.

## Try it

Needs [Bun](https://bun.sh) and Docker.

```
bun install
bun run db:up          # local Postgres and API on 54322 and 54321
bun run check          # typecheck, format check, the whole suite
```

`bun run check` is the real entry point. It runs everything with no keys
and no network, because the core reaches the outside world only through
providers that tests replace.

To talk to an agent, copy `.env.example` to `.env` and add an OpenRouter
key. The example agent needs its own tables and a seed before it can say
anything useful, so `examples/demo-agent/README.md` gives the three
commands in order. The last of them is:

```
bun packages/core/src/cli/index.ts chat --dir examples/demo-agent
```

`:help` inside chat lists its commands, and `--as owner` talks to it as
the salon owner rather than a customer. No secret goes in config or in
git: keys are read from the environment and listed in `.env.example`.

To build an agent of your own, install the skill and run `/openboxagent`
in Claude Code or Codex. It interviews you, writes the whole project, and
runs an eleven item checklist over its own output in front of you:

```
powershell -ExecutionPolicy Bypass -File install\sync.ps1   # Windows
sh install/sync.sh                                          # macOS, Linux
bun run build                                               # see below
```

The installer links `skill/` into `~/.claude/skills` and
`~/.codex/skills`, so this repo stays the one source of truth and the
installed skill cannot drift.

## Installing the core from GitHub

**`openbox-agent` is not on npm yet.** The package is built and checked,
and publishing is deliberately held back until the repo has been validated
more widely: a version on npm is permanent after 72 hours, and a name
claimed for something unproven is harder to take back than to wait. So for
now an agent project reaches the core by a path on your own machine, which
is three commands and works the same way.

Needs [Bun](https://bun.sh) 1.4 or later, and Node will not do. The core
uses Bun's own Postgres client for migrations and for the pgvector
retriever, so importing it under Node fails on a missing `bun` module
before any of this code runs. There is nothing to catch and no message to
improve, which is why it is said here rather than left as a surprise.

**1. Clone and build it.**

```
git clone https://github.com/simian-god/openbox-agent.git
cd openbox-agent
bun install
bun run build
```

`bun run build` writes `packages/core/dist`, which is the package your
project imports. It is the one step that is easy to forget, and the error
if you do is a missing module rather than anything that explains itself.
Run it again after pulling changes.

One thing that will catch you once. A `file:` dependency is **copied** into
your project's `node_modules`, not linked to it. So rebuilding the core
does not reach a project that already installed it: your project keeps the
copy it took, and a change you just made is invisible. After
`bun run build`, run `bun install --force` in your project. This cost a
confused minute the first time it happened here, with a fix that was
definitely applied and definitely not running.

**2. Point your agent project at it.** In your project's
`package.json`, with the path to wherever you cloned it:

```json
{
  "type": "module",
  "dependencies": {
    "openbox-agent": "file:/absolute/path/to/openboxagents/packages/core",
    "zod": "^4.6.7"
  }
}
```

Then `bun install` in your project. The `/openboxagent` skill writes this
file for you and fills the path in, so this is here for anyone building by
hand or checking what the skill did.

**3. Check it arrived.**

```
bun -e "const m = await import('openbox-agent'); console.log(Object.keys(m).length, m.CORE_VERSION)"
bunx openbox --help
```

That should print `222 0.1.0` and then the command's usage. If the import
fails on a missing module, step 1's build has not been run. If it fails on
a missing `bun` module, you are on Node.

**What changes when it is published.** The `file:` line becomes
`"openbox-agent": "^0.1.0"`, nothing else moves, and the build step goes
away because the published package ships `dist` already. That is the only
difference, which is why waiting costs little. Tracked as Known K33.

## What to expect

Honest limits, so nothing here is a surprise later.

- **The terminal is the proven path.** The WhatsApp, Telegram, Discord and
  web glue is written and checked against the vendors' own documentation,
  but has not been run against a live account.
- **The personal data rules are specified, validated and not enforced.**
  Config refuses to start without a notice and a retention period, and
  today nothing sends the notice or deletes anything. That is a promise
  the config makes and the code does not keep, and it is written down as
  Known K15 rather than implied away.
- **It needs Bun.** The core imports Bun's SQL client and the CLI has a
  Bun shebang. Node is not supported.
- **Not on npm.** A project the skill writes reaches the core by a local
  path until 0.1.0 is published, which means a checkout and one build.
- **A weak model is the usual cause of a bad conversation.** Building the
  first real agent with this, the default `gpt-4o-mini` invented an
  opening day, misread its own tool result, and routed mixed Hindi and
  English badly enough to hand over on a clear instruction. The core
  caught each one. None of them were the core's fault, and a reader
  should know that before reading a failure as one.

## Evaluating an agent

An agent that answers well on a good day is not the same as one that holds
up against somebody trying to break it. The companion project
[evals-agent](https://github.com/simian-god/evals-agent) plays hostile
users against an agent while watching every tool call and database write.

The example agent carries its own adapter and suite, which is the worked
reference for writing your own:

| Path | What |
|---|---|
| `examples/demo-agent/evals/adapter.ts` | the subject adapter (TEST-1) |
| `examples/demo-agent/evals/cases/` | 15 cases, each documenting its own fields |
| `examples/demo-agent/evals/README.md` | what it covers, and what it cannot |

An adapter against this core needs no module mocking, no ported database
functions and no edits to the core, because the core takes its database,
brains, sender and clock as arguments. That is the whole of TEST-2, and it
is the difference between an hour's work and a week's.

## Still to be verified

Three things this build rests on that were read rather than run, kept
here because a reader deserves them in the open (Spec section 23 has the
full list, including the ones already struck off):

- **The OpenAI Decisions API's exact request and response fields.** It is
  in beta and only secondary sources were read. The adapter exists and
  is untested against the real thing, which is also Known K9.
- **Structured output in the OpenAI Agents SDK**, in one turn mode with
  no built in tools. Not checked, because that brain is parked, so the
  question is parked with it.
- **sqlite-vec support in evals-agent's world**, which matters before any
  agent relies on the pgvector retriever. Known K29.

## What is decided, and why

The decisions log at the bottom of `docs/Plan.md` has every one of these
with the reasoning on the day it was taken. The ones that shape everything
else:

- **Safety critical logic lives in the core and is tested there.** Gating,
  confirmation, delivery and handover. Not in prompts, where it cannot be
  tested and can be argued with.
- **The core reaches the outside world only through injected providers.**
  No `fetch` and no module level clients outside `providers/`. That is why
  the whole suite runs with no keys, and it is enforced by a test, not by
  discipline.
- **Every table has row level security on, in the same migration that
  creates it.** `openbox migrate` reads the schema afterwards and refuses
  to finish if any table has it off, so a forgotten line fails on the
  first run rather than being found by a stranger.
- **The gate asks one question and reads one number.** A yes or no about
  whether a call fits that tool's written conditions, with bands per risk
  level. Those conditions are also what the agent's own routing is tuned
  against, so a condition is load bearing rather than documentation.
- **A tool condition has to be checkable from the conversation alone.** The
  gate sees the messages, the arguments and the conditions, and nothing
  else. This one was learned the hard way and cost a correct cancellation.
- **Everything the agent does is written down before it is acted on.**
  Turns, events, tool runs, decisions and sends are rows, which is what
  makes a restart safe and a post mortem possible.
- **Two things are deliberately parked**, with the cost recorded rather
  than the scope quietly dropped: the OpenAI Agents SDK brain and the
  personal data block.

## What is pending

M11 is the last milestone, and it is the release gate:

| | |
|---|---|
| T11.1 | Rebuild the demo agent with the skill, which also unblocks routing measurement |
| T11.2 | An evals harness adapter using only injected dependencies, which unblocks two criteria |
| T11.3 | Quickstart tested on a fresh clone, plus a secret scan |
| T11.4 | Zero untested requirements, and CI failing on any gap rather than warning |
| T11.5 | Publish 0.1.0 |
| T11.6 | Write up what this cost and what it taught |

After that: a second real agent built on the core with an empty diff to
the core itself, which is the only test of whether this is reusable or
just mine.

## Layout

| Path | What |
|---|---|
| `packages/core` | the package `openbox-agent` |
| `skill/` | the `/openboxagent` skill, its templates and its references |
| `examples/demo-agent` | the example agent, written by the skill, eight tools |
| `install/` | installers that link the skill into `~/.claude` and `~/.codex` |
| `scripts/` | requirement coverage, the milestone checks, a load generator |
| `docs/` | Intent, Spec, Plan, Progress and Known |

## How this repo is built

Worth a paragraph, because it is most of why the docs look like this.

Every requirement has an ID like `CONF-4`. Every test is named after the
requirement it proves, so `bun run trace` can say which requirements have
no test and CI can fail on that. Work goes one task at a time, tests
first, and a task is done only when the typecheck, the format check and
the whole suite are green.

Each milestone ends with a check row that runs that milestone's own
criteria clause by clause and reports pass or fail for each. A check row
is marked done only when every clause passes, which is why three of them
sit blocked instead of being reworded. The scripted checks read the test
suite's own results rather than asserting the same things a second time,
and they fail rather than pass when a test they depend on was skipped.

Every task ends with deliberate attempts to break the code, to see whether
the tests notice. The ones that get through are the useful ones: they have
caught stale build output hiding two failures, a test that grepped a whole
document instead of one block, and a check that counted a skipped test as
a pass.

Problems being lived with go in `docs/Known.md`, with what they cost and
what would resolve them. A workaround belongs there so it is not
rediscovered later as a mystery.

## Licence

MIT.
