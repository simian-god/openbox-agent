// Puts blocked time back into the free list. The owner's tool.
//
// Added by `add-tool` on 2026-11-04, and it exists because of a finding
// about block_slot rather than because anybody asked for it. A block was
// `write`, meaning something that can be put back, and nothing in the
// conversation could put it back: the row had to be deleted by hand in
// the database. One of those two things had to change, and adding the
// tool is the one that leaves the owner better off.
//
// `write` and not `irreversible`: removing a block gives nothing away
// that somebody else can take, and the owner can block the time again.
// So no confirm summary and no buttons.
//
// Named by the day and the start time rather than by an id, which is the
// pattern cancel_appointment and reschedule_appointment were rewritten
// into: words the owner can say, re-resolved here, and a mismatch that
// refuses rather than guessing. The refusal lists the day's blocks, so
// getting it wrong is also how the owner finds out what is there.
import { defineTool } from "openbox-agent"
import type { TableStore } from "openbox-agent"
import { z } from "zod"
import {
  type AppointmentRow,
  type BlockRow,
  DAYS,
  clockPart,
  labelFor,
  overlaps,
  spanOf,
  windowOn,
} from "../lib/schedule.ts"

export default defineTool({
  name: "unblock_slot",
  description: "Removes time the owner blocked, putting it back into the free list.",

  input: z.object({
    day: z
      .enum(DAYS)
      .describe("the day the block is on, as a word. Never work out a date yourself"),
    time: z.string().min(1).describe("the time the block starts, in the owner's words, like 2pm"),
  }),

  risk: "write",
  roles: ["operator"],

  // Checkable from the conversation alone, which is what the gate is
  // given. See cancel_appointment for the finding behind that rule.
  conditions: {
    callWhen: [
      "The owner wants time they blocked earlier to be bookable again",
      "The conversation gives the day and the time the block starts",
    ],
    dontCallWhen: [
      "The owner wants time kept free rather than freed up, which is block_slot",
      "The owner wants a customer booking cancelled, which is cancel_appointment",
      "The time the block starts has not been said, so ask for it rather than guessing",
      "The owner is asking what is blocked rather than asking to remove one",
    ],
  },

  examples: {
    should: [
      "unblock tomorrow 2pm",
      "the supplier cancelled, free up friday 11am",
      "remove the block on saturday 5pm",
      "lunch is off tomorrow, open up 2pm again",
      "kal ka 2 baje ka block hata do",
    ],
    shouldNot: [
      "block tomorrow 2pm for an hour",
      "cancel the saturday haircut",
      "what is blocked this week",
      "what is free on friday",
      "how much is a facial",
    ],
  },

  handler: async (args, ctx) => {
    const when = ctx.time.resolve(`${args.day} ${args.time}`)
    if (when.kind === "ambiguous") {
      return { ok: false, why: when.why, candidates: when.candidates.map((one) => one.text) }
    }

    const blocks = ctx.db.table("slot_blocks") as TableStore<BlockRow>
    const block = await blocks.find({ starts_at: when.at.toISOString() })

    if (block === null) {
      // The refusal is also the listing, so a wrong guess tells the owner
      // what the day actually holds instead of just saying no.
      const window = windowOn(ctx.time, ctx.clock.now(), args.day)
      const onThatDay =
        window === null
          ? []
          : await blocks.list(
              {},
              {
                range: {
                  lt: { starts_at: window.lt.toISOString() },
                  gt: { ends_at: window.gte.toISOString() },
                },
                orderBy: "starts_at",
              },
            )

      return {
        ok: false,
        why: `nothing is blocked from ${ctx.time.format(when.at)}. Nothing has been changed.`,
        blockedThatDay: onThatDay.map(
          (one) =>
            `${clockPart(ctx.time, new Date(one.starts_at))} to ${clockPart(ctx.time, new Date(one.ends_at))}: ${one.reason}`,
        ),
      }
    }

    const span = spanOf(block)

    // Who is in the stretch being freed. A block can be laid over
    // bookings when the owner insists, so removing it is the moment to
    // say who is expected again.
    const booked = await (ctx.db.table("appointments") as TableStore<AppointmentRow>).list(
      { status: "booked" },
      {
        range: {
          lt: { starts_at: span.end.toISOString() },
          gt: { ends_at: span.start.toISOString() },
        },
      },
    )
    const inside = booked.filter((row) => overlaps(span, spanOf(row)))

    await blocks.remove({ id: block.id })

    return {
      ok: true,
      unblocked: true,
      from: ctx.time.format(span.start),
      until: clockPart(ctx.time, span.end),
      reason: block.reason,
      ...(inside.length > 0 ? { stillBooked: inside.map((row) => labelFor(ctx.time, row)) } : {}),
    }
  },
})
