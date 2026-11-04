// Starter data, run once after `openbox migrate`:
//
//   bun run db/seed.ts
//
// Two things. The first operator, because an agent with no operator has
// nobody to hand a conversation to and nobody who can make anyone else
// an operator (ROLE-2). And the price list, because every tool reads
// prices and lengths from the table rather than from code.
//
// Everything here is written so running it twice changes nothing.
import { createStore, supabaseFromEnv, systemClock } from "openbox-agent"
import config from "../agent.config.ts"
import { SERVICES, type ServiceRow } from "../lib/schedule.ts"

const store = createStore(supabaseFromEnv(), config.name)

// The salon owner, on the terminal channel, so the agent can be run and
// handed over to on one machine with no WhatsApp number. Add the owner's
// real WhatsApp id with the command rather than here:
//
//   openbox operator add whatsapp 919812345678
const OPERATORS = [{ channel: "terminal", channelUserId: "owner" }]

for (const operator of OPERATORS) {
  // Found rather than inserted, so a person who has already written
  // keeps their history, their facts and their open tasks (ROLE-2).
  const existing = await store.people.find({
    channel: operator.channel,
    channel_user_id: operator.channelUserId,
  })

  if (existing === null) {
    await store.people.insert({
      channel: operator.channel,
      channel_user_id: operator.channelUserId,
      role: "operator",
    })
    console.log(`operator added: ${operator.channel} ${operator.channelUserId}`)
  } else if (existing.role === "operator") {
    console.log(`already an operator: ${operator.channel} ${operator.channelUserId}`)
  } else {
    await store.people.update({ id: existing.id }, { role: "operator" })
    console.log(`promoted to operator: ${operator.channel} ${operator.channelUserId}`)
  }
}

// The price list. Updated in place when a price or a length has changed,
// so the seed is also how a correction is applied.
const services = store.table<ServiceRow>("services")

for (const service of SERVICES) {
  const existing = await services.find({ slug: service.slug })

  if (existing === null) {
    await services.insert({
      slug: service.slug,
      name: service.name,
      duration_min: service.durationMin,
      price_inr: service.priceInr,
    })
    console.log(`service added: ${service.name} ${service.priceInr} rupees`)
    continue
  }

  if (existing.price_inr === service.priceInr && existing.duration_min === service.durationMin) {
    console.log(`service unchanged: ${service.name}`)
    continue
  }

  await services.update(
    { slug: service.slug },
    {
      name: service.name,
      duration_min: service.durationMin,
      price_inr: service.priceInr,
      // TIME-1: `systemClock` is the one place the real clock is read,
      // and a repo test enforces that across `examples/` as well as the
      // core. A seed is not a turn, but the rule is mechanical on
      // purpose: one reader means a test can freeze time everywhere.
      updated_at: systemClock.now().toISOString(),
    },
  )
  console.log(`service updated: ${service.name} ${service.priceInr} rupees`)
}

// Knowledge files are not seeded: they live in `knowledge/` and are read
// at startup (KNOW-1).
