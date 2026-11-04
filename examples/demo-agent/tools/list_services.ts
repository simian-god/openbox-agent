// What the salon does, what it costs and how long it takes.
//
// Read from the `services` table rather than from a constant, so the
// owner can change a price in the database without anybody editing code.
// The slugs are a fixed list because they are the tool's input schema,
// which is built once when the project loads.
import { defineTool } from "openbox-agent"
import type { TableStore } from "openbox-agent"
import { z } from "zod"
import { SERVICE_SLUGS, type ServiceRow } from "../lib/schedule.ts"

export default defineTool({
  name: "list_services",
  description: "The salon's services, each with its price in rupees and how many minutes it takes.",

  input: z.object({
    service: z
      .enum(SERVICE_SLUGS)
      .optional()
      .describe("one service, when the person asked about only that one. Leave it out for all"),
  }),

  risk: "read",
  roles: ["end_user", "operator"],

  conditions: {
    callWhen: [
      "The person asks what the salon offers, what something costs, or how long it takes",
      "The person named a service and wants its price or its length before deciding to book",
    ],
    dontCallWhen: [
      "The person is asking which times are free, which is check_availability",
      "The person is asking about the address, parking, payment or the cancellation policy, which are in the knowledge documents",
      "The same prices were already given in this conversation and nothing new was asked",
    ],
  },

  examples: {
    should: [
      "how much for a haircut?",
      "what all do you do?",
      "facial ka rate kya hai",
      "how long does hair colour take",
      "price list bhejo",
    ],
    shouldNot: [
      "kal 4 baje slot hai?",
      "cancel my appointment",
      "where is the salon",
      "do you take upi",
      "thanks see you saturday",
    ],
  },

  handler: async (args, ctx) => {
    const services = ctx.db.table("services") as TableStore<ServiceRow>

    if (args.service !== undefined) {
      const one = await services.find({ slug: args.service })
      if (one === null) {
        return {
          ok: false,
          why: `${args.service} is not in the salon's service list. Tell the person and offer what is.`,
        }
      }
      return {
        ok: true,
        services: [{ name: one.name, priceInr: one.price_inr, minutes: one.duration_min }],
      }
    }

    const all = await services.list({}, { orderBy: "price_inr", ascending: true })
    if (all.length === 0) {
      ctx.log("services table is empty, so db/seed.ts has not been run")
      return { ok: false, why: "the service list is empty. Fetch the owner rather than guessing." }
    }

    return {
      ok: true,
      services: all.map((service) => ({
        name: service.name,
        priceInr: service.price_inr,
        minutes: service.duration_min,
      })),
    }
  },
})
