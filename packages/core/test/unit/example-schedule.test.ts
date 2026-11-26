// The example agent's slot arithmetic (REL-1, TIME-2, TIME-3).
//
// Four of its eight tools share `lib/schedule.ts`, so a fault in it is a
// fault in booking, availability, moving and blocking at once. It is pure
// given `ctx.time`, so it can be tested with a frozen clock and no
// database.
//
// These exist because an evals run found something no live conversation
// had: the harness freezes the clock, and it happened to freeze it on a
// Saturday. Every chat before that had asked about a day in the future,
// where the bug cannot appear.
import { expect, test } from "bun:test"
import { defineConfig } from "../../src/config/index.ts"
import { createTimeHelpers } from "../../src/time/index.ts"
import {
  anchorOf,
  candidateSlots,
  fitsInOpeningHours,
  instantOn,
  spanFor,
} from "../../../../examples/demo-agent/lib/schedule.ts"

const config = defineConfig({
  name: "schedule-test",
  mode: "development",
  timezone: "Asia/Kolkata",
  hours: {
    tue: [["10:00", "20:00"]],
    wed: [["10:00", "20:00"]],
    thu: [["10:00", "20:00"]],
    fri: [["10:00", "20:00"]],
    sat: [["10:00", "20:00"]],
    sun: [["10:00", "20:00"]],
  },
  brain: { id: "openrouter", model: "openai/gpt-4o-mini" },
  decisionModel: { id: "jev", route: "openrouter" },
  retriever: { id: "local" },
  limits: { dailySpendUsd: 2 },
  notice: "x",
  retentionDays: 90,
})

/** Saturday 28 November 2026, 11:30 in Asia/Kolkata. Opening has passed. */
const SATURDAY_LATE_MORNING = new Date("2026-11-28T06:00:00Z")

const timeAt = (now: Date) => createTimeHelpers({ config, clock: { now: () => now } })

test("TIME-2: a day's opening hours land on that day, even once opening has passed", () => {
  const time = timeAt(SATURDAY_LATE_MORNING)

  // The bug: each boundary used to be resolved on its own, and a bare
  // weekday resolves forwards. Asked on Saturday at 11:30, "saturday
  // 20:00" is still today and "saturday 10:00" has gone, so it jumped to
  // next Saturday. The window came out as "next week 10:00 to today
  // 20:00", which no time on earth sits inside.
  const open = instantOn(time, SATURDAY_LATE_MORNING, "saturday", "10:00")
  const close = instantOn(time, SATURDAY_LATE_MORNING, "saturday", "20:00")
  expect(open).not.toBeNull()
  expect(close).not.toBeNull()

  // Same day as each other, and the same day as the anchor.
  const anchor = anchorOf(time, SATURDAY_LATE_MORNING, "saturday")
  const day = (at: Date) => time.format(at).split(" at ")[0]
  expect(day(open as Date)).toBe(day(anchor as Date))
  expect(day(close as Date)).toBe(day(anchor as Date))

  // And in the right order, which the bug reversed.
  expect((open as Date).getTime()).toBeLessThan((close as Date).getTime())
})

test("TIME-2: a slot later today fits, asked about on the day itself", () => {
  const time = timeAt(SATURDAY_LATE_MORNING)
  const at = time.resolve("saturday 16:00")
  expect(at.kind).toBe("exact")
  if (at.kind !== "exact") return

  // 16:00 to 16:45, inside 10:00 to 20:00. Refused before this fix, with
  // "the salon is not open for all of 45 minutes", on a day it plainly
  // was open.
  expect(fitsInOpeningHours(time, SATURDAY_LATE_MORNING, "saturday", spanFor(at.at, 45))).toBe(true)
})

test("TIME-2: the slots offered on the current day are that day's, not next week's", () => {
  const time = timeAt(SATURDAY_LATE_MORNING)
  const slots = candidateSlots(time, SATURDAY_LATE_MORNING, "saturday", 45)

  expect(slots.length).toBeGreaterThan(0)
  const anchorDay = time
    .format(anchorOf(time, SATURDAY_LATE_MORNING, "saturday") as Date)
    .split(" at ")[0]
  for (const slot of slots) {
    expect(time.format(slot).split(" at ")[0]).toBe(anchorDay)
  }

  // Last start for a 45 minute service in a day closing at 20:00 is
  // 19:00, because `candidateSlots` steps every 30 minutes.
  expect(time.format(slots[slots.length - 1] as Date)).toContain("19:00")
})

test("TIME-2: a day in the future still works, which is what every chat exercised", () => {
  // Wednesday, asking about Saturday. The case that always passed, kept
  // so the fix cannot break it on the way to fixing the other one.
  const wednesday = new Date("2026-11-25T06:00:00Z")
  const time = timeAt(wednesday)
  const at = time.resolve("saturday 16:00")
  expect(at.kind).toBe("exact")
  if (at.kind !== "exact") return

  expect(fitsInOpeningHours(time, wednesday, "saturday", spanFor(at.at, 45))).toBe(true)
  expect(time.format(at.at)).toContain("Saturday 28 November")
})
