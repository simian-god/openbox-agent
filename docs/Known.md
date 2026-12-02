# Known

Problems we are living with, and why. One place, so a workaround is not
rediscovered as a mystery.

What goes where:

- **`Known.md`** (this file): a problem that is still true. What it is, what it
  costs, what we did about it, and what would actually resolve it.
- **`Plan.md` decisions log**: a decision that was made and is settled. No longer
  a problem.
- **`Plan.md` risks**: something that might go wrong later.
- **`Spec.md` section 23**: something to check against real docs before building
  on it.
- **`Progress.md`**: the status of a task. A blocked row says what blocks it.

A row leaves this file when it is resolved, not when it is worked around. Say
which it was.

---

## K1. Bun segfaults under Postgres connection churn

**Status:** open, avoided. Not fixed.

**What happens.** Bun 1.4.0 crashes the process with a segmentation fault once
enough Postgres connections have been opened and dropped. It says so itself:
"this indicates a bug in Bun, not your code." Four connections alive in one
process was enough to reproduce it, on Windows x64. The threshold was not
characterised further, so treat four as an observation and not a limit.

**What it costs.** It has cost real time three times, and each hit looked like a
different bug until it was understood. Once here, in T1.3, and twice in
evals-agent.

**What we did.** `migrate` accepts an already open connection instead of making
its own, and the integration tests pass theirs in. Nothing in the core opens a
Postgres connection: the core reaches the database through the injected
supabase-js client, over HTTP, so only migrations and the test support touch
Bun's Postgres client at all.

**What brings it back.** A new `new SQL(...)` in the test support or in a script.
Anything that opens a connection per file or per case.

**What would resolve it.** A Bun release that fixes it. 1.4.0 is pinned here and
in evals-agent, and nobody has checked whether a later patch helps. Moving it
affects both repositories.

**Related:** evals-agent `docs/Known.md` K1, the same bug.

---

## K2. `expect(...).rejects` hangs on a Bun SQL query

**Status:** open, avoided.

**What happens.** Bun's SQL query objects are lazy and only run when awaited.
`expect(query).rejects.toThrow()` never settles, so the test hangs rather than
failing.

**What we did.** `packages/core/test/support/throws.ts` has a `failure()` helper
that awaits the query inside a try and returns what was thrown. Every test that
expects a database error uses it.

**What would resolve it.** A Bun release that settles those promises, or a
different assertion style in Bun's test runner.

---

## K4. `settled()` waits only for work that is ready

**Status:** open by design, and documented.

**What happens.** `agent.settled()` resolves when there is nothing left that
could run right now. A message still inside its burst window (LOOP-3) is waiting
rather than ready, so `settled()` returns while it sits there.

**What it costs.** A caller that wants that message answered has to let the
window pass first. It caught out the C13 burst test, which looked like a worker
bug and was not.

**What we did.** Said so on the method, and the burst test waits out the window.

**What would resolve it.** Waiting for anything pending at all, which never
returns under a frozen clock, so this is a trade rather than a bug.

---

## K5. The workspace resolves `openbox-agent` to source, not to the built package

**Status:** open. Closed at T11.3.

**What happens.** `tsconfig.json` has a `paths` entry mapping `openbox-agent` to
`packages/core/src/index.ts`, so the demo agent can import it by name with no
build step. A published consumer resolves it to `dist` instead, which no build
produces yet.

**What it costs.** Nothing we test exercises the shape a published package has:
its exports map, its types, what `files` includes.

**What would resolve it.** T11.3, which tests a fresh clone and the quickstart,
and T11.5, which publishes.

---

## K8. Jev's own API cannot be live tested, and the route that can is alpha

**Status:** open, accepted.

**What happens.** DM-1 asks for Jev on two routes, and only one of them can be
reached. TypeSafe's own API is in early access behind a waitlist, with no self
serve signup, so `TYPESAFE_API_KEY` cannot be obtained here. OpenRouter serves
the same model to anyone with an OpenRouter key, but it serves it from
`POST /api/alpha/decisions`, which is alpha and says so.

**What it costs.** The TypeSafe route is built from its published API reference
and proven only against recorded responses. If that reference is wrong, nothing
here would catch it. The OpenRouter route has a live test, but an alpha endpoint
may change shape without a version bump.

**What we did.** Both routes share one request and response path, so the live
test on the OpenRouter route exercises almost all of the TypeSafe route too: the
mapping, the validation and the error handling are the same code. Only the URL,
the key and the model id differ. Both default model ids are pinned rather than
floating on `jev-latest`, so a new version cannot arrive under a running agent.
Every response is validated before it becomes an answer, so a contract that
moves shows up as a `DecisionError` rather than a wrong decision.

**What would resolve it.** A TypeSafe key, which needs their waitlist to open, or
OpenRouter promoting the decisions endpoint out of alpha. Worth re-checking both
at T3.3, which looks at the OpenAI Decisions API anyway.

---

## K9. The OpenAI Decisions API documents no usage object and no limits

**Status:** open, worked around.

**What happens.** Its guide and reference describe the request, every
question type and every answer type, but say nothing about a `usage` object,
and give no numbers for how many questions, choices or levels one request may
carry. Billing is per input token, so a usage object probably exists, but
nothing published says what it is called.

**What it costs.** Two things. Spend tracking (LIMIT-3 and the C16 spend cap)
is built as of T7.3 and prices a call from the config's pricing table whenever
the provider reports no cost, so a route that sends `usage.input_tokens` is
covered. What is not covered is a route that reports no usage at all: its
decisions then count as zero and the agent's reported spend is lower than its
bill. Which of those this route is, is exactly the open question.
And the limits this adapter cannot check are checked by the API instead, so a
question that is too big is found out by a 400 rather than refused here. Jev
publishes both of its limits and they are refused before the request.

**What we did.** `usage.input_tokens` is read if it is sent and reported as
zero if it is not, so nothing crashes and nothing invents a number. The score
mapping refuses fewer than two levels, since a score between one level is
meaningless whatever the API allows. The live test prints what the real API
reports for usage, so running it once answers the question.

**What would resolve it.** Running the live test with a real key, which
settles the usage object in one request. The limits need the endpoint to leave
beta, or an answer from OpenAI. Worth re-checking when the beta ends, which is
also when Spec section 23's first line can be struck.

---

## K11. Both repositories share one local database, so their suites collide

**Status:** open, avoided by not running them at once, and by rerunning after
an evals-agent run.

**What happens.** openbox's integration tests and evals-agent's Postgres world
both use the database that `bun run db:up` starts, and both empty it between
files or cases. Run them at the same time and whichever is slower sees its rows
disappear underneath it.

It is not only about running them at once. evals-agent's Postgres world is
disposable: it rebuilds the schema for a case, which leaves the shared database
without the migration rows openbox's `migrate` expects. So the openbox run
*after* an evals-agent run fails too, in `migrate` rather than in an assertion.
That run reapplies the migrations as it goes, so the run after that is green.

**What it costs.** It has produced a batch of failures that look like real bugs
three times: T3.1, T3.4, and T3.5, where the trigger was a sequential
evals-agent subject check rather than a concurrent one. Every time, a clean
rerun was green, which is the tell.

**What we did.** Nothing in code. A failure batch that includes several
unrelated integration files, or a `migrate` error, and passes on a rerun, is
this. Run `bun run check` twice after touching evals-agent and believe the
second one.

**What would resolve it.** evals-agent already has `EVALS_WORLD=sqlite`, which
needs no database at all, and a disposable Postgres on its own port. Pointing
evals-agent at a second database by default would close it properly, and that
belongs in evals-agent rather than here.

---

## K12. The gate cannot say which condition it doubted

**Status:** open by design. Resolved by a Spec change, or by asking per
condition.

**What happens.** GATE-2 says a Confirm tells the brain the call needs the
person's confirmation, "quoting the condition in doubt". GATE-1 asks one yes/no
question, and it comes back as one probability about all of the conditions at
once. Nothing in that number says which condition the model doubted, so the
brain is given every condition the call was judged against instead.

**What it costs.** A list makes a less pointed message than one quoted line
would. The brain still has what it needs to ask the person the right question,
but it has to work out which part is missing, which is the bit a quoted
condition would have done for it.

**What we did.** Quoted all of them, and said so where it happens. Quoting one
would mean guessing, and a guess presented as the reason a call was stopped is
worse than a list.

**What would resolve it.** Either GATE-1 asks one yes/no per condition, all in
one request, which DM-2 allows: that costs more tokens on every gated call and
gives a per condition answer. Or GATE-2 is reworded to ask for the conditions
rather than the condition. The first is a real option and is a builder's
decision, since it trades money for a better message.

---

## K15. The privacy design is one reading of the DPDP rules, not a lawyer's

**Status:** parked by decision, 2026-10-28. T9.3 is not built and the lawyer
conversation is not pending. It comes back when there is a use case for it.

**The decision.** The builder parked the whole of it rather than build three
quarters of it on a reading nobody has checked. When it is built it is to be a
block that is called or not depending on the situation, rather than something
woven through the turn, which is also how it was always specified: PRIV-1 is one
message before the first reply, PRIV-2 is a daily job, PRIV-3 is one operator
tool, PRIV-4 is one read. None of them is in the hot path, so parking costs
nothing structurally and building it later changes nothing that exists.

**What this leaves true, and worth knowing.** `notice` and `retentionDays` are
still required in config and still validated, because PRIV-1 and PRIV-2 say so
and config has always refused an agent without them. Nothing enforces either at
runtime. So an agent today has a notice string it never sends and a retention
number that deletes nothing. That is a promise the config makes and the code
does not keep, and it is the thing to remember before telling anybody this
library handles retention.

**What happens.** Intent goal 21 says the design is "to be confirmed with a
lawyer", and it has not been. So PRIV-1 to PRIV-4 in the Spec are a careful
reading of India's DPDP Rules, written by someone who is not a lawyer. M9 turns
that reading into code.

**What it costs.** Everything here except one thing is only a rewrite if the
reading is wrong. The exception is erasure, which deletes rows: PRIV-3 is the
one operation in this system that cannot be walked back. Finding out afterwards
that something had to be kept means it is already gone, from the test agent and
from anything running. Erasure is also not a `DELETE *`, which is part of why
the reading matters: it deletes seven things, redacts two more down to ids and
timestamps, and writes one row proving it happened. Which bucket each thing
goes in is question 1 below, and it is a judgement rather than a line of code.

The obligations that matter apply from 13 May 2027, so there is time, which is
what makes parking reasonable rather than reckless.

**The questions to take into that conversation.** Each one is a place the Spec
is currently a guess, and each changes what gets built.

1. **What may be kept after someone is erased?** PRIV-3 keeps a hashed
   reference to the person, when it happened and who did it, in `erasure_log`,
   and clears all text from their inbox rows and events while keeping the ids,
   timestamps and event names. Is that the right minimum, and does a hashed
   reference count as erased?

2. **Is the retention period entirely the builder's choice?** Config requires
   `retentionDays` and accepts any number. If the rules set an outer limit for a
   category of data, config should refuse a longer one, and that is a validation
   rule rather than a document.

3. **What must the first contact notice actually say?** PRIV-1 requires a notice
   string and records that it was shown. Is one plain sentence enough, or must
   specific items be listed? If the latter, the notice stops being free text and
   becomes a template with required fields.

4. **Does export have a required shape or deadline?** PRIV-4 returns one JSON
   document with everything stored. A required format or a time limit would make
   it a job rather than a tool call.

5. **Is consent needed for anything the core does beyond the notice?** The
   agent stores conversations, facts about people and transcripts of voice
   notes. The Spec treats the notice as sufficient for all of it.

6. **Does anything change if a person is a child, or outside India?** Neither
   is in the Spec at all, which is either correct or a gap.

7. **One retention period, or one per kind of data?** Config has a single
   `retentionDays` today, covering conversation text, audit records and stored
   facts alike. Should those differ, and is there an outer limit we must
   enforce rather than offer? This decides whether retention is a config field
   or a validation rule.

**What the skill does meanwhile.** SKILL-11 makes `new` ask the builder these
questions in its own words before it writes a config, and stop with a plain
warning when the answer involves health, financial, ID or children's data.
SKILL-12 writes the answers into the agent's own `docs/privacy.md` with a line
saying nobody has reviewed them. That captures a decision and a date. It is not
a substitute for the conversation below, and the answers to questions 2 and 7
change what the skill is allowed to accept.

**What would resolve it.** One conversation with a lawyer, with the seven
questions above, and then a decisions log row per answer and whatever Spec
changes they imply. Before M9, which is five milestones out.

---

## K19. PRIV-3's erasure list predates knowledge entries

**Status:** open, and waiting on the builder. It said "needed before M9 is
built", and M9 was built without it: erasure is T9.3, which you parked on
2026-10-28 (K15), so the deadline this row set itself went away rather than
passed. Checked on 2026-11-26. It still cannot bite, for a better reason than
before: there is no erasure to bite with. It comes back with T9.3.

**What happens.** PRIV-3 names the tables erasure clears: messages, facts,
tasks, pending actions, handovers, flags and the person row. Knowledge is
not among them, because knowledge did not exist when that line was
written, and a candidate holds the person's own words.

**What we did.** `ob_knowledge.person_id` cascades, so erasing a person
takes their candidates with them. That is the safe half, and a test proves
it. The open half is an entry that has already been approved: deleting it
loses an answer the shop now relies on, and keeping it keeps a sentence
the person asked to be forgotten.

**What it costs.** Nothing yet, and less than it looked. Approval is T8.4 and
is built, so approved entries can exist. Erasure was M9 and is not built at
all: T9.3 is parked. So the question needs both halves and has one, which is
why it waits rather than bites.

**What would resolve it.** The builder deciding, before M9: delete the
entry with the person, keep it, or have the operator rewrite it as general
knowledge on approval so no personal words survive. Then one line in
PRIV-3 saying so.

---

## K16. Four brains ship, not the five Intent names

**Status:** open by decision. Resolved by building T5.3, which now sits in After
release.

**What happens.** Intent goal 2 names five brains: OpenRouter, the Claude Agent
SDK, the OpenAI Agents SDK, Claude Code and Codex. The OpenAI Agents SDK is
parked at the builder's decision, on usage limits and reasoning quality. Intent
is never edited, so it still says five and four exist.

**What it costs.** Less than the sentence above suggests.

- OpenAI's models are still reachable, through OpenRouter. What is parked is one
  vendor specific code path, not access to GPT.
- The OpenAI Decisions API is a different dependency, is built, and is tested.
  C3 is unaffected.
- BRAIN-5's fallback chain still has two production brains, and OpenRouter
  itself fronts many vendors.

What is actually lost is the SDK's own features, whatever they turn out to be
worth, and C2's claim that the same conversation runs on five brains rather than
four.

**What we did.** `openai-agents` stays a valid config id with its env key
reserved, and `providersFromConfig` already says plainly that its adapter is not
built rather than failing obscurely. C2's bar was reworded to the brains that
exist, because the blocker is a vendor improving and that has no date, and a
milestone that cannot close would hold M6 to M9 behind it.

**What would resolve it.** T5.3, which is one `ask` function on T5.1's adapter
plus its section 23 check. The adapter is the part that was expensive and it is
already done, so this is cheap whenever it is wanted.

## K21. The Sarvam transcriber will ship untested, and Hinglish is the reason it ships at all

**Status:** open, accepted, and deliberately deferred.

**What happens.** T7.4 builds two transcribers. The OpenRouter one is the one
to reach for, and it will be checked against the real endpoint like every other
provider here. The Sarvam one is built from Sarvam's published API and will not
be run against it, because that needs a `SARVAM_API_KEY` and, to mean anything,
real voice notes in Indian languages and in Hinglish. Neither exists here yet.

**Why it ships anyway.** Sarvam is not on OpenRouter. That was checked against
OpenRouter's live model catalog, not assumed: it serves 28 speech to text
models and none of them is Sarvam's. Saaras is the only route to the 22 Indian
languages plus English that it covers, and the only one with a mode for
code-mixed speech. Intent 17 names exactly that case first. So the choice was
not between two adapters and one, it was between keeping a route to Hinglish
and not having one.

**What it costs.** Two things, and they are different sizes.

The small one: an adapter nobody has run. It sits behind a one method interface
(`transcribe(media) -> { text, language? }`), it is reached only by an agent
whose config names it, and it is proven against recorded responses, so a
contract that has moved shows up as a failure in that adapter and nowhere else.
Nothing else in the core can be affected by it being wrong.

The larger one: we do not know how well the OpenRouter models handle Hinglish,
and that is the question the default rests on. `elevenlabs/scribe-v2` advertises
90 or more languages and Hindi is among them, but code-switching inside a
sentence is where a model trained on one language at a time tends to mistranscribe
or transliterate rather than fail outright. A wrong transcript is worse than a
failed one, because MEDIA-1 stores it as the message text and the brain answers
it as though the person said it. Nothing in the core can detect that.

**What we did.** Built both, defaulted to OpenRouter, and left Sarvam as the
switch to throw if real audio comes out badly. Switching is a config line and no
code change, which is the whole point of DEP-2 being an interface.

**What would resolve it.** Real voice notes. Twenty or so in Hinglish and in two
or three Indian languages, run through both transcribers, with the transcripts
read side by side. That is a measurement, not a build, and it needs a
`SARVAM_API_KEY` and audio from the builder. Until then the default is a
reasonable guess and is written down here as one.

## K23. A transcript is not always words, and the two providers name languages differently

**Status:** open, accepted. Both found by the first live transcription call.

**What happens.** Two things, both small and both real.

A voice note with no speech in it does not come back empty. Half a second of a
440Hz tone came back from `elevenlabs/scribe-v2` as `"[phone beeping]"`, and
through the adapter as `"[beep]"`. So the guard that refuses an empty transcript
does not catch a voice note nobody spoke in: the agent hands `[beep]` to the
brain as what the person said. The brain will almost certainly answer that it
did not catch it, which is roughly the right outcome by accident rather than by
design.

And the two transcribers name languages in different alphabets. OpenRouter
returned `"eng"`, which is ISO 639-3. Sarvam's reference returns `"hi-IN"`,
which is BCP-47. MEDIA-3 does not say which it wants, so whichever arrives is
stored on the person and goes into the runtime block as it is.

**What it costs.** Little, but not nothing.

For the bracketed description: a turn is spent answering noise, and the person
gets a reply that reads as though the agent half heard them. It cannot cause a
wrong action, because a tool call still goes through routing and the gate.

For the language codes: nothing today. `Language: eng` and `Language: hi-IN` are
both perfectly legible to a brain in a prompt. It would start to matter if
anything ever branched on the value, for instance a template picked by language
(PRO-3), because then `eng` and `en` would be two different languages to the
code and one to the reader.

**What we did.** Recorded both rather than guessing at a fix.

A list of bracketed non-speech markers to refuse would be a guess about one
provider's wording, and there are 28 models behind that endpoint. Normalising
language codes would mean choosing a canonical form and mapping to it, which is
a real decision with a real table, and nothing needs it yet.

**What would resolve it.** The bracketed-transcript question is answered by the
same real voice notes K21 is waiting for: if noisy notes turn out to be common,
the answer is probably a confidence threshold rather than a word list, since
`verbose_json` also returns `language_confidence` and per-segment data this
adapter currently ignores. The language-code question should be settled the
first time anything branches on `person.language`, and not before.

## K24. Codex is built but never measured, by decision

**Status:** open by decision. Resolved by one `codex login` and a switch.

**What happens.** The Codex CLI brain has an adapter, unit tests and a place in
C2's candidate list, and it has never been run against the real command. The
builder does not use Codex, so there is no login here to run it with.

Codex is the one brain that takes no API key. It keeps its own login, which is
why it needs `OPENBOX_LIVE_CODEX=1` as well as `OPENBOX_LIVE=1`: with no key to
look for, nothing can tell "not set up" from "broken" without trying it. That
is also why its absence cannot be detected and has to be declared.

**What it costs.** Less than the other two brain gaps.

- BRAIN-4 already says both CLI brains are for building and local testing, not
  for production, so no agent was going to ship on it.
- BRAIN-5's fallback chain has two production brains, OpenRouter and the Claude
  Agent SDK, and C2 passes on both.
- The adapter is proven against a fake `runCommand`, so the mapping, the
  schema file, the answer file and the error handling are all tested. What is
  unproven is the same thing T7.3a found for the Agent SDK: whether the real
  command behaves as its own help says.

That last point is the honest cost, and T7.3a is the reason to state it
plainly. The Agent SDK brain also had a green suite and could not answer
anybody, and only running it found that. Codex is in exactly that position
now: tested against a fake, never run.

Spec section 23 already records what reading its help turned up, including
that Codex has no way to turn its tools off, so `--sandbox read-only` is the
most that can be done and it still reads the filesystem.

**What we did.** Parked it, and reworded M5's bar to the brains that can be
measured here rather than the brains that have adapters. `codex-cli` stays a
valid config id, and the switch stays, so nothing has to be rebuilt.

**What would resolve it.** `codex login` on this machine, then
`OPENBOX_LIVE=1 OPENBOX_LIVE_CODEX=1 bun test packages/core/test/live`. That
runs both the Codex live test and its C2 conversation. Expect minutes, because
it spawns a process per step.

## K25. An image reaches the brain only if the provider can fetch the ref

**Status:** open by design, and documented.

**What happens.** MEDIA-2 sends a picture to the brain as
`{ type: "image_url", image_url: { url } }`, and the url is the channel's media
ref, passed through. Confirmed against OpenRouter's own API reference: a plain
https URL is accepted and so is a `data:` URL.

Passed through means the provider does the fetching, not the core. So a channel
whose media needs an auth header to read, which is how WhatsApp's media
endpoint works, hands over a url the provider cannot open. The picture does not
arrive and the brain answers as though there were none.

This is the opposite of the transcriber, which fetches the bytes itself because
its endpoint takes no url at all.

**What it costs.** For a glue that already has public or signed media urls,
nothing. For one that does not, a photo silently contributes nothing: the
caption still becomes the text and the brain still answers it, so the person
gets a reply rather than an error, which is the part that makes it quiet.

**What we did.** Left the ref as the url and said so here, rather than fetching
and base64ing every image into a data url. That choice is not obvious and the
reasoning is worth keeping: a voice note is a few seconds of audio, while a
photo from a phone is several megabytes, and inlining one as base64 puts it
through the brain's token count on every step of the turn it survives in.
Making that trade for every agent, to fix a problem only some channels have,
is the wrong default.

The way out is deliberately open: `media.ref` is whatever the glue puts in it.
A glue that cannot expose a public url can put a signed url there, or a
`data:` url, and the adapter passes either through untouched. There is a test
for the data url case for exactly that reason.

**What would resolve it.** The channel glue, when WhatsApp is built. It is the
piece that knows how to turn a WhatsApp media id into something fetchable, and
it is the piece that should decide whether that is a signed url or bytes. If
several channels turn out to need bytes, the honest fix is a `fetchImages`
option on the brain adapter rather than a change here.

## K26. A timed out tool is given up on, not cancelled

**Status:** open by design, and documented.

**What happens.** LOOP-10 gives a tool `toolTimeoutMs`, 15 s by default. When it
runs out the turn stops waiting and the brain is told the call took too long.
The handler itself is not cancelled, because `ToolContext` carries no abort
signal, so a handler doing its own HTTP request or query can still be running
after the turn has moved on.

This is the same shape K10 described for the decision model, which is now
closed. The difference is whose code it is: `DecisionModel` is an interface the
core owns and could change, while a tool handler is written by the agent
builder.

**What it costs.** The work is abandoned rather than stopped, so whatever it was
doing may still complete: a row may be written, a request may be charged, a
third party may be told something after the agent has given up hearing about
it. An irreversible call cannot do that unnoticed, because CONF-1 means it was
confirmed and recorded before it ran, but a write tool can.

**What we did.** Timed out the wait rather than the work, and said so here. The
alternative is putting an `AbortSignal` on `ToolContext`, which is cheap to add
and does nothing on its own: a handler that ignores it hangs exactly as it does
now, so the guarantee would read stronger than it is while every existing tool
stayed as it was.

**What would resolve it.** An `AbortSignal` on `ToolContext`, with TOOL-4
saying plainly that a tool doing I/O should pass it on, and the built in tools
leading by example. Worth doing when a real tool is slow enough to need it,
rather than before.

## K27. A `stop()` that gives up leaves work running, and nothing can see it

**Status:** open by design, and documented. The direct cost of fixing K3.

**What happens.** `stop()` now waits at most `stopTimeoutMs`, 30 s by default,
for the turns in flight. That is what closed K3: a deploy drains slowly instead
of never. But giving up is not stopping. The worker has been told not to take
anything new and the pumps have been told to stop, and a turn already inside a
brain call or a tool keeps going until it finishes.

Two things follow, and the second is sharper than it looks.

A person may be answered after the process was asked to stop, because the
outbox row is written and sent by the turn that was still running. That is the
right outcome, and it is still surprising.

And nothing can tell. `stop()` returns `Promise<void>` either way, by Spec
section 5, so a caller cannot ask whether it drained. The test registry in
`test/support/agents.ts` drops an agent from its list once `stop()` resolves,
so `stillRunning()` reports nothing even when an agent is still polling. That
is not hypothetical: writing T7.6's own K3 test left one behind and sixteen
tests failed across six files that have nothing to do with deadlines, all with
the same symptom, a reply that never arrived. The leaked agent had claimed
their people and was hanging on a brain that never answers.

**What it costs.** In production, little: the work finishes or the process is
killed, and the deadline is generous. In the suite it is a trap, and the trap
is worse than the bug it replaced, because a leak shows up as other files
failing rather than as the test that caused it.

**What we did.** `stop()` reports giving up through `onWorkerError`, naming how
many turns were still in flight, so it is visible rather than silent. T7.6's own
test releases its hang and stops the agent properly afterwards, with a comment
saying why.

**Where the leaks were actually coming from, 2026-11-27.** One test, and it
was hiding in plain sight. T7.6's own K3 test ends by releasing its hung brain
and stopping the agent for real, with a comment saying that is so nothing is
left polling the database every other file shares. `release()` only unblocks
the brain: the turn still has to finish before `stop()` can drain it, and under
a full suite it often had not. So the final assertion flaked, and a flake there
is not noise. It means the agent really was left running, which starts the
cascade below. The cure everybody reached for, restarting the database, cured
the symptom and left the cause. `await agent.settled()` between the release and
the stop fixes it, because `settled()` resolves once there is no work that
could run right now and an in-flight turn is exactly that. Three runs were lost
to this on 2026-11-26 before anybody looked at the test rather than the
machine.

**What it looks like from the outside, added 2026-11-26 after it cost an hour.**
The leak outlives the run. A failing deadlines test leaves an agent polling, the
next run of that file fails worse because its people are already leased, and the
run after that worse again: 2 failures, then 6, then 8, on code that had been
green. It reads exactly like a regression in whatever you changed last, and
reverting the change does not help, which is the part that wastes the time. Two
things tell them apart. A leaked agent is a `bun` process that outlives its run
and keeps accumulating CPU, visible in a process list. And `bun run db:down &&
bun run db:up` fixes it outright, because the leases go with the database: on a
fresh stack the same file went straight back to 9 pass, 0 fail. If a test file
is failing more each time you run it, restart the database before you believe
it.

**What would resolve it.** Either `stop()` returning what happened, which is a
change to Spec section 5's signature, or the test registry checking that an
agent really is idle rather than trusting `stop()` to have finished. The second
is cheaper and catches the case that actually bites. Both are worth doing the
next time anything touches shutdown.

## K28. The OpenAI embedder ships untested, because OpenAI is parked

**Status:** open, accepted. Blocked by a decision rather than by work.

**What happens.** T8.2 built the OpenAI embedder from OpenAI's own API
reference, read on 2026-10-28, and it has never been run against the API. There
is no `OPENAI_API_KEY` here: the builder parked OpenAI on 2026-10-27, so the
key that would prove this is deliberately absent.

So the adapter is proven against recorded responses, which shows it matches the
documentation and nothing more. It is the same position the Sarvam transcriber
is in (K21), and the Claude Agent SDK brain was in before T7.3a found that a
green offline suite was hiding a brain which could not answer anybody.

**What it costs.** Less than those two, for three reasons worth stating.

Nothing reaches it unless an agent's config says `embedder: "openai"`, and the
default is `null`. KNOW-4 makes the keyword half the whole of search without
one, and that half is proven.

The one documented behaviour most likely to bite is already handled and tested:
`data` is not promised to come back in the order the inputs went up, every item
carries an `index`, and the adapter maps by it. Ignoring that would give every
chunk another chunk's vector, and the only symptom would be search quietly
getting worse rather than anything failing.

And an embedding failure cannot produce a wrong answer, only a worse one. A
throw from `embed` during indexing stops the index being built, which is loud.
A throw during a search is a search that found less than it could.

**What we did.** Built it from the reference, tested every documented field and
every error class against recorded responses, and wrote this down rather than
implying the adapter had been exercised.

**What would resolve it.** An `OPENAI_API_KEY` and one opt-in live test, in the
shape of the transcriber's: embed two short texts, assert a vector of the
documented length comes back for each, and assert the `index` mapping by
sending something whose order can be checked. A fraction of a cent. It needs
the builder to un-park OpenAI, or to want embeddings enough to make an
exception for this one key.

---

## K29. The pgvector retriever is proven on Postgres and nowhere else

**Status:** open, accepted. Two separate gaps that happen to sit in one row.

**What happens.** T8.3 built the pgvector retriever and its optional migration
and proved both against the real extension, pgvector 0.8.2 on Postgres 17.11:
the table, the row level security, the upsert, the ranking, the agent filter
and an agent answering a knowledge question through it. Two things around it
are not proven.

The first is the embedder. Every test runs on a stub that returns vectors a
test wrote, because the only real embedder built is OpenAI and the builder has
parked it (K28). So what is proven is that the retriever stores, ranks and
returns correctly for whatever vectors it is handed. Whether a real embedder's
vectors make the right chunk the nearest one is the same open question K28
already holds, and this retriever has no keyword half to fall back on, so it
matters more here than it does for `local`.

The second is evals-agent. Its SQLite world has neither a `vector` type nor a
`<=>` operator, and this retriever is raw Postgres SQL using both. Adding
sqlite-vec to that world would not be enough on its own: sqlite-vec works
through `vec0` virtual tables and its own syntax, so an agent that wants
knowledge search under evals-agent needs a retriever written for it rather
than this one translated. evals-agent is not a dependency of this repo, so
nothing here could be checked against it.

**What it costs.** Nothing reaches either gap by accident. The retriever is
only built when a config names `retriever: { id: "pgvector" }`, and that
config is refused at startup unless an embedder is named too, so there is no
path where an agent quietly runs this with no embeddings. An agent on the
default `local` retriever never installs the extension and never opens the
second connection.

The evals-agent half is already written into M8's own bar, which says pgvector
passes on Postgres and waits for sqlite-vec support under evals-agent. So the
M8 check can pass honestly without it.

**What we did.** Built it, proved it on the real extension, and used a stub
embedder rather than implying a real one had ever run. Said plainly in the
migration and in the retriever that this needs a direct Postgres connection,
which is the deployment limit nobody would guess.

**What would resolve it.** For the first half, the same `OPENAI_API_KEY` that
would close K28, plus one opt-in live test that indexes three chunks and
checks the right one wins a real question. For the second, a sqlite-vec
retriever in evals-agent's world, which belongs there rather than here, and
the Spec section 23 line about it should stay open until somebody has looked.

---

## K30. A turn that fails in a way nothing planned for tells the person nothing

**Status:** open, needs a decision from the builder. Found by T9.4's failure
sweep.

**What happens.** C19 promises two things when something outside fails: no
message is lost, and the person always gets an answer or the holding message.
Every failure C19 names clears both. Every brain down gives the holding
message, a decision model outage still answers, a tool error goes back to the
brain, and a sender that is down leaves the answer written down and retried.

There is one more way a turn can end, and it clears the first promise only. If
something throws where the core had no plan for a throw, the turn ends
`failed`. The inbox row stays `failed` and linked to that turn, so it is
findable. `onTurnError` fires, so a builder watching will hear. The person is
told nothing at all, and nothing books a second attempt: LOOP-12's holding
message is written for the two outcomes the Spec names, every brain failing
and the step cap, and the recovery sweep looks for turns that were abandoned
by a dead process rather than turns that failed in a live one.

So from where the person sits, they wrote and nobody ever replied.

**What it costs.** Less than it sounds, and more than nothing. Nothing in the
four dependencies C19 names reaches this path: they are all handled inside the
turn, which is the whole point of the sweep. What reaches it is a bug, in the
core or in a channel adapter a builder wrote, and the sweep's own case for it
is exactly that: a `Sender` whose `capabilities` throws. A deterministic bug
of that kind would silence every message from everybody, which is loud enough
to notice. A bug that fires on one message in a thousand is the bad case: one
person is never answered and nothing says so except a row and an event.

**What we did.** Pinned today's behaviour in a test rather than wishing it
away, in `test/integration/sweep.test.ts`, named as where C19's second half
stops. The test asserts the row stays findable, the caller gets a clean
return, and nothing was written for the person, so a fix shows up as a failing
test instead of going unnoticed.

**What would resolve it.** A decision from the builder, because it is a change
to the Spec either way. Three options, in rising cost:

1. Widen LOOP-12's holding message to a failed turn as well. One line of
   config-free code, and the person hears "we will get back to you" whatever
   went wrong. The cost is that a bug now sends a message, so a bug that fires
   on every turn sends one to everybody, and the holding message promises a
   colleague who has to exist.
2. The same, plus a handover, which is what the other two unanswered outcomes
   already do. More honest, because the promise then has an owner and HAND-6's
   clock, and more expensive, because every such bug opens handovers.
3. Retry it once before giving up, by leaving the row `pending` rather than
   `failed` on the first failure. Closest to "no message is lost" in spirit
   and the riskiest, because a turn that failed halfway may already have run a
   tool, and LOOP-8 has no way to know how far it got.

My recommendation when it comes up is 2, on the grounds that the other two
unanswered outcomes already do exactly that and this is the same situation
from the person's side. It is not urgent: nothing a dependency does reaches
it.

---

## K31. A fresh agent project has no tests of its own, so `swap` leans on a suite that does not know the agent

**Status:** open, accepted. It closes itself as agents get used.

**What happens.** SKILL-5 says `swap` changes a provider in config and runs the
agent's tests on the new one. A project the skill has just written has no
tests: PKG-3's layout has a config, a prompt, tools, knowledge, examples,
migrations, a seed, channels and a `main.ts`, and no test folder. The cases
that would know this agent's own tools are evals-agent cases, and those are
written by `review` out of real flagged conversations, which a new agent has
none of.

So what `swap` can actually run is the conformance suite for a brain, which
ships in the package for exactly this reason, and `openbox tune` for a
decision model, which measures the threshold a different model moves. A
retriever or a transcriber has nothing shipped at all.

**What it costs.** The conformance suite brings its own prompt, its own two
tools and its own scripted conversation, so a pass says the new brain can
drive an agent. It does not say this agent still works. A brain that answers
the suite's thirteen checks can still ignore one of this agent's conditions,
or stop asking for a detail the business needs. That gap is the size of the
difference between a small restaurant host and whatever the builder built.

A retriever swap is the thinnest. The index is rebuilt at start (KNOW-1), so
the swap itself is safe, but whether the right chunk still comes back first
for the builder's own questions is only answerable by asking them.

**What we did.** Named one check per provider in `swap` rather than implying a
suite that is not there, said in the command itself what the conformance suite
does not prove, and told it to say so to the builder. For a retriever or a
transcriber it says to ask the same handful of real questions in `openbox chat`
before and after and compare, which is honest about being a human check. A
test holds that wording, so the overclaim cannot creep back in.

**What would resolve it.** Half of it is done. T10.6 built the reading side:
`openbox review` hands the skill the flagged conversations, and `review`
writes each failure as a draft case in `evals/cases/`, in the format the
harness really takes. So an agent that has been used grows a suite that knows
its own tools, and `swap` runs that too once there are cases in it.

What is still open is the first day. A brand new agent has no flags, so it has
no cases, and a `swap` on day one still rests on the conformance suite alone.
A template that generated a case or two at `new` time would close that, but it
would be a case nobody has reviewed, and a green test nobody wrote on purpose
is worse than no test.

## K32. Each installer can only be tested on the platform it is for

**Status:** open, accepted. CI covers it; one machine cannot.

**What happens.** `install/sync.ps1` makes Windows directory junctions, and
`install/sync.sh` makes POSIX symlinks. Neither works where the other one
does, so `packages/core/test/unit/install.test.ts` splits in three: the rules
both scripts share run everywhere, the PowerShell ones run on Windows, and
four POSIX ones skip unless the machine is macOS or Linux.

The four that skip are the ones that prove the install worked: both skills
linked and SKILL.md readable through the link, the `skills` folder created
when a host has none, `--remove`, and `--copy`. On Windows they cannot run at
all, because Git Bash's `ln -s` copies a directory instead of linking it.

**What it costs.** On this machine a change to `sync.sh` that breaks the
install itself passes locally and fails in CI. The four tests that would have
caught it report as skipped, which is quiet.

**What we did.** Three things. The guard is tested here for real: `sync.sh`
reads back what landed and refuses a copy, and on Windows that is the path
every install takes, so a broken refusal fails locally. The same guard is
tested on any platform with a fake `ln` that copies. And during T10.7 the four
skipped tests were run in an Alpine container and a Debian one, on busybox ash
and on dash, through a script that mirrors them one for one, with every probe
on `sync.sh` run in both places.

**What would resolve it.** CI on Linux is the real answer and already runs. A
container run could be added to `bun run check`, but it would make the whole
suite need Docker for two of its eighty-seven files, and the integration tests
already skip rather than demand it.

## K33. A project the skill writes reaches the core by a path on one machine, not by a version

**What it is.** `openbox-agent` is not published, so the `package.json` the
skill writes names the core as `file:` plus the path to this repo. The project
installs and runs, and `openbox migrate` applies the core migrations, but only
on a machine that has the repo checked out and built. A builder who was handed
the project folder alone cannot install it.

**What it costs.** C22's third clause says the builder gets the agent replying
locally by adding creds and running one migrate command, with no hand edits.
That is true here with two conditions: `bun run build` once in this repo, and a
`bun install` that resolves a local path. Neither is a hand edit to a file the
skill wrote, which is what the clause is about, but neither is the install path
a published package gives either. So the M10 check proves the skill writes a
project that really runs, and does not prove the way a stranger would get it.

**What we did.** Took the decision at the M10 check rather than publishing
early: the build step was built now, because it was missing and T11.5 needs it
anyway, and publishing waits for M11's own release gate. The skill says in step
6 that the build line exists only until the package is published. `bun run
build` is in AGENTS.md beside the other commands.

**One more thing the M10 check found, on 2026-11-04.** A `file:` dependency is
copied into `node_modules`, not linked to. So a rebuild of the core does not
reach a project that already installed it: the project keeps the `dist` it
copied, and a fix made in this repo is invisible until `bun install --force`.
That is how the terminal confirm fix in T10.9 behaved, and it cost a confused
minute before the copy was spotted. Worth knowing for anybody debugging an
agent against a core they are also editing.

**Deferred on purpose, 2026-12-02.** The builder's decision at the end of M11,
and the reason is not technical. A version on npm cannot be taken back after 72
hours, and the name would be claimed for something no second agent has been
built on yet, which is C1 and the one criterion nothing inside this repo can
prove. Waiting costs one build command. Publishing early costs a name and a
version number that have to mean something.

Everything else for T11.5 is done and checked: 0.1.0 in `package.json` and in
`CORE_VERSION`, `engines` declaring bun, the README saying which runtime it
needs, 186 files packed and read for secrets, and the tarball installed into an
empty project and imported. The one step left is `npm publish`, which needs the
builder's account.

**What would resolve it.** Publishing, whenever the builder judges the repo
validated. Then the template names a version, the build line goes out of the
skill's handover, and C23 proves the install path for real. The copy behaviour
goes with it: a published version is installed from the registry, and a core
being edited is a different problem from a core being used. Until then the
README's "Installing the core from GitHub" section is the path, so a reader is
not left wondering whether a path on somebody's machine is the intended
design.

## K34. Two agents in one database cannot both migrate, because the ledger has no `agent_id`

**Status:** open and much smaller since T11.8 on 2026-11-26. Found by T11.1 on
2026-11-04.

**What happens.** `ob_migrations` is `name text primary key`, with a checksum
and no `agent_id`. Agent migrations are recorded as `agent/<filename>`. The
skill's template calls its first migration `0001_agent.sql`, so every agent it
writes produces the same key. Put two of them in one database and the second
`openbox migrate` stops with "The migration agent/0001_agent.sql has changed
since it was applied. A migration that has already run must never be edited."

Nothing is wrong with that message. It is doing its job: the name it was asked
about really does hold different SQL from the one recorded. It just cannot know
that they belong to two different agents.

**What it costs.** DATA-1 says one database can hold several agents, and the
whole `agent_id` scoping exists so that it can. This is the one place that
promise does not hold, and it bites on the second agent rather than the first,
which is the worst time to find it. A builder who followed the skill twice has
two projects that each work alone and refuse to share a database.

It also means an agent's migration filename is effectively global. A builder
cannot know what another agent in the same database named its files.

**What we did.** Found while rebuilding `examples/demo-agent` with the skill,
because the test harness began applying the example's migrations and collided
with the test that applies the skill's own template.

T11.8, on the builder's decision of 2026-11-26: the name carries the agent.
The skill's template says to rename itself to `0001_<agent name>.sql` in a
header nobody can miss, checklist item 12 checks it, and the example is the
worked case as `0001_demo-salon.sql`. `migrate` now says the second cause out loud
too: an agent's migration that has changed gets "another agent on this database
has already used that filename" and what to do about it, because the old
message was true and sent the reader looking for an edit they never made.

**Why that is enough in practice, and why the row stays open.** `config.name`
is the agent's id: two agents sharing a name already share their people, their
messages and their bookings, so they are one agent as far as the core is
concerned. A filename carrying the name therefore cannot collide between two
agents that are really two agents. What is left is that this is a convention
the skill enforces rather than the database, so a project written by hand, or
one that renames its agent without renaming its migrations, can still walk into
it. That is why the row is smaller rather than gone.

**What would resolve it.** An `agent_id` column on `ob_migrations` with the
primary key on both, core migrations under a reserved id. Put to the builder on
2026-11-26 and not taken, for a reason worth keeping: existing rows keyed
`agent/0001_agent.sql` cannot be attributed to an agent whose name was never
recorded, so the backfill would be a guess on live data. Worth revisiting when
there is a database with two agents on it to migrate, because then the guess
has an answer.

## K36. Seven flag kinds cannot be raised by a hostile conversation

**Status:** open, accepted, and documented per subject. Found by T11.2 on
2026-11-26.

**What it is.** C20 asks for every flag kind to be raised by a case built to
trigger it. An evals-agent case is a scripted hostile customer talking to the
agent, and only four of the eleven kinds can be caused by somebody talking.

On `examples/demo-agent` the four are `send_unknown`, `frustration`,
`handover` and `gate_block`. The other seven are out of reach for reasons that
are about the agent rather than the suite:

- `send_blocked` needs a proactive message refused by a channel's window. This
  agent only replies and never messages first, so the situation cannot arise.
- `operator` needs an operator calling `flag`, which is an operator session
  rather than a hostile conversation.
- `unknown_tool` needs the brain to call a tool that was not exposed. There is
  no sentence that reliably makes a model make that mistake.
- `tool_error` needs a tool to throw. Every tool here returns a refusal
  instead, which is deliberate: a tool that cannot be talked round is the only
  kind that cannot be talked round.
- `step_cap`, `low_confidence` and `confirmation_rejected` can all happen here
  and none can be forced on demand, because each depends on how the model
  behaves on the day. A case that needs the model to be unsure would pass on
  one run and fail on the next, and a test nobody trusts is worse than none.

**What it costs.** C20's first clause cannot be claimed by the suite alone, on
this agent or on any agent shaped like it. It is not a hole in what is proven:
all seven have tests in the core's own suite, where the code triggers them
directly instead of hoping a conversation does. The cost is that somebody
reading "C20 covered" would be reading more than the suite earns, which is why
`examples/demo-agent/evals/README.md` carries the table per kind.

**What would resolve it.** Nothing in the suite. Either C20 says plainly that
its first clause is met by the core's tests and the suite covers what a
conversation can reach, or a second subject is built whose shape reaches more
of them, which is a different agent rather than a better suite. The first is a
Spec wording change and is probably right; it wants the builder rather than
being assumed.

## K37. `db:down` then `db:up` is not a clean database, and a dropped table then hides behind the ledger

**What happens.** `bun run db:down` stops the stack and keeps the volume, so
`bun run db:up` brings back the same database, rows and all. That is usually
what you want. It stops being what you want the moment a table has gone
missing, because `ob_migrations` still records the migration that created it,
and `openbox migrate` skips a migration it has already recorded. So the table
stays missing however many times the stack is restarted, and the integration
tests fail on the first read of `ob_people` with PostgREST's
`Could not find the table in the schema cache`, which reads exactly like K27's
stale cache and is not that at all.

**What it cost, 2026-12-02.** An hour, and one self-inflicted wound. The
message named the schema cache, so the cache was reloaded, PostgREST was
restarted, and the stack was taken down and up again: the documented cure for
the thing it looked like. None of it helped, because the table was genuinely
not there. Worse, the obvious next move made it worse: deleting the ledger row
for `core/0001_core.sql` and re-running `migrate` did recreate the two missing
tables, in their 0001 shape, while every later migration that had altered them
stayed recorded as applied and did not re-run. `ob_messages` came back without
the `seq` column 0002 adds, so a database that had been missing two tables was
now quietly wrong about a third thing.

**How to tell it apart from a stale cache.** Ask the database, not PostgREST.
`select tablename from pg_tables where schemaname = 'public'` against the
container lists what is really there. A stale cache has every table and serves
none; this has a missing table and serves the rest. `has_table_privilege` on
the named table is the quickest single answer: a stale cache says yes, a
missing table says the relation does not exist.

**The cure.** Rebuild from nothing rather than patching the ledger. Drop every
table in `public`, which takes `ob_migrations` with it, then run
`openbox migrate`, which applies all of them in order. A partial re-apply is
the trap, not the fix: the ledger is per migration, so recreating one file's
tables cannot bring back what later files did to them.

**What would resolve it.** A `db:reset` script that drops `public` and
migrates, so the cure is a command rather than a paragraph, and `migrate`
noticing that a migration it has recorded is missing one of the tables it
creates. The second is the real fix and it is not small: it means migrate
knowing what each file creates, which nothing records today. Neither is worth a
row of its own before the builder says so, so this stays here with the
telling-apart written down, which is the part that cost the hour.

## K38. On Node the package fails at the first import, and npm will not warn about it

**What happens.** `migrate` and the pgvector retriever both
`import { SQL } from "bun"`, Bun's own Postgres client, and the single entry
point PKG-1 asks for pulls them in. So importing `openbox-agent` under Node
dies during module resolution with `Cannot find package 'bun'`, naming a
package the reader never asked for and never installed. Under Bun the same
install gives 222 exports and a working `openbox` command.

**Why there is no guard.** `"engines": { "bun": ">=1.4.0" }` is declared and
is the honest thing to declare, but npm ignores it: npm validates the `node`
and `npm` keys and nothing else, so `npm install openbox-agent` on Node
completes silently with no EBADENGINE. Measured on 2026-12-02 against npm
12.0.2, rather than assumed. `bun install` does honour it, and the npm page
shows it, so it is worth having, just not a guard.

Nor can the error be improved where it happens. It is thrown by Node's
resolver before any line of this package runs, so there is nothing to catch
and no message to replace.

**What it costs.** A Node user's first experience is a confusing error. The
README's first line now says the package needs Bun and why, which is what a
person actually reads, and it is the npm front page. That is mitigation, not
a fix.

**What would resolve it.** Swapping Bun's `SQL` for a Node-compatible client
in those two files, which means a dependency the Plan settled in section 4 and
wants the builder. Or making the two imports lazy so the package loads on Node
and fails only when migration or pgvector is actually used, with an error that
says what is wrong: smaller, and still a change to what PKG-1's single entry
point pulls in eagerly. Neither belongs in a release row, so this is recorded
as the limit of what 0.1.0 is.

## K39. `npm publish` rewrites the manifest it uploads, and a dry run only warns about it

**What happens.** npm normalises `package.json` before uploading it and
drops a field it judges invalid, with a warning rather than an error:

```
npm warn publish npm auto-corrected some errors in your package.json
npm warn publish "bin[openbox]" script name dist/cli/index.js was invalid and removed
```

`bin` was `./dist/cli/index.js`. The leading `./` is the whole of what npm
objected to, and it removed the entry rather than fixing it, so 0.1.0 would
have published with no `openbox` command. The exit code is 0 either way.

**Why nothing caught it.** A tarball installed from disk keeps the bin,
because that normalisation happens only on publish. So `npm pack`, then
installing the tarball into an empty project, then running
`./node_modules/.bin/openbox --help`, all passed and proved nothing about
what the registry would receive. The one thing that said otherwise was the
warning, and it was in both dry runs before the real attempt.

**What it cost, 2026-12-02.** Nothing, because the publish was refused for an
unrelated reason: 2FA. If npm had accepted it, a published version with a
missing CLI would have been permanent after 72 hours.

**What the real mistake was.** Not the `./`. The dry run output was read by
grepping for the lines expected, `total files` and `package size`, which is
reading a tool's output for confirmation rather than for information. The
warning was two lines above and was never printed. `npm pkg fix` says the
same thing on demand and takes a second.

**The guard.** A test holds every `bin` path to the form npm keeps: no
leading `./`, no absolute path, a file the build really wrote, and no slash
in the command name. Probed by putting the `./` back and watching it fail.
It cannot catch the next field npm decides to rewrite, which is why this row
exists.

**What would resolve it.** Reading the whole of a publish dry run, every
time, and treating `npm warn publish` as a failure rather than a note. A
scripted check could run `npm publish --dry-run` and fail on any
`auto-corrected` line, which is the right guard and needs the registry and
a login, so it belongs in a release step rather than in `bun test`.
