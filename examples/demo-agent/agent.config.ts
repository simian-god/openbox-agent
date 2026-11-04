// Sunder Salon's booking assistant (Spec section 19).
//
// Written by `/openboxagent new` on 2026-11-04, from the builder's own
// answers across three grilling rounds, and moved into the repo at T11.1
// as the one example agent REL-1 calls for. The four values that have no
// default, and that the agent refuses to start without, are the ones the
// builder gave in round 3: `name`, `notice`, `retentionDays` and
// `limits.dailySpendUsd`.
import { defineConfig } from "openbox-agent"

export default defineConfig({
  name: "demo-salon",
  mode: "development",
  timezone: "Asia/Kolkata",

  // Closed Mondays, so `mon` is left out rather than given an empty list:
  // a day left out is a day closed. The tools read these ranges through
  // ctx.time, so opening hours are never written into the prompt.
  hours: {
    tue: [["10:00", "20:00"]],
    wed: [["10:00", "20:00"]],
    thu: [["10:00", "20:00"]],
    fri: [["10:00", "20:00"]],
    sat: [["10:00", "20:00"]],
    sun: [["10:00", "20:00"]],
  },

  // Both ids checked against OpenRouter's own model list on 2026-11-04,
  // rather than remembered. The primary is not the template's default:
  // the M10 check watched `gpt-4o-mini` invent an opening day, misread
  // its own tool result and route mixed Hindi and English badly enough to
  // hand over on a clear instruction, and M5's own C2 run had already
  // found it one check short of the bar. The fallback is a different
  // vendor on purpose, which is worth more than a second model from the
  // same one (BRAIN-5).
  brain: {
    id: "openrouter",
    model: "anthropic/claude-sonnet-5.5",
    fallbacks: [{ id: "openrouter", model: "openai/gpt-4o" }],
  },

  decisionModel: { id: "jev", route: "openrouter" },

  // `local` ranks in process and needs no extra migration, which keeps a
  // fresh clone runnable with one key.
  retriever: { id: "local" },

  limits: {
    // The builder's number, round 3. Crossing it puts the agent into
    // handover only.
    dailySpendUsd: 2,
  },

  // PRIV-1's notice, approved word for word by the builder. It does not
  // promise automatic deletion, because today nothing deletes: PRIV-1 to
  // PRIV-4 are parked and docs/privacy.md says so.
  notice:
    "Hi, this is Sunder Salon's booking assistant. It is an AI, not a person. " +
    "It keeps your messages and your bookings so we can help you, and the salon " +
    "owner can read them. Type 'talk to owner' any time and a person will take " +
    "over. If you want your details removed, ask and we will pass it to the owner.",

  // The builder's number, round 3.
  retentionDays: 90,
})
