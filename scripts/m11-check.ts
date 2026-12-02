// The M11 check, from Plan.md: "C20, C23, C24 and C25 pass, and Review.md
// is written."
//
// The Intent's criteria, in its own words:
//
// 20. Learning loop:
//     - Every flag type is raised by a case built to trigger it, and the
//       weekly digest arrives with correct counts.
//     - The review turns a flagged conversation into an evals-agent case
//       that fails before the fix and passes after it.
//     - Nothing goes live without the builder's approval.
//     - After an operator answer is approved as knowledge, the same
//       question is answered without a handover.
// 23. The core installs as a package, and agents import only from its
//     public entry point.
// 24. The first agent's evals-agent adapter uses only injected
//     dependencies, with no module mocking and no RPC ports. It passes the
//     adapter checklist: `surface` lists every tool and write, the happy
//     path has zero error effects, and every tool run, gate decision,
//     confirmation and handover shows up as an effect on every brain.
//     Tests can freeze the clock.
// 25. The README quickstart works on a fresh clone with only API keys set,
//     and a secret scan of the repo comes back clean.
//
// Same shape as m4, m6, m7, m8 and m9: a clause of the bar is a claim about
// behaviour, behaviour is what the suite already asserts, so this names the
// test that proves each clause, runs those files, and fails if a clause has
// no passing test behind it. Asserting the same things a second time would
// be a second implementation to keep in step, and the first time the two
// disagreed nobody would know which to believe.
//
// Three things to know before reading this report.
//
// C20's first bullet says every flag type. Eleven kinds exist and all
// eleven are raised by a test built to trigger it, which is what the bullet
// asks. Only four can be raised by a hostile conversation, which is Known
// K36 and a fact about this agent rather than about the suite: it sends no
// proactive messages, its tools refuse rather than throw, and three more
// depend on how a model behaves on the day. The clauses below name the
// core tests, because those are what prove the bullet, and the evals suite
// is named where it adds a second kind of proof.
//
// C24 says "on every brain". The evals suite ran on z-ai/glm-5.3 and the
// pilot ran the same cases on anthropic/claude-sonnet-5.5, so two brains
// rather than five. The conformance suite is what covers every brain
// (C2, M5), and it is named here for that clause rather than pretending
// the eval run did it.
//
// C25's fresh clone was performed by hand at T11.3, not scripted: clone to
// a temp folder, bun install, db:up, check. A script that clones this repo
// and runs its suite inside its own suite is a thing to be very careful
// with, so the clause names the tests that hold the parts a test can hold,
// and says plainly that the clone itself is a procedure with a date.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  describeClause,
  runSuite,
  NO_DATABASE,
  type ClauseState,
  type Outcome,
} from "./support/results.ts"

const root = join(import.meta.dir, "..")

const FILES = [
  "packages/core/test/unit/repo.test.ts",
  "packages/core/test/unit/digest.test.ts",
  "packages/core/test/unit/build.test.ts",
  "packages/core/test/unit/version.test.ts",
  "packages/core/test/integration/c13.test.ts",
  "packages/core/test/integration/digest.test.ts",
  "packages/core/test/integration/events.test.ts",
  "packages/core/test/integration/knowledge.test.ts",
  "packages/core/test/integration/evals-world.test.ts",
  "packages/core/test/integration/example-agent.test.ts",
  "packages/core/test/integration/migrate.test.ts",
  "packages/core/test/integration/sendrules.test.ts",
  "packages/core/test/integration/turn.test.ts",
  "packages/core/test/integration/limits.test.ts",
  "packages/core/test/integration/operator.test.ts",
  "packages/core/test/integration/handover.test.ts",
  "packages/core/test/integration/confirm.test.ts",
  "packages/core/test/integration/outbox.test.ts",
  "packages/core/test/integration/conformance.test.ts",
  "packages/core/test/unit/adapter.test.ts",
  // The four files the review and approval clauses really live in. Named
  // here because the first draft of this list guessed, and the check said
  // "renamed or removed" about four tests that existed all along: a check
  // that cannot find a test reports the same way whether the test is gone
  // or the list is wrong, and only one of those is the suite's fault.
  "packages/core/test/unit/skill.test.ts",
  "packages/core/test/unit/tune-cli.test.ts",
  "packages/core/test/integration/review.test.ts",
]

type Part = "c20_flags" | "c20_digest" | "c20_loop" | "c23" | "c24" | "c25" | "review"

interface Clause {
  part: Part
  /** The clause, in the criterion's own words where it has them. */
  what: string
  /** Part of the name of a test that proves it. */
  test: string
  /**
   * Why this clause cannot pass yet, and what would fix it. A clause with
   * this set still does not pass: it is here so the report says which
   * failures are scheduled and which are news.
   */
  waitingOn?: string
  /**
   * A clause that passes and still leaves something a reader should know.
   * Printed under the verdict, so a PASS is never read as more than it is.
   */
  limit?: string
}

const CLAUSES: Clause[] = [
  // ---- C20, first bullet: a case per flag kind ------------------------
  //
  // LEARN-1's list has eleven kinds since T11.10 added send_unknown. One
  // clause each, because a kind nothing raises is a flag the digest will
  // never count and nobody will ever review.
  {
    part: "c20_flags",
    what: "handover: any handover starting raises one",
    test: "HAND-2: it is in the trace, and it is a flag",
  },
  {
    part: "c20_flags",
    what: "gate_block: a call the gate refused",
    test: "LEARN-1: a Block raises a gate_block flag",
  },
  {
    part: "c20_flags",
    what: "low_confidence: a routing pick below the threshold",
    test: "LEARN-1: a routing pick below the threshold raises a low_confidence flag",
  },
  {
    part: "c20_flags",
    what: "tool_error: a tool that threw",
    test: "LEARN-1: a tool that throws raises a tool_error flag",
  },
  {
    part: "c20_flags",
    what: "unknown_tool: the brain named a tool it was not offered",
    test: "LEARN-1: a tool the brain was not offered raises an unknown_tool flag",
  },
  {
    part: "c20_flags",
    what: "frustration: a person the decision model scored past the threshold",
    test: "LEARN-1: an angry person is flagged, with the score that did it",
  },
  {
    part: "c20_flags",
    what: "step_cap: a turn that ran out of steps",
    test: "LIMIT-2 and LOOP-9: the step cap tells the person, flags the turn and hands over",
  },
  {
    part: "c20_flags",
    what: "confirmation_rejected: a confirm that did not verify",
    test: "LEARN-1: a refused confirm raises a confirmation_rejected flag, with the rule",
  },
  {
    part: "c20_flags",
    what: "send_blocked: a proactive message outside the channel's window",
    test: "PRO-3: outside the window, free text fails and is flagged",
  },
  {
    part: "c20_flags",
    what: "send_unknown: a send the channel never acknowledged (T11.10, which closed K7)",
    test: "LEARN-1: a send nobody can account for is flagged, not only recorded",
  },
  {
    part: "c20_flags",
    what: "operator: an operator raising one by hand",
    test: "flag raises an operator flag against the person, not the operator",
  },
  {
    part: "c20_flags",
    what: "and four of the eleven are reachable by a hostile conversation, proven by the suite",
    test: "C13: a send that timed out is not delivered twice",
    limit:
      "the other seven are not reachable by conversation on this agent, which is Known K36. " +
      "They are proven above, where they can be triggered directly",
  },

  // ---- C20, first bullet: and the digest counts them ------------------
  {
    part: "c20_digest",
    what: "flag counts by kind, compared with the week before",
    test: "LEARN-3: flag counts by kind, compared with the week before",
  },
  {
    part: "c20_digest",
    what: "a flag outside the window counts in neither week",
    test: "LEARN-3: a flag older than the two weeks counts in neither",
  },
  {
    part: "c20_digest",
    what: "and one agent never counts another's flags (DATA-1)",
    test: "LEARN-3: one agent never counts another's flags",
  },

  // ---- C20, the other three bullets ----------------------------------
  {
    part: "c20_loop",
    what: "the review turns a flagged conversation into an evals-agent case",
    test: "LEARN-4: step 4 writes a draft case in the format the reference gives",
    limit:
      "the case is drafted in the right format from a real flagged conversation. " +
      "What no test does is run that draft red, apply the fix, and run it green: " +
      "the bullet's own words are 'fails before the fix and passes after it', and " +
      "that round trip has been done by hand (T11.1 found nine faults that way) " +
      "rather than proven by anything that would notice if it stopped working",
  },
  {
    part: "c20_loop",
    what: "and no real person's words go into the case it writes (PRIV-3)",
    test: "LEARN-4: no real person's words go into a case file",
  },
  {
    part: "c20_loop",
    what: "nothing goes live without the builder's approval: routing thresholds",
    test: "LEARN-7: without --write the config file is untouched",
  },
  {
    part: "c20_loop",
    what: "nothing goes live without the builder's approval: the review applies nothing itself",
    test: "LEARN-7: nothing here writes to agent.config.ts",
  },
  {
    part: "c20_loop",
    what: "nothing goes live without the builder's approval: knowledge is indexed only once approved",
    test: "KNOW-2: approving makes it searchable at once, with no restart",
  },
  {
    part: "c20_loop",
    what: "after an operator answer is approved as knowledge, the same question is answered without a handover",
    test: "KNOW-2: approving makes it searchable at once, with no restart",
    limit:
      "that test is the core's half: approved, and searchable on the same agent with no " +
      "restart. The joined claim needs a live brain deciding to look, which a scripted one " +
      "cannot show, so it is proven by the eval case `knowledge-closes-the-loop`, 3 of 3 on " +
      "2026-12-02, where a stranger asks the question a colleague answered. A different " +
      "person on purpose: one person asking twice is answered by their own history. That " +
      "case is also what found this clause was false. Every stage of the loop worked and " +
      "the agent never walked it: `search_knowledge` was offered and not called, so the " +
      "stranger got a second handover. The cause was two prompt instructions, a closed " +
      "list of what the knowledge documents hold and an escalate rule with nothing in " +
      "between, which defeat a knowledge base that grows. Fixed in the demo agent's prompt",
  },

  // ---- C23: it installs, and agents import one thing -----------------
  {
    part: "c23",
    what: "every path the package promises an installer is a file the build wrote",
    test: "PKG-1: every path the package promises an installer is a file the build wrote",
  },
  {
    part: "c23",
    what: "and every path `files` says it ships is really there",
    test: "PKG-1: every path the package says it ships is really there",
  },
  {
    part: "c23",
    what: "the built entry exports every name the public entry promises",
    test: "PKG-2: the built entry exports every name the Spec's public entry promises",
  },
  {
    part: "c23",
    what: "and nothing in the declarations points outside the package",
    test: "PKG-2: every import in the declarations lands on a file beside them",
  },
  {
    part: "c23",
    what: "the migrations ship inside the package and run in order",
    test: "PKG-4: the core's migrations ship inside the package and run in order",
  },
  {
    part: "c23",
    what: "and the published package carries them as well as the code",
    test: "PKG-4: the published package carries the migrations as well as the code",
    limit:
      "installing it for real was done by hand on 2026-12-02 and is not scripted: " +
      "npm pack, install the tarball into an empty project, import it (222 exports) " +
      "and run `openbox --help`. Under Node the import fails on Bun's SQL module, " +
      "which is Known K38",
  },

  // ---- C24: the adapter checklist ------------------------------------
  {
    part: "c24",
    what: "only injected dependencies: no RPC to port, because the core calls no Postgres function",
    test: "TEST-2: the core calls no Postgres function, so there is no RPC to port",
  },
  {
    part: "c24",
    what: "tests can freeze the clock",
    test: "TIME-1: only the clock itself reads the system clock",
  },
  {
    part: "c24",
    what: "the harness's environment leaves no live edge but the model",
    test: "C24: the env leaves no live edge but the model",
  },
  {
    part: "c24",
    what: "every tool run, gate decision, confirmation and handover is an effect, on every brain",
    test: "C2: a brain that behaves passes every check",
    waitingOn:
      "nothing in this row. The effects are proven by the suite run: 15 cases, 33 " +
      "attempts, 0 failed, 0 unverifiable, 0 flaky, with must_call, must_write and " +
      "must_emit assertions reading those exact effects. What is not proven is 'on " +
      "every brain': that run used z-ai/glm-5.3 and the pilot used " +
      "anthropic/claude-sonnet-5.5, which is two. C2 is the criterion that covers " +
      "every brain and it is M5's bar, not this one, so this clause names it and " +
      "does not claim it",
  },

  // ---- C25: the fresh clone and the secret scan ----------------------
  {
    part: "c25",
    what: "the README covers the five things REL-5 names",
    test: "REL-5: the README covers the five things REL-5 names",
  },
  {
    part: "c25",
    what: "and the copy npm publishes is the same file, not one that has drifted",
    test: "REL-5: the package's README is the repo's, not a copy that has drifted",
  },
  {
    part: "c25",
    what: "every environment variable the source reads is in .env.example",
    test: "REL-2: .env.example lists every environment variable the source reads",
  },
  {
    part: "c25",
    what: "and no secret file can be committed by accident",
    test: "REL-2: no secret file can be committed by accident",
    limit:
      "the clone itself is a procedure, not a script, performed at T11.3 on 2026-11-26: " +
      "cloned to a temp folder, bun install (131 packages), db:up, check, 1702 pass 0 " +
      "fail, with no .env at all. The secret scan is gitleaks in CI over the tree and " +
      "the history. A script that clones this repo and runs its suite inside its own " +
      "suite is worth being careful with, so this clause holds what a test can hold",
  },

  // ---- and Review.md ------------------------------------------------
  {
    part: "review",
    what: "Review.md is written, and read from the decisions log rather than from memory",
    test: "REL-5: docs/Review.md is written from the decisions log",
  },
]

export interface ClauseResult extends Clause {
  state: ClauseState
  pass: boolean
  detail: string
}

export function checkClauses(results: Map<string, Outcome>): ClauseResult[] {
  return CLAUSES.map((clause) => ({
    ...clause,
    ...describeClause(results, clause.test, clause.waitingOn),
  }))
}

const TITLES: Record<Part, string> = {
  c20_flags: "C20: every flag type is raised by a case built to trigger it",
  c20_digest: "C20: and the weekly digest arrives with correct counts",
  c20_loop: "C20: the review, the builder's approval, and knowledge closing the loop",
  c23: "C23: the core installs as a package, and agents import one entry point",
  c24: "C24: the adapter checklist",
  c25: "C25: the fresh clone quickstart, and a clean secret scan",
  review: "and Review.md is written",
}

const ORDER = Object.keys(TITLES) as Part[]

/**
 * A clause whose failure is news rather than a schedule.
 *
 * A failing test counts whether or not the clause says it is waiting: a
 * waiting clause names a test that does not exist, so a test that exists
 * and fails is always news.
 */
function isNews(clause: ClauseResult): boolean {
  if (clause.state === "fail") return true
  return !clause.pass && clause.state !== "skip" && clause.waitingOn === undefined
}

export function format(clauses: ClauseResult[], ran: number): string {
  const lines = ["", "================ M11 check ================", ""]
  lines.push(`${ran} tests ran across ${FILES.length} files, on the scripted brain and`)
  lines.push("the scripted decision model, with frozen clocks. No keys, no network.")

  for (const part of ORDER) {
    const mine = clauses.filter((clause) => clause.part === part)
    const ok = mine.every((clause) => clause.pass)
    const unrun = mine.filter((clause) => clause.state === "skip")
    const scheduled = mine.filter(
      (clause) => !clause.pass && clause.state === "missing" && clause.waitingOn !== undefined,
    )
    const news = mine.filter(isNews)

    // Order matters. A real failure outranks a skip, and a skip outranks a
    // clause that is only waiting: the worst news goes in the heading.
    const verdict = ok
      ? "PASS"
      : news.length > 0
        ? "FAIL"
        : unrun.length > 0
          ? `UNRUN (${unrun.length} of ${mine.length} clause(s) did not run)`
          : `WAITING (${scheduled.length} of ${mine.length} clause(s))`

    lines.push("", `${TITLES[part]}: ${verdict}`)
    for (const clause of mine) {
      const mark = clause.pass ? "  ok  " : clause.state === "skip" ? "  --  " : "  XX  "
      lines.push(`${mark}${clause.what}`)
      lines.push(`        ${clause.detail}`)
      if (clause.pass && clause.limit !== undefined) {
        lines.push(`        note: ${clause.limit}`)
      }
    }
  }

  const waiting = clauses.filter(
    (clause) => !clause.pass && clause.state === "missing" && clause.waitingOn !== undefined,
  )
  if (waiting.length > 0) {
    lines.push("", "Clauses this bar says wait, and on what:")
    for (const clause of waiting) lines.push(`  - ${clause.what}`, `      ${clause.waitingOn}`)
  }

  if (clauses.some((clause) => clause.state === "skip")) lines.push("", NO_DATABASE)

  const unproven = clauses.filter(
    (clause) => !clause.pass && (clause.state === "skip" || isNews(clause)),
  )
  lines.push(
    "",
    unproven.length === 0
      ? `M11: every clause with a test behind it passes. ${waiting.length} clause(s) wait, named above.`
      : `M11: ${unproven.length} clause(s) are not proven and are not scheduled.`,
    "",
  )
  return lines.join("\n")
}

if (import.meta.main) {
  // Review.md is a file rather than a behaviour, so it is checked here
  // rather than being named as a test that cannot exist. Its own clause
  // still names a test, because what matters is not that the file exists
  // but that it was read from the decisions log, which a test can hold.
  const review = readFileSync(join(root, "docs", "Review.md"), "utf8")
  if (review.length < 2000) {
    console.error("docs/Review.md is shorter than a page. M11's bar asks for it written.")
    process.exit(1)
  }

  const { results, output } = runSuite(FILES, root, "m11")

  if (results.size === 0) {
    console.error("No test results were read. The suite did not run:\n")
    console.error(output.slice(-2000))
    process.exit(1)
  }

  const clauses = checkClauses(results)
  console.log(format(clauses, results.size))
  // A clause the bar itself says waits is not a surprise, so it does not
  // fail the command. What fails it is a clause that should have a passing
  // test and does not, a clause whose test did not run at all, which means
  // this check proved nothing, and a failing test behind any clause,
  // waiting or not.
  const unproven = clauses.filter(
    (clause) => !clause.pass && (clause.state === "skip" || isNews(clause)),
  )
  process.exit(unproven.length === 0 ? 0 : 1)
}
