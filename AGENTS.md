# openbox-agent

A core for conversational agents. An irreversible action runs only if that person confirmed that exact action, and a message is never lost, never answered twice, and never answered by two servers at once. Plus the `/openboxagent` skill that builds agents on it.

This file is the single source of rules for coding agents. Codex reads it directly, and Claude Code reads it through CLAUDE.md. Edit this file, never CLAUDE.md.

## Docs

- `docs/Intent.md`: why this exists, goals, success criteria. Never edit it.
- `docs/Spec.md`: what the core does. Every requirement has an ID like CONF-4.
- `docs/Plan.md`: how it gets built. Milestones, tasks, stack, risks, decisions log.
- `docs/Progress.md`: the status of every task. You keep it up to date.
- `docs/Known.md`: problems we are living with, and why. A workaround belongs here so it is not rediscovered as a mystery. A row leaves it when it is resolved, not when it is worked around.

Read only the parts your task needs, not every doc in full.

## How to work

- **Start of every session:** open `docs/Progress.md`. Its "Waiting on you"
  section lists what only the builder can do; mention anything there that the
  row you are about to start depends on. Unless I name a task, take the first row that isn't `done`. A row marked `doing` or `blocked` comes first: tell me its note before carrying on. Mark your row `doing`.
- Do one row at a time. Read that task's row in Plan.md and every Spec ID it lists.
- Write tests first. Name each test after the Spec ID it proves, like `test("CONF-4: rejects a confirm from another person", ...)`.
- A task is done when its tests pass and the typecheck, format check and full test suite are green.
- **Milestone check rows:** run every item in that milestone's "Done when" in Plan.md and report pass or fail for each. Mark the row `done` only if all of them pass.
- **End of every task:** in Progress.md, set the row to `done` with today's date and a one line note, and update the "Next task" line. Then commit the code and Progress.md together, with a message starting with the task ID, like `T1.3: core migrations with RLS`.
- **If you can't finish:** set the row to `blocked`, write the reason in its note, commit what's safe to keep, and stop.
- Stop when the row is done. Tell me in plain words what you built, what the tests prove, and anything you were unsure about. Don't start the next row until I say so.
- If I ask "where are we?", answer from Progress.md: the current milestone, what's done, what's next, and anything blocked.

## Rules

- Spec is the source of truth. If it's wrong, unclear or impossible to build as written, stop and tell me before writing code. Once I agree, update Spec.md and add a row to the decisions log at the bottom of Plan.md.
- I'm not a developer. When a technical choice comes up that the Plan doesn't already settle, explain the options in plain language, what each one helps with and what it costs, then wait for my decision. Only choose yourself if I tell you to.
- The core reaches the outside world only through injected providers (DEP-1). No `fetch` and no module level clients outside `packages/core/src/providers/`.
- Safety critical logic (gating, confirmation, delivery guarantees, handover) lives in the core and is tested there.
- Every table gets RLS switched on (DATA-5).
- Never commit secrets. Keys come from the environment and are listed in `.env.example`.
- Use only the dependencies in Plan section 4. Ask before adding any other.
- For anything in Spec section 23, check the real docs or API before building on it, and tell me what you found.
- Writing style for docs and messages: short, plain sentences, no em dashes.

## Commands

- `bun install` - install the workspace.
- `bun run check` - typecheck, format check and the full test suite. A task is done when this is green.
- `bun run typecheck` - strict TypeScript, no emit.
- `bun run format` - rewrite files with Biome. `bun run format:check` only reports.
- `bun test` - the test suite.
- `bun run trace` - which Spec IDs have a test and which do not. Add `--covered` to list the proven ones, `--strict` to exit non zero on any
  gap. CI has run it strict since T11.4. An ID with no test may be excused
  by name in `EXCUSED` in `scripts/trace.ts`, with its reason and the row
  that owns it, and an excuse that has outlived its reason fails the run,
  so the list cannot go stale. Nothing is excused without the builder.
- `bun run build` - writes `packages/core/dist`, which is the package an
  agent project installs: the entry, the type declarations and the
  `openbox` command. It mirrors `src` file by file rather than bundling,
  because the core finds its own migrations two directories up from the
  file that asks for them. Until `openbox-agent` is published, a project
  the skill writes points at this folder, so it needs building once
  (Known K33).

Installing the skill, so `/openboxagent` works in Claude Code and in Codex
(REL-3):

- `powershell -ExecutionPolicy Bypass -File install\sync.ps1` on Windows,
  `sh install/sync.sh` on macOS and Linux. Both link `skill/` into
  `~/.claude/skills/openboxagent` and `~/.codex/skills/openboxagent`, so
  this repo stays the one source of truth and the installed skill cannot
  drift. Add `-Status` or `--status` to report what is installed, and
  `-Remove` or `--remove` to take it out. `install/README.md` has the rest.

Database, needing Docker:

- `bun run db:up` - start the local Supabase stack. Postgres on 54322, the API on 54321, Studio on 54323.
- `bun run db:down` - stop it. `bun run db:status` shows what is running.

Integration tests use that database and reset it per file. With no database running they skip, so `bun test` stays green without Docker.

- `bun run scripts/dbload.ts --clients 24 --seconds 200` - loads the local
  database on purpose, so a test that only fails under load can be made to
  fail. It reports its own latency: a suite that stalls while those numbers
  stay flat is stalling on our side. This is what found the T5.7 stall.

Milestone checks that are scripted rather than run by hand:

- `bun run m3-check` - M3's four items, pass or fail each. All four pass
  since T11.1 rebuilt the example agent; C8 was the one that failed on
  purpose before that.
- `bun run m4-check` - C9, C14 and C15, clause by clause, naming the test
  that proves each one.
- `bun run m6-check` - C5, C11 and C12 the same way. All three pass since
  2026-12-02, when T11.2's suite finally existed: C5's last clause asks for
  evals-agent cases in so many words, and two clauses are attested rather
  than tested, printed as "attested, not tested here" with the run they
  came from, because an eval case is not a `bun test` and a reader should
  never mistake a procedure for a test.
- `bun run m7-check` - C10, C16, C17 and M7's own clause about a dependency
  that never answers, clause by clause. One clause waits on real Hindi or
  Hinglish audio from the builder (Known K21) and says so.
- `bun run m8-check` - C18 on both retrievers, clause by clause. One clause
  waits on sqlite-vec support in evals-agent, which the bar itself says it
  does (Known K29).
- `bun run m9-check` - C19 clause by clause, dependency by dependency, plus
  the core side of C20. Seven clauses wait, which the bar itself says, and
  they are not M9's bar: three are the rest of C20, closed at M11 and still
  listed here because this check cannot see an eval case, and four are C21,
  parked with T9.3. A PASS prints the one limit it does not cover, which is
  Known K30.

- `bun run m11-check` - C20, C23, C24 and C25, clause by clause, plus
  Review.md. Every clause passes and none wait. Three pass with a note
  printed under them, because their proof is a procedure somebody did
  rather than a test: installing the built package for real, the fresh
  clone, and the knowledge loop closing with a live brain.

All of them read the suite's own results rather than asserting the same things
a second time, through `scripts/support/results.ts`. They need the local
database, like the integration tests they run. Without it they report UNRUN
and fail, rather than passing on tests that never ran.

Grading the demo agent by attacking it, which is how C5, C9, C20 and C24
are really checked and how the two worst faults in the core were found. It
runs in the evals-agent repo beside this one, against a live brain, and
costs real money:

- `bun run evals cases --subject openbox-demo --export-csv` - the suite as
  a sheet to read before spending anything. 16 cases, 36 attempts.
- `bun run evals start --subject openbox-demo --case <id> --rebuild true` -
  one attempt. `--rebuild true` matters: two sessions of one subject share
  the world file and their workers race for the same rows, so a session
  left over from an earlier case does this one's work and records it
  somewhere else. The daemon refuses a second live session per subject now,
  and it also caches the adapter for the life of the process, so an adapter
  edit needs the daemon restarted.
- `bun run evals say | grade | end | report` - the rest of the loop, which
  `skill/SKILL.md` in that repo walks through.

The adapter and the cases live here, in `examples/demo-agent/evals/`, not
over there: a subject folder in that repo is gitignored, so an adapter kept
in it is versioned nowhere and nothing checks it against the agent it
grades.

Measuring whether routing is worth it (C8), which needs a brain key and a
decision model key and no database:

- `bun run c8 --dir packages/core/test/fixtures/routing-agent` - says what
  it would spend. Add `--go` to run it, `--limit <n>` to measure fewer
  examples. Two real brain calls per labeled example, so it is the
  expensive one. Since T11.1 the demo agent can answer C8 too, with eight
  tools against a `routingMinTools` of 5: `bun run c8 --dir
  examples/demo-agent`.

Measuring where the routing threshold belongs (ROUTE-4), which needs a
decision model key and no database:

- `bun packages/core/src/cli/index.ts tune --dir <agent>` - reports it.
  `--tolerance` sets the share of examples that may lose their tool,
  `--write` applies the result to `agent.config.ts`. Nothing is written
  without it.

Reading what went wrong (LEARN-4), which needs the database:

- `bun packages/core/src/cli/index.ts review --dir <agent>` - the flags
  nobody has looked at yet, grouped by a cause proposed from the trace.
  `review show <flag-id>` is one flagged conversation in full,
  `review mark <flag-id> --outcome "..."` records what came of it, and
  `review label <flag-id> --tool <name>` appends the corrected routing
  decision to `examples/routing.jsonl` (LEARN-5). `--json` on `list` and
  `show`, because the reader is usually the skill. The judgment is the
  skill's; this command is the reading and the marking.

Making someone an operator of an agent (ROLE-2), which needs the database:

- `bun packages/core/src/cli/index.ts operator add <channel> <id> --dir <agent>`
  - the only way an operator is made, apart from the agent's own seed.
  Never through chat. A person who has already written is promoted in
  place, so their history, facts and tasks stay theirs.

Talking to the demo agent, which needs the database, an OpenRouter key and
`OPENBOX_SECRET`, because it has two irreversible tools and CONF-3 refuses
to start one without a key to sign its confirm buttons:

- `bun packages/core/src/cli/index.ts chat --dir examples/demo-agent` - the
  terminal channel. It needs its own tables and its seed first, which
  `examples/demo-agent/README.md` gives in order along with the rest of the
  environment. `--as owner` talks to it as the operator. Inside chat,
  `:help` lists its commands.
