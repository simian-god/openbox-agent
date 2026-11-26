-- LEARN-1 and C13: one more flag kind, for a send nobody can account for.
--
-- C13's last clause says a send whose outcome is unknown is flagged. The
-- behaviour was right from T2.5: the outbox leaves such a row alone
-- rather than repeating it, and records a `send_unknown` event. What was
-- missing is the flag, because LEARN-1's list had no kind for it, so
-- nothing reached the weekly digest or `review`, which are what read
-- flags. That gap was Known K7, open since T2.5, due to close at M9, and
-- still open after it: nothing noticed until T11.2 drove the case through
-- evals-agent and found an empty `ob_flags` beside a `send_unknown`
-- event.
--
-- This is the kind of thing a flag is for. Nobody is waiting on a message
-- that may or may not have arrived, and nothing else would ever mention
-- it.
--
-- The constraint is replaced rather than added to, because a check
-- constraint is one expression. Dropping it by name first keeps this
-- repeatable: every migration here can be run twice.
alter table ob_flags drop constraint if exists ob_flags_kind_check;

alter table ob_flags add constraint ob_flags_kind_check
  check (kind in (
    'handover',
    'gate_block',
    'low_confidence',
    'tool_error',
    'unknown_tool',
    'frustration',
    'step_cap',
    'confirmation_rejected',
    'send_blocked',
    'send_unknown',
    'operator'
  ));
