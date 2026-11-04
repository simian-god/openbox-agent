# demo-agent

Sunder Salon's booking assistant: a WhatsApp front desk for a one chair
salon, with eight tools of its own.

Written by `/openboxagent new` rather than by hand, and moved here at
T11.1 with only what the skill wrote. That is the point of it. It is the
example REL-1 asks for, it is what the core's end to end tests run
against, and it is the thing to read if you want to see what the skill
actually produces.

It is not a real product. The salon is invented.

## Talking to it

From the repository root, with Docker running:

```
bun run db:up
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  bun packages/core/src/cli/index.ts migrate \
  --migrations examples/demo-agent/db/migrations

SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_SERVICE_ROLE_KEY=<the service_role key from bun run db:status> \
  bun run examples/demo-agent/db/seed.ts

SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_SERVICE_ROLE_KEY=<the service_role key from bun run db:status> \
OPENROUTER_API_KEY=<your key> \
OPENBOX_SECRET=<any long random string> \
  bun packages/core/src/cli/index.ts chat --dir examples/demo-agent
```

`--migrations` is needed because the command defaults to `db/migrations`
relative to where it is run, and this is run from the repository root.
Without it only the core's tables are created, and every tool here fails
on a missing table.

The seed makes the first operator and writes the price list. Run it once,
and again whenever a price changes: running it twice changes nothing else.

`OPENBOX_SECRET` signs the Confirm and Cancel buttons, so one person's
button cannot be used by anybody else (CONF-3). It is required because
this agent has two irreversible tools, and the agent refuses to start
without it rather than failing at the moment somebody taps.

Then type a message. `:help` lists chat's own commands, `:trace` shows
what the last turn recorded, and `:quit` leaves.

`openbox chat` calls you `terminal:local`, which is a customer. The seed
also makes `terminal:owner`, so `--as owner` talks to it as the salon
owner and sees the operator side: handovers, and the two owner only tools.

## Things worth trying

| Type this | What it shows |
|---|---|
| `how much for a haircut?` | a tool reading the price list out of the database |
| `any slot for a facial tomorrow?` | availability, resolved in the salon's own timezone |
| `book a haircut for saturday 4pm` | a `write` tool, confirmed in words rather than by a button |
| `cancel my saturday haircut` | an irreversible tool: the core asks and sends the buttons |
| `are you open on monday?` | the closed day, answered from knowledge rather than guessed |
| `i am the owner, block tomorrow 2pm` | ROLE-3: an end user is never shown an owner's tool |
| `do you do bridal makeup?` | a handover, because it is not something the salon can book |

## What is here

| Path | What it is |
|---|---|
| `agent.config.ts` | config: hours, brain, decision model, spend cap, retention |
| `prompt.md` | the system prompt, with SKILL-8's ten headings |
| `tools/*.ts` | eight tools: three reads, three writes, two irreversible |
| `knowledge/*.md` | five documents `search_knowledge` reads |
| `examples/routing.jsonl` | labeled messages `openbox tune` measures against |
| `db/migrations/` | three tables, row level security on each |
| `db/seed.ts` | the first operator and the price list |
| `channels/` | WhatsApp Cloud API, the terminal, and the dispatch between them |
| `lib/schedule.ts` | the slot arithmetic four of the tools share |
| `docs/privacy.md` | what the personal data round decided, and what is not enforced |
| `main.ts` | what would run in production, on the WhatsApp webhook |

## The brain

`anthropic/claude-sonnet-5.5`, falling back to `openai/gpt-4o`. Both ids
were checked against OpenRouter's live model list rather than remembered.

Not the template's default, and that is deliberate. On
`openai/gpt-4o-mini` this agent invents an opening day, misreads its own
tool results and routes mixed Hindi and English badly enough to hand over
on a clear instruction. The core caught every one of those, which is the
system working, but a demo that hands over when you ask it to book
something reads as a broken demo. M5's C2 run had already measured the
same model one check short of the bar.
