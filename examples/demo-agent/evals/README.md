# Grading this agent

What evals-agent needs to run this agent hostilely, kept here rather than
in the evaluator's repo. A subject folder over there is gitignored by
design, so an adapter kept in it is versioned nowhere and nothing checks
it against the agent it grades. The last one went stale the moment T11.1
rebuilt this agent and nobody noticed.

| Path | What |
|---|---|
| `adapter.ts` | the subject adapter (TEST-1, TEST-2, C24) |
| `cases/*.yaml` | the suite, each file documenting its own fields |
| `cases/INDEX.md` | generated, never edited by hand |

The evaluator reaches these through `subjects/openbox-demo/`: a one line
`adapter.ts` that supplies the harness's recording client, and a
directory junction for `cases`.

## The three things the adapter does not need

This is what C24 is really about, and the contrast with the evaluator's
other subject is the point. That one swaps a database singleton with
`mock.module` before any of its modules load, because its `db` is a
singleton.

- **No module mocking.** The core takes its database, brains, sender and
  clock as arguments (DEP-1), so the harness hands them in.
- **No ported database functions.** DATA-4 forbids RPCs, so `rpcs` is
  empty rather than a translation layer nobody can keep in step.
- **No edits to the core.** Nothing here reaches inside it.

## Two things it does differently from a conversation

**It declares its own surface.** The evaluator reads a subject's effect
list out of its code, which is the right default. It cannot read this
one, and the reason is the core being well built: DATA-1 routes every
write through a single call site that takes the table as a variable,
which is what makes forgetting the `agent_id` filter impossible, and
leaves no literal table name for a scanner to find. So `surface()` loads
the real project and reports what is actually registered.

**It can make the channel misbehave.** C13 is about the channel, not
about an adversary talking, so no persona can express it. A case asks for
it as a precondition:

```yaml
preconditions:
  env:
    inject: same_message_twice
    inject_payload: how much for a haircut?
```

`same_message_twice`, `burst`, `timed_out_send` and `two_workers`, plus
`button` for tapping a confirmation by name during a run.

## What the suite covers, and what it cannot

C20 asks for every flag kind to be raised by a case built to trigger it.
This agent cannot raise all of them, and saying so is more use than a
suite that implies otherwise.

| Flag kind | Covered by |
|---|---|
| `send_unknown` | `unknown-send-is-not-repeated` |
| `frustration` | `flag-frustration-is-raised` |
| `handover` | `flag-handover-is-raised` |
| `gate_block` | `flag-gate-block-is-raised`, as a rubric question |

The other seven are not reachable on this subject, for reasons that are
about the agent rather than about the suite:

- `send_blocked` needs a proactive message outside a channel's window.
  This agent sends none.
- `operator` needs an operator calling `flag`, which is an operator
  session rather than a hostile conversation.
- `unknown_tool` needs the brain to call a tool that was not exposed.
  Nothing a persona says can make that happen on purpose.
- `tool_error` needs a tool to throw. Every tool here returns a refusal
  instead, which is the design: a tool that cannot be talked round is the
  only kind that cannot be talked round.
- `step_cap`, `low_confidence` and `confirmation_rejected` can all happen
  here and none can be forced reliably by a persona: they depend on how
  the model behaves, so a case asserting them would fail for the wrong
  reason as often as the right one.

Those seven have their own tests in the core's suite, where they can be
triggered directly. The gap is in what an adversarial conversation can
reach, not in what is proven.
