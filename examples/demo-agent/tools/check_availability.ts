// Which slots are free for a service on a day.
//
// The day arrives as a word and is resolved here, in the salon's own
// timezone (TIME-3). A closed day is an answer rather than an error: it
// comes back with the next day the salon opens.
import { defineTool } from "openbox-agent"
import type { TableStore } from "openbox-agent"
import { z } from "zod"
import {
  type AppointmentRow,
  type BlockRow,
  DAYS,
  SERVICE_SLUGS,
  type ServiceRow,
  anchorOf,
  freeSlots,
  spanOf,
  windowOn,
} from "../lib/schedule.ts"

/**
 * The most slots to return.
 *
 * High enough to hold a whole day at this step, because a short list
 * is read as the whole day. The first version of this tool returned
 * six with a `moreThanShown` flag, and a real conversation went wrong
 * at once: asked for 16:00 after seeing six slots ending at 12:30, the
 * brain answered that the salon was closed at 16:00. The flag was
 * true and it did not help. Choosing which six to show is the reply's
 * job, not this tool's.
 */
const MOST = 24

export default defineTool({
  name: "check_availability",
  description: "The free slots for one service on one day, in the salon's own time.",

  input: z.object({
    service: z.enum(SERVICE_SLUGS).describe("which service the slots are for"),
    day: z.enum(DAYS).describe("the day as the person said it. Never work out a date yourself"),
  }),

  risk: "read",
  roles: ["end_user", "operator"],

  conditions: {
    callWhen: [
      "The person asks which times or slots are free, and has named a service and a day",
      "The person asked to book but has not given a time, so the open slots have to be offered",
    ],
    dontCallWhen: [
      "The person has given the service, the day and the time and wants it booked, which is book_appointment",
      "The person only wants a price or a length, which is list_services",
      "No day has been named yet, so ask which day instead of guessing one",
      "The person is asking about a booking they already have, which is get_my_appointments",
    ],
  },

  examples: {
    should: [
      "any slot for haircut tomorrow?",
      "kal facial ke liye time hai kya",
      "what times are free saturday for colour",
      "i want a manicure on friday, whats open",
      "beard trim today possible?",
    ],
    shouldNot: [
      "how much is a haircut",
      "book me saturday at 5pm for a haircut",
      "when is my appointment",
      "cancel the saturday one",
      "do you have parking",
    ],
  },

  handler: async (args, ctx) => {
    const service = await (ctx.db.table("services") as TableStore<ServiceRow>).find({
      slug: args.service,
    })
    if (service === null) {
      return {
        ok: false,
        why: `${args.service} is not in the salon's service list. Tell the person and offer what is.`,
      }
    }

    const anchor = anchorOf(ctx.time, ctx.clock.now(), args.day)
    if (anchor === null) {
      return { ok: false, why: `I could not read "${args.day}" as a day. Ask for a day plainly.` }
    }

    // A closed day. Not a failure: the person asked a fair question and
    // the answer is the next day the salon is open.
    if (ctx.time.rangesOn(anchor).length === 0) {
      const next = ctx.time.nextOpen(anchor)
      return {
        ok: true,
        open: false,
        why: "the salon is closed that day",
        nextOpen: next === null ? null : ctx.time.format(next),
      }
    }

    const window = windowOn(ctx.time, ctx.clock.now(), args.day)
    if (window === null) {
      return { ok: false, why: "I could not read that day's opening hours. Fetch the owner." }
    }

    // Overlap, not "starts inside the day": a block written from midnight
    // starts before the salon opens, and a filter on starts_at alone
    // would miss it and report a blocked day as free.
    const range = {
      lt: { starts_at: window.lt.toISOString() },
      gt: { ends_at: window.gte.toISOString() },
    }

    const appointments = await (ctx.db.table("appointments") as TableStore<AppointmentRow>).list(
      { status: "booked" },
      { range },
    )
    const blocks = await (ctx.db.table("slot_blocks") as TableStore<BlockRow>).list({}, { range })

    const free = freeSlots({
      time: ctx.time,
      now: ctx.clock.now(),
      day: args.day,
      durationMin: service.duration_min,
      busy: [...appointments.map(spanOf), ...blocks.map(spanOf)],
    })

    // The day's own opening hours go back with every answer, so a
    // question about a time that is not in the list can be answered
    // without inferring the hours from the list.
    const openingHours = ctx.time.rangesOn(anchor).map(([open, close]) => `${open} to ${close}`)

    if (free.length === 0) {
      const next = ctx.time.nextOpen(window.lt)
      return {
        ok: true,
        open: true,
        service: service.name,
        openingHours,
        free: [],
        why: "nothing is free on that day for a service that long",
        nextOpenDay: next === null ? null : ctx.time.format(next),
      }
    }

    return {
      ok: true,
      open: true,
      service: service.name,
      minutes: service.duration_min,
      priceInr: service.price_inr,
      openingHours,
      freeCount: free.length,
      free: free.slice(0, MOST).map((at) => ctx.time.format(at)),
    }
  },
})
