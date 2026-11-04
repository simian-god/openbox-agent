// Cancels one appointment. Irreversible, so it never runs on the agent's
// word: the core asks the person and sends the signed buttons (CONF-1).
//
// Irreversible because the slot goes back into the free list the moment
// this runs, and somebody else can take it. There is no putting that
// back, even though the row itself is only marked cancelled.
//
// `confirmSummary` sees the arguments and nothing else: no database, no
// clock, no timezone. So the arguments are the words that find the
// appointment, and the summary is built from those same words. An
// earlier version took the id plus a label for the summary to read, and
// a real conversation showed why that is wrong: the brain paraphrased
// the label, which meant the sentence the person tapped on was written
// by the brain rather than derived from the row. Now a wrong day finds
// nothing and refuses, instead of cancelling one appointment while
// describing another.
import { defineTool } from "openbox-agent"
import type { TableStore } from "openbox-agent"
import { z } from "zod"
import { type AppointmentRow, DAYS, SERVICE_SLUGS, labelFor, serviceName } from "../lib/schedule.ts"

export default defineTool({
  name: "cancel_appointment",
  description: "Cancels a booking this person already has. Cannot be undone.",

  input: z.object({
    service: z.enum(SERVICE_SLUGS).describe("the service that is booked"),
    day: z
      .enum(DAYS)
      .describe(
        "the day the booking is on, as a word. get_my_appointments gives this for each booking",
      ),
    time: z
      .string()
      .min(1)
      .describe("the time it starts, as get_my_appointments gives it, like 15:00"),
  }),

  risk: "irreversible",
  roles: ["end_user", "operator"],

  // Every line is checkable from the conversation alone. The gate is
  // handed the messages, the arguments and these conditions, and nothing
  // else: its own false case includes "the conversation does not show
  // enough to tell". An earlier version said the id "has been read with
  // get_my_appointments", which is the agent's tool history rather than
  // anything the person said, and a correct cancellation was blocked at
  // p 0.2.
  conditions: {
    callWhen: [
      "The person has asked for a booking of their own to be cancelled",
      "The conversation shows which booking they mean, either because they named it or because only one was mentioned",
    ],
    dontCallWhen: [
      "The person wants a different time rather than no appointment at all, which is reschedule_appointment",
      "The person is complaining about an appointment that already happened, which is escalate",
      "The person has not asked for anything to be cancelled",
      "The booking named belongs to somebody else, which is never cancelled from this chat",
    ],
  },

  examples: {
    should: [
      "cancel my saturday haircut",
      "cancel the haircut i booked for sunday",
      "sunday ka haircut cancel kar do",
      "i cant make friday, cancel the manicure",
      "please cancel my facial on thursday",
    ],
    shouldNot: [
      "can i come an hour later instead",
      "when is my appointment",
      "book me saturday 4pm",
      "what times are free",
      "the haircut last week was bad",
    ],
  },

  confirmSummary: (args) =>
    `Cancel your ${serviceName(args.service)} on ${args.day} at ${args.time}? The slot is given up and somebody else may take it.`,

  handler: async (args, ctx) => {
    const when = ctx.time.resolve(`${args.day} ${args.time}`)
    if (when.kind === "ambiguous") {
      return { ok: false, why: when.why, candidates: when.candidates.map((one) => one.text) }
    }

    const appointments = ctx.db.table("appointments") as TableStore<AppointmentRow>

    // Found by the same words the person confirmed, and scoped to this
    // person, so neither a customer nor an operator can cancel somebody
    // else's booking from a chat.
    const row = await appointments.find({
      person_id: ctx.person.id,
      service_slug: args.service,
      starts_at: when.at.toISOString(),
      status: "booked",
    })

    if (row === null) {
      // Asked twice, which happens when a confirmation is tapped late or
      // the person says it again. Said plainly, because "no such
      // booking" would read as though something had gone wrong.
      const already = await appointments.find({
        person_id: ctx.person.id,
        service_slug: args.service,
        starts_at: when.at.toISOString(),
        status: "cancelled",
      })
      if (already !== null) {
        return { ok: true, alreadyCancelled: true, label: labelFor(ctx.time, already) }
      }

      const theirs = await appointments.list(
        { person_id: ctx.person.id, status: "booked" },
        { orderBy: "starts_at", ascending: true, limit: 5 },
      )
      return {
        ok: false,
        why: `no booked ${serviceName(args.service)} at ${ctx.time.format(when.at)} for this person. Nothing has been cancelled.`,
        theyHave: theirs.map((one) => labelFor(ctx.time, one)),
      }
    }

    const label = labelFor(ctx.time, row)
    const changed = await appointments.update(
      { id: row.id, status: "booked" },
      { status: "cancelled", updated_at: ctx.clock.now().toISOString() },
    )

    // Two processes cancelling the same booking at once: the loser
    // changed nothing, and the booking is still cancelled, so this is the
    // same answer rather than a failure (DATA-4).
    if (changed.length === 0) {
      return { ok: true, alreadyCancelled: true, label }
    }

    return { ok: true, cancelled: true, label }
  },
})
