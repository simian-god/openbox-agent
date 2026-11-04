// A one tool agent, which is the case routing never runs for.
//
// This was `examples/demo-agent` until T11.1, when the skill rebuilt that
// folder with a real tool set. It is kept here because something still
// has to be the small case: ROUTE-1 runs routing only above
// `routingMinTools`, and `bun run c8` refuses an agent below it rather
// than reporting a number about nothing. That refusal needs an agent to
// refuse.
//
// It is a fixture and not an example. Nothing in the README points at it.
import { defineConfig } from "openbox-agent"

export default defineConfig({
  name: "one-tool-agent",
  mode: "development",
  timezone: "Asia/Kolkata",

  hours: {
    mon: [
      ["11:00", "15:00"],
      ["19:00", "23:00"],
    ],
    tue: [["11:00", "23:00"]],
    wed: [["11:00", "23:00"]],
    thu: [["11:00", "23:00"]],
    fri: [["11:00", "23:30"]],
    sat: [["11:00", "23:30"]],
    sun: [["11:00", "22:00"]],
  },

  brain: { id: "openrouter", model: "openai/gpt-4o-mini" },
  // DM-1: Jev on the OpenRouter route, which uses OPENROUTER_API_KEY. The
  // TypeSafe route needs its own key and its own waitlist (docs/Known.md K8).
  decisionModel: { id: "jev", route: "openrouter" },
  retriever: { id: "local" },

  limits: { dailySpendUsd: 1 },

  notice: "We keep your messages so we can answer you. Reply STOP to opt out.",
  retentionDays: 365,
})
