# Personal data in demo-salon

Decided on 2026-11-04, in the personal data round of `/openboxagent new`.

**These were the builder's decisions and have not been reviewed by a
lawyer.** Nothing here says this agent complies with anything.

## What it ends up holding about a person

Read off the tools and tables this agent actually has, not off a list of
what it might collect.

From the core's own tables:

- their WhatsApp number, which is how the agent knows them at all
- their display name, as WhatsApp reports it
- every message in both directions
- anything the agent was told to remember as a fact
- open tasks
- an audit trail: every tool run, gate decision and confirmation

From the salon's own tables:

- each appointment: the service, the date, the time, and whose number
  booked it
- time the owner blocked out, and which operator blocked it

Not held, because no tool asks for any of it: card, UPI or payment
details, postal address, email, photographs.

## How long

**90 days.** PRIV-2's sweep covers messages, events, tool runs, decisions,
and facts not updated inside that period.

## The first contact notice

Sent once, before the first reply to somebody the agent has not met:

> Hi, this is Sunder Salon's booking assistant. It is an AI, not a person.
> It keeps your messages and your bookings so we can help you, and the
> salon owner can read them. Type 'talk to owner' any time and a person
> will take over. If you want your details removed, ask and we will pass
> it to the owner.

It does not promise deletion after a period. See the two limits below for
why that would not be true today.

## Erasure and export

A customer asks in the chat. The agent hands the conversation to the
owner. The owner does it by hand in the database.

There is no command. `erase_person` and `export_person` are named in the
core's builtin list so that an agent tool cannot shadow those names, but
neither is implemented: that is task T9.3 in openbox-agent, parked by the
builder on 2026-10-28. The one operator role on this agent, the salon
owner, is who it falls to.

## Stricter categories

Asked: is any of this health, financial, government ID or children's
data. **Answered no**, by design, and two things are what make that true
rather than a hope.

1. No tool takes a payment detail, and the prompt forbids accepting one.
2. The prompt forbids asking about or storing any note about skin, hair
   or health.

The realistic case against that answer, which the builder was told: a
salon customer volunteers it unprompted. "I am allergic to that dye." "My
scalp is sensitive." That is health data arriving uninvited. The prompt
tells the agent to take it into account in the conversation, tell the
person to mention it at the salon, hand over to the owner where it
affects a service, and never write it down as a fact. Nothing stops the
customer typing it, so it will sit in the message history for 90 days
like any other message.

If this agent is ever treated as holding health data, that is a lawyer's
question and not this file's.

## Two limits, written down because they are true

**The appointments table is swept by nothing.** PRIV-2 covers messages,
events, tool runs, decisions and facts. It does not cover an agent's own
tables, so `appointments` and `slot_blocks` rows stay until somebody
deletes them, whatever the 90 days says. Erasing a person does take their
appointments, because the table cascades on the person row. Blocks do
not: `created_by` is set to null instead, so erasing the owner cannot
quietly reopen a day the salon is closed.

**Today the notice is never sent and the retention number deletes
nothing.** PRIV-1 to PRIV-4 are parked in openbox-agent, by the builder's
decision on 2026-10-28, recorded as Known K15: "an agent today has a
notice string it never sends and a retention number that deletes nothing.
That is a promise the config makes and the code does not keep." Both
values are still required and still validated, which is why they are in
`agent.config.ts` and in this file. They do not run yet.
