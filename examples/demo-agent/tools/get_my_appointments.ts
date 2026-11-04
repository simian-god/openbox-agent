// What this person has booked.
//
// Scoped to `ctx.person.id`, which the core sets and no message can
// change. That is what keeps one customer from reading another's
// bookings, and it is why the prompt's rule about never discussing
// somebody else's appointment is not the thing protecting it.
//
// Each appointment comes back with the three words cancel and
// reschedule take: the service, the day and the time. They are the
// arguments to copy, not to rework, and copying them is what keeps the
// confirmation the person taps on tied to the row that actually moves.
//
// An appointment more than a week out has no day word, because a weekday
// resolves to its next occurrence. Those come back with `day: null` and
// cannot be cancelled or moved from this chat: the owner does it.
import { defineTool } from "openbox-agent"
import type { TableStore } from "openbox-agent"
import { z } from "zod"
import { type AppointmentRow, labelFor, wordsFor } from "../lib/schedule.ts"

export default defineTool({
  name: "get_my_appointments",
  description:
    "This person's own bookings, each with the service, day and time the cancel and move tools take.",

  input: z.object({
    when: z
      .enum(["upcoming", "past"])
      .default("upcoming")
      .describe("upcoming for bookings still to come, past for ones already gone"),
  }),

  risk: "read",
  roles: ["end_user", "operator"],

  conditions: {
    callWhen: [
      "The person asks what they have booked, or when their appointment is",
      "The person wants a booking cancelled or moved, so which booking they mean has to be found first",
    ],
    dontCallWhen: [
      "The person is asking which slots are free, which is check_availability",
      "Their appointments were listed earlier in this conversation and nothing has changed since",
      "The person is asking about somebody else's booking, which is never answered",
      "The conversation already names which booking they mean and they have asked to cancel or move it, which is cancel_appointment or reschedule_appointment",
    ],
  },

  examples: {
    should: [
      "when is my appointment?",
      "mera booking kab hai",
      "do i have anything booked this week",
      "i want to cancel my appointment",
      "can i move my haircut",
    ],
    shouldNot: [
      "what slots are free tomorrow",
      "how much is a facial",
      "book me for saturday 4pm haircut",
      "is my wife booked in today",
      "what time do you open",
    ],
  },

  handler: async (args, ctx) => {
    const nowIso = ctx.clock.now().toISOString()
    const rows = await (ctx.db.table("appointments") as TableStore<AppointmentRow>).list(
      { person_id: ctx.person.id, status: "booked" },
      {
        orderBy: "starts_at",
        ascending: args.when === "upcoming",
        range:
          args.when === "upcoming" ? { gte: { starts_at: nowIso } } : { lt: { starts_at: nowIso } },
        limit: 10,
      },
    )

    const now = ctx.clock.now()

    return {
      ok: true,
      when: args.when,
      appointments: rows.map((row) => {
        const words = wordsFor(ctx.time, now, new Date(row.starts_at))
        return {
          label: labelFor(ctx.time, row),
          service: row.service_slug,
          // Copy these two straight into cancel_appointment or
          // reschedule_appointment. Null means further out than a day
          // word can name, so neither tool can take it and the owner has
          // to do it.
          day: words?.day ?? null,
          time: words?.time ?? null,
        }
      }),
    }
  },
})
