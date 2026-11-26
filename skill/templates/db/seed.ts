// Starter data, run once after `openbox migrate`:
//
//   bun run db/seed.ts
//
// What a seed is for is the first operator (ROLE-2). An agent with no
// operator has nobody to hand a conversation to, and nobody who can make
// anyone else an operator, so the first one has to come from outside the
// conversation. After this, use the command:
//
//   openbox operator add <channel> <id>
//
// Everything here is written so running it twice changes nothing. A seed
// that inserts blindly fails the second time on a unique index, or worse,
// quietly makes two of something.
//
// A function, and a script only when it is the thing being run. TEST-1
// says an evals harness seeds with the agent's own seed code, as the
// single source of truth rather than rows re-typed into an adapter. That
// needs the database handed in: a seed that builds its own client from
// the environment can only fill the one world the environment names, and
// importing it would fire it at that world as a side effect of being
// read.
import { createStore, supabaseFromEnv } from "openbox-agent"
import config from "../agent.config.ts"

/** Whatever `createStore` accepts, without naming the client's own type. */
type Database = Parameters<typeof createStore>[0]

export async function seed(db: Database, log: (line: string) => void = console.log) {
  const store = createStore(db, config.name)

  // {{first_operator}}: the channel and the id the builder gave. On
  // WhatsApp the id is the phone number in full, with the country code and
  // no plus. On Telegram it is the numeric user id, not the @name.
  const OPERATORS = [{ channel: "whatsapp", channelUserId: "" }]

  for (const operator of OPERATORS) {
    if (operator.channelUserId === "") {
      throw new Error(
        "db/seed.ts still has an empty operator id. Fill in the channel and id the builder gave, " +
          "or take the entry out: an agent with no operator has nobody to hand a conversation to.",
      )
    }

    // Found rather than inserted, so a person who has already written keeps
    // their history, their facts and their open tasks (ROLE-2).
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
      log(`operator added: ${operator.channel} ${operator.channelUserId}`)
    } else if (existing.role === "operator") {
      log(`already an operator: ${operator.channel} ${operator.channelUserId}`)
    } else {
      await store.people.update({ id: existing.id }, { role: "operator" })
      log(`promoted to operator: ${operator.channel} ${operator.channelUserId}`)
    }
  }
}

// {{other_seed_data}}: anything else the agent needs on day one, like a
// price list or the rows behind a tool, goes inside `seed` above.
// Knowledge files are not seeded: they live in `knowledge/` and are read
// at startup (KNOW-1).
//
// If anything here needs the time, import `systemClock` from
// `openbox-agent` and call `systemClock.now()`. TIME-1 keeps the real
// clock behind one reader, so `new Date()` anywhere else is the habit
// that makes a timezone bug impossible to test for.

// Only when this file is the thing being run. Imported, it does nothing
// until somebody calls `seed`.
if (import.meta.main) {
  await seed(supabaseFromEnv())
}
