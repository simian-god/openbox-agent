// Moves one appointment to a new time. Irreversible for the same reason
// cancelling is: the old slot goes back into the free list the moment
// this runs, and it cannot be reclaimed if the person changes their mind.
//
// Five arguments, all words the person or get_my_appointments gave. The
// first three find the booking, the last two say where it goes, and the
// confirm summary is built from the same five, so the sentence the
// person taps on cannot describe a different appointment from the one
// that moves. See cancel_appointment for why it is done this way.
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
  labelFor,
  overlaps,
  serviceName,
  spanFor,
  spanOf,
  windowOn,
} from "../lib/schedule.ts"

export default defineTool({
  name: "reschedule_appointment",
  description:
    "Moves a booking this person already has to a new day and time. The old slot is given up.",

  input: z.object({
    service: z.enum(SERVICE_SLUGS).describe("the service that is booked"),
    day: z
      .enum(DAYS)
      .describe(
        "the day the booking is on now, as a word. get_my_appointments gives this for each booking",
      ),
    time: z
      .string()
      .min(1)
      .describe("the time it starts now, as get_my_appointments gives it, like 15:00"),
    new_day: z
      .enum(DAYS)
      .describe("the new day as the person said it. Never work out a date yourself"),
    new_time: z
      .string()
      .min(1)
      .describe("the new time of day in the person's words, like 4pm or 16:30"),
  }),

  risk: "irreversible",
  roles: ["end_user", "operator"],

  // Checkable from the conversation alone, for the reason written out in
  // cancel_appointment: the gate sees the messages, not the agent's own
  // tool calls.
  conditions: {
    callWhen: [
      "The person has asked for a booking of their own to be moved",
      "The conversation gives the new day and the new time of day",
    ],
    dontCallWhen: [
      "The new time of day has not been said, so ask for it instead of choosing one",
      "The person wants the appointment gone rather than moved, which is cancel_appointment",
      "The person has nothing booked and is asking for a first appointment, which is book_appointment",
      "The booking named belongs to somebody else, which is never moved from this chat",
    ],
  },

  examples: {
    should: [
      "can you move my haircut to sunday 5pm",
      "shift my appointment to tomorrow 11am",
      "mera booking saturday 6 baje kar do",
      "reschedule the facial to friday at 1pm",
      "move it to tuesday 11am please",
    ],
    shouldNot: [
      "cancel my appointment",
      "book me a haircut saturday 4pm",
      "when is my booking",
      "can i move it",
      "what slots are free sunday",
    ],
  },

  confirmSummary: (args) =>
    `Move your ${serviceName(args.service)} from ${args.day} at ${args.time} to ${args.new_day} at ${args.new_time}? The old slot is given up and somebody else may take it.`,

  handler: async (args, ctx) => {
    const was = ctx.time.resolve(`${args.day} ${args.time}`)
    if (was.kind === "ambiguous") {
      return {
        ok: false,
        why: `I could not read the booking's current time: ${was.why}`,
        candidates: was.candidates.map((one) => one.text),
      }
    }

    const appointments = ctx.db.table("appointments") as TableStore<AppointmentRow>
    const row = await appointments.find({
      person_id: ctx.person.id,
      service_slug: args.service,
      starts_at: was.at.toISOString(),
      status: "booked",
    })

    if (row === null) {
      const theirs = await appointments.list(
        { person_id: ctx.person.id, status: "booked" },
        { orderBy: "starts_at", ascending: true, limit: 5 },
      )
      return {
        ok: false,
        why: `no booked ${serviceName(args.service)} at ${ctx.time.format(was.at)} for this person. Nothing has been moved.`,
        theyHave: theirs.map((one) => labelFor(ctx.time, one)),
      }
    }

    const service = await (ctx.db.table("services") as TableStore<ServiceRow>).find({
      slug: row.service_slug,
    })
    if (service === null) {
      return { ok: false, why: "that service is no longer on the list. Fetch the owner." }
    }

    const when = ctx.time.resolve(`${args.new_day} ${args.new_time}`)
    if (when.kind === "ambiguous") {
      return { ok: false, why: when.why, candidates: when.candidates.map((one) => one.text) }
    }
    if (when.at.getTime() <= ctx.clock.now().getTime()) {
      return {
        ok: false,
        why: `${ctx.time.format(when.at)} has already gone past. Ask for a time still to come.`,
      }
    }

    const span = spanFor(when.at, service.duration_min)
    if (!fitsInOpeningHours(ctx.time, ctx.clock.now(), args.new_day, span)) {
      const next = ctx.time.nextOpen(when.at)
      return {
        ok: false,
        why: `the salon is not open for all of ${service.duration_min} minutes from ${ctx.time.format(when.at)}. Nothing has been moved.`,
        nextOpen: next === null ? null : ctx.time.format(next),
      }
    }

    const window = windowOn(ctx.time, ctx.clock.now(), args.new_day)
    const range =
      window === null
        ? undefined
        : {
            lt: { starts_at: window.lt.toISOString() },
            gt: { ends_at: window.gte.toISOString() },
          }

    const onThatDay = await appointments.list({ status: "booked" }, { range })
    const blocks = await (ctx.db.table("slot_blocks") as TableStore<BlockRow>).list({}, { range })

    // Its own row is not a clash with itself, which matters when the new
    // time overlaps where the appointment already is.
    const clash = [...onThatDay.filter((other) => other.id !== row.id), ...blocks].find((other) =>
      overlaps(span, spanOf(other)),
    )
    if (clash !== undefined) {
      return {
        ok: false,
        why: `${ctx.time.format(when.at)} is already taken. Nothing has been moved. Offer another slot with check_availability.`,
      }
    }

    const from = labelFor(ctx.time, row)

    try {
      const changed = await appointments.update(
        { id: row.id, status: "booked" },
        {
          starts_at: span.start.toISOString(),
          ends_at: span.end.toISOString(),
          updated_at: ctx.clock.now().toISOString(),
        },
      )
      if (changed.length === 0) {
        return {
          ok: false,
          why: "that appointment changed while this was running, so nothing was moved. Read the list again.",
        }
      }
    } catch (error) {
      if (isUniqueViolation(error)) {
        return {
          ok: false,
          why: `somebody took ${ctx.time.format(when.at)} a moment ago. Nothing has been moved. Offer another slot.`,
        }
      }
      throw error
    }

    return { ok: true, moved: true, service: service.name, from, to: ctx.time.format(span.start) }
  },
})
