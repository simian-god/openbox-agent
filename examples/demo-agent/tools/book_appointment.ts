// Books one appointment.
//
// `write` and not `irreversible`: a booking can be cancelled, so it goes
// back. That is also why it has no `confirmSummary` and no button. CFG-1
// refuses a summary on anything but an irreversible tool, and calling
// this irreversible to get a button would be a lie about what it does.
// The prompt handles the spoken confirmation instead.
//
// The day and the time arrive as the person's own words and are resolved
// here (TIME-3). Every refusal says what to do next, because the brain
// reads it and gets one more go.
import { defineTool, isUniqueViolation } from "openbox-agent"
import type { TableStore } from "openbox-agent"
import { z } from "zod"
import {
  type AppointmentRow,
  type BlockRow,
  DAYS,
  SERVICE_SLUGS,
  type ServiceRow,
  fitsInOpeningHours,
  overlaps,
  spanFor,
  spanOf,
  windowOn,
} from "../lib/schedule.ts"

export default defineTool({
  name: "book_appointment",
  description: "Books a slot for one service, and returns the date and time it booked.",

  input: z.object({
    service: z.enum(SERVICE_SLUGS).describe("which service is being booked"),
    day: z.enum(DAYS).describe("the day as the person said it. Never work out a date yourself"),
    time: z
      .string()
      .min(1)
      .describe("the time of day the person gave, in their words, like 4pm or 16:30"),
  }),

  risk: "write",
  roles: ["end_user", "operator"],

  conditions: {
    callWhen: [
      "The person has given the service, the day and the time, and has agreed to be booked",
      "The person accepted one of the slots check_availability just offered",
    ],
    dontCallWhen: [
      "The time of day is still missing, so ask what time instead of picking one",
      "The person is only asking whether something is free, which is check_availability",
      "The person already has this exact appointment, so say so instead of booking it twice",
      "The person wants an appointment they already have moved, which is reschedule_appointment",
    ],
  },

  examples: {
    should: [
      "book haircut tomorrow 4pm",
      "haan 5 baje wala slot book kardo haircut ke liye",
      "yes please book the facial on saturday at 11am",
      "put me down for a beard trim today 6pm",
      "colour karwana hai friday 12 baje",
    ],
    shouldNot: [
      "is anything free tomorrow",
      "how much is a haircut",
      "book me for saturday",
      "move my haircut to sunday",
      "cancel my booking",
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

    // TIME-3: an ambiguous phrase is an answer, not a failure. Hand it
    // back with the question to ask rather than picking a reading.
    const when = ctx.time.resolve(`${args.day} ${args.time}`)
    if (when.kind === "ambiguous") {
      return {
        ok: false,
        why: when.why,
        candidates: when.candidates.map((one) => one.text),
      }
    }

    if (when.at.getTime() <= ctx.clock.now().getTime()) {
      return {
        ok: false,
        why: `${ctx.time.format(when.at)} has already gone past. Ask for a time still to come.`,
      }
    }

    const span = spanFor(when.at, service.duration_min)

    // `isOpen` is not the question: a 120 minute colour starting at 19:00
    // begins open and ends an hour after the salon shuts.
    if (!fitsInOpeningHours(ctx.time, ctx.clock.now(), args.day, span)) {
      const next = ctx.time.nextOpen(when.at)
      return {
        ok: false,
        why: `the salon is not open for all of ${service.duration_min} minutes from ${ctx.time.format(when.at)}`,
        nextOpen: next === null ? null : ctx.time.format(next),
      }
    }

    const window = windowOn(ctx.time, ctx.clock.now(), args.day)
    const range =
      window === null
        ? undefined
        : {
            lt: { starts_at: window.lt.toISOString() },
            gt: { ends_at: window.gte.toISOString() },
          }

    const appointments = ctx.db.table("appointments") as TableStore<AppointmentRow>
    const onThatDay = await appointments.list({ status: "booked" }, { range })
    const blocks = await (ctx.db.table("slot_blocks") as TableStore<BlockRow>).list({}, { range })

    const clash = [...onThatDay, ...blocks].find((row) => overlaps(span, spanOf(row)))
    if (clash !== undefined) {
      return {
        ok: false,
        why: `${ctx.time.format(when.at)} is already taken. Offer another slot with check_availability.`,
      }
    }

    const alreadyTheirs = onThatDay.find(
      (row) =>
        row.person_id === ctx.person.id &&
        row.service_slug === args.service &&
        new Date(row.starts_at).getTime() === when.at.getTime(),
    )
    if (alreadyTheirs !== undefined) {
      return {
        ok: true,
        alreadyBooked: true,
        at: ctx.time.format(when.at),
        service: service.name,
      }
    }

    try {
      await appointments.insert({
        person_id: ctx.person.id,
        service_slug: args.service,
        starts_at: span.start.toISOString(),
        ends_at: span.end.toISOString(),
        status: "booked",
        ...(ctx.turnId === undefined ? {} : { booked_in_turn: ctx.turnId }),
      })
    } catch (error) {
      // One chair, so the database holds one booked appointment per start
      // time. Two people accepting the same slot in the same second get
      // here, and the loser is told to pick again rather than shown a
      // crash.
      if (isUniqueViolation(error)) {
        return {
          ok: false,
          why: `somebody took ${ctx.time.format(when.at)} a moment ago. Offer another slot with check_availability.`,
        }
      }
      throw error
    }

    return {
      ok: true,
      booked: true,
      service: service.name,
      at: ctx.time.format(span.start),
      minutes: service.duration_min,
      priceInr: service.price_inr,
    }
  },
})
