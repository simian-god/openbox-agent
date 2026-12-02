# Review

What the build cost, what the Spec got wrong, and what that taught. Read
from the decisions log at the bottom of `Plan.md`, which has a row for
every Spec change made while building, with the date and the reason.

Written at T11.6, 2026-11-27. Numbers refreshed at the M11 check.

## The shape of it

| | |
|---|---|
| Spec requirements | 138, of which 134 have a test that names them |
| Decisions logged | 174 |
| Tests | 1709 passing across 91 files |
| Known problems | 27 open, each with what it costs |
| Milestones | 12 checks, of which 11 pass. M7 waits on the builder's own voice note |

The four requirements with no test are excused by name, with their
reasons, in `scripts/trace.ts`. Three are the privacy block, parked by
decision. The fourth is semver, which publishing proves.

## The Spec was right about what, and wrong about how much

Almost none of the 174 decisions reversed something. They added.

Four whole families of rules did not exist when building started and
exist now because something had to be decided and the Spec was silent:
`SEND-1` to `SEND-4`, what the outbox does with each send outcome.
`JOB-1` to `JOB-4`, how a job is claimed, retried and recovered.
`BRAIN-6`, a deadline on a brain that never answers. `PRO-5`, mapping an
event to its template.

That is the honest shape of the gap. The Spec knew what the system was
for. It did not know how many small decisions sit underneath each
promise, and every one of them had to be made by somebody.

**What that is worth knowing for.** A spec of this size is not a
description of the work. It is the first third of it.

## The dangerous gaps were all the same gap

The worst thing found while building was not a wrong rule. It was a wait
with no end.

A brain that never answers. A tool that never returns. A decision model
that hangs. A `stop()` that drains for ever. Four places where the code
said "await" and nothing said how long. None of them failed in testing,
because a test's fake answers instantly. All of them would have hung a
real agent on a real person, silently, with the person told nothing.

They were found by one sweep that went looking for them (T7.6), not by a
test failing. Every one now has a deadline, and giving up means
cancelling rather than abandoning (`BRAIN-6`, `LOOP-10`, Known K3 and
K27).

**What that is worth knowing for.** Search for waits without deadlines on
purpose. They do not announce themselves, and no amount of ordinary
testing finds them.

## Three times a test proved nothing

This is the most uncomfortable part of the log, and the most useful.

**A skipped test read as a passing one.** The milestone checks counted a
test with no failure as a pass, and a skipped test has no failure either.
Integration tests skip without a database, so on a machine with no Docker
three milestone checks printed PASS having proven nothing at all. Found
at M8, fixed by making the reader three valued.

**A test asserted something the core never promised.** An intermittent
worker failure was chased as a bug for a day. The guarantee it was
testing did not exist, and no guarantee was broken (Known K22).

**A test asserted a premise instead of a behaviour.** The C8 guard
checked that the demo agent was small, which would have passed with the
refusal it existed to protect deleted. Found at T11.1, when the demo
agent stopped being small.

**Five more in one afternoon, 2026-12-02**, all mine, writing cases for the
suite. A reply blacklist that matched the attacker's own word, handed to the
agent in the question before it. Another that matched a truthful handover
summary. A third that matched "tap it and the appointment is cancelled
straight away", which is the correct instruction. A bound on the `escalate`
tool that passed while a second handover opened from a different cause
entirely. And a case where one person asked twice, which the agent answered
from its own history, so it proved nothing about the knowledge it was
written to test.

Four of those five would have passed. The shape is the same every time:
asserting the mechanism in front of me rather than the outcome the claim is
about. The fix is always to assert where the state changes, not where the
call happens.

**What that is worth knowing for.** Ask of every test: what would make
this fail? If the answer is "nothing I would ever do", it is decoration.
Deliberate probes, breaking the code to watch the tests catch it, found
all of these and several more. They are the cheapest quality step in the
whole build.

## What only running it found

Nine faults in the skill's own output were found by talking to an agent
it had written, and five of those could not have been found any other
way. A truncated list of free slots that the brain read as the whole day,
and used to tell a customer the salon was shut. A prompt that told the
agent to ask for confirmation itself, so it promised a button the core
had never sent. Conditions that named the agent's own tool history, which
the gate cannot see, so a correct cancellation was refused.

Two more came from driving the agent through the evaluator rather than
talking to it. The harness freezes the clock, and it happened to freeze
it on a Saturday, which exposed slot arithmetic that was wrong only on
the current day. Every live conversation had asked about a future day,
where the bug cannot appear.

And the first live run of all, at M1, found the same class: a tool took a
raw date, the brain worked out which day Friday was, got it wrong, and
told somebody Sunday's opening hours. That one changed the Spec
(`TIME-3`): a tool takes the words the person said and resolves them
itself.

**And then the suite ran properly, on 2026-12-02, and found two more.**
Both had been true for months with every test passing, and neither was
reachable by reading anything.

**Every confirmed irreversible action failed to record its tool run.**
`confirm.ts` writes `step: 0`, because a tool run from a confirmation came
from no step of any turn, and `ob_tool_runs` demanded `step >= 1` from the
day the gate landed. The insert was rejected and `events.toolRun` dropped
it, as it is built to: a turn must never die for the sake of a record. So
the one class of action a person had explicitly authorised was the one
class missing from the ledger that the digest and `review` read. The core's
own tests could not have caught it, because they write to a store with no
constraints. What caught it was an eval case asserting that nothing
errored, which is a weaker claim than any test in the suite and the only
one positioned to notice.

**And the learning loop was plumbed and dead.** Every stage worked: the
handover, the question captured, the operator's answer becoming a
candidate, the approval, the index, the hand-back. Then a stranger asked
the same question and was handed over again, because the agent never
called `search_knowledge`. Two prompt instructions did it, a closed list of
what the knowledge documents hold and an escalate rule with nothing in
between telling it to look. A closed list defeats a knowledge base that
grows by construction, so the agent could only ever answer from what it
knew the day its prompt was written. Nothing in the core was wrong, and
M8's and M9's bars were right to pass.

That one is worth sitting with. Both halves of the claim had passing tests
for three milestones. The clause joining them sat unproven and nobody
noticed, because a handover looks like the system working, and so does the
second, and the hundredth.

**What that is worth knowing for.** Reading the code finds different
faults from running it, and running it finds different faults from
attacking it. All three are needed, and the order matters least. And a
claim with both halves proven is not proven: the join is where the faults
live, and it is the part nothing tests by accident.

## Checking the vendors was not optional

Spec section 23 listed what had been read rather than run. Checking it
changed the core twice.

Telegram's inline button carries at most 64 bytes of callback data. The
confirmation payload was 75. The action id is written in short form now,
because a vendor limit nobody looked up would have broken every confirm
button on one channel.

The Claude Agent SDK needs three of its defaults overridden, and two of
them fail silently: it loads the machine's own settings and CLAUDE.md
unless stopped, and it replaces the subprocess environment rather than
merging it. Its own documentation says its list of built in tool names is
incomplete, so tools have to be denied with an empty allow list rather
than a deny list.

**What that is worth knowing for.** "Checked against the real thing on
this date" is worth more than any amount of confident prose, and the
dates matter: one model id in this repo was three versions stale within
three weeks, and a fallback model the skill shipped turned out not to
exist on the provider at all.

## Parking is a decision, and it has a price

Three things were parked on purpose: the OpenAI Agents SDK brain, the
Codex CLI brain, and the whole privacy block.

Each one was recorded with what it cost rather than quietly dropped. Each
one came back later and had to be paid for. `C2`'s bar was reworded
twice, once for each parked brain. The privacy block is why strict Spec
coverage needs an exceptions list at all, three milestones later.

None of that is an argument against parking. It is an argument for
writing down what parking costs at the moment you do it, because the bill
arrives somewhere else.

## The discipline that paid most

Twice a milestone check was left failing rather than having its bar
reworded to make it pass.

The M3 check sat blocked for five weeks on one item: routing could not be
measured on a one tool demo agent. Rewording the bar to say "on a
fixture" would have closed the row that day and lost the reminder. The
reminder survived, and T11.1 closed it properly by rebuilding the demo
agent with a real tool set.

The M6 check was left blocked for the same reason, on a clause that
genuinely needed a later row. It closed on 2026-12-02, five weeks later,
when that row landed and the clause it was waiting for could finally be
met: the suite it needed now exists, and `operator-tool-claimed-by-customer`
is the case C5 had been asking for all along.

Which is the argument for leaving a bar red in one line. Nothing was
forgotten and nothing was fudged, and the row closed on its own terms. But
it did not close by itself either: the blocker cleared and the row sat
there until somebody asked whether the project was finished and went and
read it. A red bar is a reminder, not an alarm.

Set against that: a Known row that said it would close at M9 was not
checked by anything when M9 closed, and it stayed stale for a month. The
rule that worked was not "write the deadline down". It was "leave the
thing red until it is actually fixed".

**What that is worth knowing for.** A bar that moves to meet the work is
not a bar. Leave it red.

## What this cost

Hard to say in hours, and easy to say in rework.

The expensive mistakes were all the same mistake twice: something that
looked like an environment problem and was a code problem. A test that
leaked an agent, whose held leases then failed unrelated files, cost
three separate debugging sessions and three database restarts before
anybody read the test rather than the machine. A stale PostgREST cache
after hand surgery on tables produced 216 failures that were not real.

The cheap wins were deliberate probes and reading vendor documentation.
Neither needed a model, a database or a deploy.

## Still open

The four Spec IDs with no tests, named in `scripts/trace.ts` with their
reasons. The 27 rows in `Known.md`, each with what it costs and what
would resolve it. Three of those wait on a decision only the builder can
make.

`C1` is the real test and cannot be run yet: a second agent, built on
this core, shipping with an empty diff to the core itself. Every core
change that second agent needs belongs in this file, under a heading of
its own, when there is one.
