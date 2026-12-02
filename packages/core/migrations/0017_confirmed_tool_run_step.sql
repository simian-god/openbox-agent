-- DATA-2: a confirmed action's tool run has no step, and 0 says so.
--
-- `ob_tool_runs.step` has demanded `step >= 1` since 0007, where step
-- meant which step of the turn asked for the call (LOOP-8). A tool that
-- runs from a confirmation did not come from a step at all: the person
-- tapped a button minutes later, and `confirm.ts` records it as step 0,
-- which is the honest value.
--
-- So the two disagreed, and the check won. Every confirmed irreversible
-- action failed to record its tool run, since the gate landed. Nothing
-- said so, because `events.toolRun` catches a failed write on purpose: a
-- turn must never die for the sake of a record. The result was that the
-- one kind of action a person had explicitly authorised was the one kind
-- missing from the ledger that LEARN-3's digest and the skill's `review`
-- read.
--
-- Found on 2026-11-28 by driving the demo agent's
-- confirm-after-details-changed case through evals-agent, which asserted
-- that nothing errored and caught the rejected insert. The core's own
-- tests could not: they write to a store with no constraints.
--
-- The builder chose relaxing the bound over recording step 1. Step 1
-- would have fitted the old constraint and claimed the call came from the
-- first step of a turn, which is not where it came from. A record that
-- lies to satisfy its own check is worse than no record.
--
-- 0 is reserved for exactly this. Nothing else writes it: every stepped
-- call is still 1 or more, so "step = 0" reads as "ran from a
-- confirmation" wherever it appears.
alter table ob_tool_runs drop constraint if exists ob_tool_runs_step_check;

alter table ob_tool_runs add constraint ob_tool_runs_step_check
  check (step >= 0);
