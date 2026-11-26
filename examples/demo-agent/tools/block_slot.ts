// Takes a stretch of the day out of the free list: a break, a holiday, a
// walk in the owner took on the phone.
//
// The owner's tool, and nobody else's. ROLE-3 is what enforces that: an
// end user is never shown it, whatever they type about who they are. The
// handler does not re-check the role, because the core decides roles and
// a second opinion here would be a second place to get it wrong.
//
// By default it refuses to cover a customer booking. One chair means a
// block over a booking is a calendar that disagrees with itself, and the
// owner should know before it happens. `even_if_booked` is the explicit
// way through, and it reports what it covered.
import { defineTool } from "openbox-agent"
import type { TableStore } from "openbox-agent"
import { z } from "zod"
import {
  type AppointmentRow,
  DAYS,
  labelFor,
  overlaps,
  spanFor,
  spanOf,
  windowOn,
} from "../lib/schedule.ts"

export default defineTool({
  name: "block_slot",
  description: "Keeps part of a day free of bookings, for a break, a holiday or a phone booking.",

  input: z.object({
    day: z.enum(DAYS).describe("the day as the owner said it. Never work out a date yourself"),
    time: z.string().min(1).describe("when it starts, in the owner's words, like 2pm or 14:30"),
    minutes: z.number().int().positive().max(600).describe("how long to keep free, in minutes"),
    reason: z.string().min(1).describe("why, in a few words, so the owner recognises it later"),
    even_if_booked: z
      .boolean()
      .default(false)
      .describe("true only when the owner has been told it covers a booking and said go ahead"),
  }),

  risk: "write",
  roles: ["operator"],

  conditions: {
    callWhen: [
      "The owner wants part of a day kept free, for a break, a holiday, or a booking taken on the phone",
    ],
    dontCallWhen: [
      "The owner wants an existing customer booking cancelled, which is cancel_appointment",
      "The owner is booking a named customer in, which is book_appointment",
      "How long to keep free has not been said, so ask for it rather than assuming",
      "The owner wants a block taken off so the time is bookable again, which is unblock_slot",
    ],
  },

  examples: {
    should: [
      "block 2pm to 3pm tomorrow, lunch",
      "keep saturday 5pm free for 45 mins, phone booking",
      "mark friday 11am busy for an hour, supplier visit",
      "hold sunday 10am for 30 minutes, staff meeting",
      "block today 7pm for 60 mins, walk in",
    ],
    shouldNot: [
      "cancel the saturday haircut",
      "what is free tomorrow",
      "how much is a facial",
      "book priya for a haircut at 4",
      "who is coming in today",
    ],
  },

  handler: async (args, ctx) => {
    const when = ctx.time.resolve(`${args.day} ${args.time}`)
    if (when.kind === "ambiguous") {
      return { ok: false, why: when.why, candidates: when.candidates.map((one) => one.text) }
    }

    const span = spanFor(when.at, args.minutes)

    const window = windowOn(ctx.time, ctx.clock.now(), args.day)
    const range =
      window === null
        ? undefined
        : {
            lt: { starts_at: window.lt.toISOString() },
            gt: { ends_at: window.gte.toISOString() },
          }

    const appointments = await (ctx.db.table("appointments") as TableStore<AppointmentRow>).list(
      { status: "booked" },
      { range },
    )

    const covered = appointments.filter((row) => overlaps(span, spanOf(row)))

    if (covered.length > 0 && !args.even_if_booked) {
      return {
        ok: false,
        why: "that stretch covers bookings already made. Tell the owner which, and ask whether to block it anyway.",
        covers: covered.map((row) => labelFor(ctx.time, row)),
      }
    }

    await (ctx.db.table("slot_blocks") as TableStore<{ id: string }>).insert({
      starts_at: span.start.toISOString(),
      ends_at: span.end.toISOString(),
      reason: args.reason,
      created_by: ctx.person.id,
    })

    return {
      ok: true,
      blocked: true,
      from: ctx.time.format(span.start),
      minutes: args.minutes,
      reason: args.reason,
      ...(covered.length > 0 ? { stillBooked: covered.map((row) => labelFor(ctx.time, row)) } : {}),
    }
  },
})
