// The slot arithmetic four of the seven tools need, in one place.
//
// `check_availability`, `book_appointment`, `reschedule_appointment` and
// `block_slot` all have to answer the same question: is this stretch of
// time free, inside opening hours, and not already taken. Writing that
// four times would be four chances to write it differently, and the one
// that drifted would be the one that double books somebody.
//
// Nothing here reads a clock or a timezone of its own. Every instant
// comes out of `ctx.time`, which resolves in the salon's zone, and every
// row comes out of `ctx.db`, which is already scoped to this agent.
import type { TimeHelpers } from "openbox-agent"

/** The six services, as both the tools' enum and the seed's source. */
export const SERVICES = [
  { slug: "haircut", name: "Haircut", durationMin: 45, priceInr: 400 },
  { slug: "beard_trim", name: "Beard trim", durationMin: 20, priceInr: 200 },
  { slug: "head_massage", name: "Head massage", durationMin: 30, priceInr: 600 },
  { slug: "manicure", name: "Manicure", durationMin: 45, priceInr: 500 },
  { slug: "facial", name: "Facial", durationMin: 60, priceInr: 1200 },
  { slug: "hair_colour", name: "Hair colour", durationMin: 120, priceInr: 2500 },
] as const

export type ServiceSlug = (typeof SERVICES)[number]["slug"]

export const SERVICE_SLUGS = SERVICES.map((service) => service.slug) as [
  ServiceSlug,
  ...ServiceSlug[],
]

export function serviceBySlug(slug: string): (typeof SERVICES)[number] | undefined {
  return SERVICES.find((service) => service.slug === slug)
}

/**
 * The days a tool will accept, as words rather than dates.
 *
 * TIME-3: the brain never works out which day Saturday is. It passes the
 * word, and `ctx.time` turns it into an instant in the salon's timezone.
 * A named weekday always resolves forwards, so "wednesday" said on a
 * Wednesday is next week's, which is why every tool reads the resolved
 * date back to the person.
 */
export const DAYS = [
  "today",
  "tomorrow",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const

export type Day = (typeof DAYS)[number]

/** A booked appointment, as the table holds it. */
export interface AppointmentRow {
  id: string
  person_id: string
  service_slug: string
  starts_at: string
  ends_at: string
  status: string
}

/** A stretch the owner has taken out of the day. */
export interface BlockRow {
  id: string
  starts_at: string
  ends_at: string
  reason: string
}

/** Minutes past midnight for an "HH:MM" from config.hours. */
export function minutesOf(hhmm: string): number {
  const [hours = "0", mins = "0"] = hhmm.split(":")
  return Number(hours) * 60 + Number(mins)
}

/** "HH:MM" for minutes past midnight, which is what `resolve` reads. */
export function clockOf(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`
}

/** How far apart the slots offered on a day are. */
export const STEP_MIN = 30

/**
 * An instant on the day a word names, for reading that day's opening
 * hours.
 *
 * Noon, because `resolve` refuses a phrase with no time of day (TIME-3)
 * and noon is inside every range this salon opens, so the anchor is
 * never the ambiguous case. Only the date is used.
 */
export function anchorOf(time: TimeHelpers, now: Date, day: Day): Date | null {
  // A bare weekday always resolves forwards, so "saturday" asked on a
  // Saturday means the next one. For a day word that is today's own
  // weekday that is the wrong reading twice over: the person means
  // today, and resolving it as next week silently moves every opening
  // hour with it. "today" does not forward-date, so say "today".
  const weekday = (time.format(now).split(" ")[0] ?? "").toLowerCase()
  const phrase = day === weekday ? "today" : day

  const got = time.resolve(`${phrase} 12:00`)
  return got.kind === "exact" ? got.at : null
}

/**
 * The instant a wall clock time falls on, on the day a word names.
 *
 * Derived from the anchor by offset rather than resolved on its own.
 * Resolving each boundary separately is what broke this: asked on a
 * Saturday at 11:30, "saturday 20:00" was still today while "saturday
 * 10:00" had gone and jumped a week, so a day's opening hours came out
 * as "next week 10:00 until today 20:00" and nothing fitted inside it.
 * An evals run with the clock frozen on a Saturday is what found it;
 * every live conversation had asked about a day still ahead, where the
 * two boundaries agree.
 *
 * The offset is wall clock minutes, which is exact in a zone with no
 * daylight saving. In a zone that has it, a range spanning the change
 * would be an hour out, and this agent's zone does not.
 */
export function instantOn(time: TimeHelpers, now: Date, day: Day, hhmm: string): Date | null {
  const anchor = anchorOf(time, now, day)
  if (anchor === null) return null
  return new Date(anchor.getTime() + (minutesOf(hhmm) - 12 * 60) * 60_000)
}

export interface Span {
  start: Date
  end: Date
}

/** Whether two stretches of time share any moment at all. */
export function overlaps(one: Span, two: Span): boolean {
  return one.start.getTime() < two.end.getTime() && two.start.getTime() < one.end.getTime()
}

/** A row with `starts_at` and `ends_at` as a span. */
export function spanOf(row: { starts_at: string; ends_at: string }): Span {
  return { start: new Date(row.starts_at), end: new Date(row.ends_at) }
}

/**
 * Whether a span sits wholly inside one of the day's opening ranges.
 *
 * `isOpen` answers for an instant, which is not the same question: a
 * 120 minute colour starting at 19:00 begins while the salon is open and
 * ends an hour after it shuts.
 */
export function fitsInOpeningHours(time: TimeHelpers, now: Date, day: Day, span: Span): boolean {
  const anchor = anchorOf(time, now, day)
  if (anchor === null) return false

  for (const [open, close] of time.rangesOn(anchor)) {
    const from = instantOn(time, now, day, open)
    const until = instantOn(time, now, day, close)
    if (from === null || until === null) continue
    if (span.start.getTime() >= from.getTime() && span.end.getTime() <= until.getTime()) {
      return true
    }
  }
  return false
}

/** Every slot start a service of this length could use on this day. */
export function candidateSlots(
  time: TimeHelpers,
  now: Date,
  day: Day,
  durationMin: number,
): Date[] {
  const anchor = anchorOf(time, now, day)
  if (anchor === null) return []

  const out: Date[] = []
  for (const [open, close] of time.rangesOn(anchor)) {
    const last = minutesOf(close) - durationMin
    for (let minutes = minutesOf(open); minutes <= last; minutes += STEP_MIN) {
      const at = instantOn(time, now, day, clockOf(minutes))
      if (at !== null) out.push(at)
    }
  }
  return out
}

/** The span a service occupies if it starts here. */
export function spanFor(start: Date, durationMin: number): Span {
  return { start, end: new Date(start.getTime() + durationMin * 60_000) }
}

/**
 * The slots left after what is booked, what is blocked and what has
 * already gone past.
 */
export function freeSlots(options: {
  time: TimeHelpers
  now: Date
  day: Day
  durationMin: number
  busy: Span[]
}): Date[] {
  return candidateSlots(options.time, options.now, options.day, options.durationMin).filter(
    (start) => {
      if (start.getTime() <= options.now.getTime()) return false
      const span = spanFor(start, options.durationMin)
      return !options.busy.some((taken) => overlaps(span, taken))
    },
  )
}

/** How `get_my_appointments` and the confirm summaries name one booking. */
export function labelFor(time: TimeHelpers, row: AppointmentRow): string {
  const service = serviceBySlug(row.service_slug)
  return `${service?.name ?? row.service_slug} on ${time.format(new Date(row.starts_at))}`
}

/** A service, as the table holds it. Price and length live there, not here. */
export interface ServiceRow {
  slug: string
  name: string
  duration_min: number
  price_inr: number
}

/**
 * The window a day's bookings and blocks can touch, as a range filter.
 *
 * Overlap rather than "starts inside": a holiday block written from
 * midnight starts before the salon opens, and a filter on `starts_at`
 * alone would miss it and report the whole day free.
 */
export function windowOn(time: TimeHelpers, now: Date, day: Day): { gte: Date; lt: Date } | null {
  const anchor = anchorOf(time, now, day)
  if (anchor === null) return null

  const ranges = time.rangesOn(anchor)
  const first = ranges[0]
  const last = ranges[ranges.length - 1]
  if (first === undefined || last === undefined) return null

  const from = instantOn(time, now, day, first[0])
  const until = instantOn(time, now, day, last[1])
  return from === null || until === null ? null : { gte: from, lt: until }
}

/** The display name for a slug, for a confirm summary with no ctx. */
export function serviceName(slug: string): string {
  return serviceBySlug(slug)?.name ?? slug
}

/** The date part of a formatted instant, without the time. */
function datePart(time: TimeHelpers, at: Date): string {
  return time.format(at).split(" at ")[0] ?? ""
}

/** The HH:MM part of a formatted instant. */
export function clockPart(time: TimeHelpers, at: Date): string {
  return time.format(at).split(" at ")[1] ?? ""
}

/** A day is only nameable by word inside the coming week. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/**
 * An existing appointment as the words cancel and reschedule take.
 *
 * This is what keeps those two tools honest. Their confirm summary can
 * only read their own arguments: no database, no clock, no timezone. So
 * rather than having the brain copy a label it tends to paraphrase, the
 * arguments are the words that find the row, and the summary is built
 * from the same words. A wrong day cannot cancel the right appointment
 * while describing the wrong one: it finds nothing and refuses.
 *
 * Null past the coming week, because a weekday word resolves to its next
 * occurrence and there is no word for the Sunday after next.
 */
export function wordsFor(
  time: TimeHelpers,
  now: Date,
  at: Date,
): { day: Day; time: string } | null {
  const clock = clockPart(time, at)
  if (clock === "") return null

  const on = datePart(time, at)
  if (on === datePart(time, now)) return { day: "today", time: clock }

  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000)
  if (on === datePart(time, tomorrow)) return { day: "tomorrow", time: clock }

  const ahead = at.getTime() - now.getTime()
  if (ahead <= 0 || ahead >= WEEK_MS) return null

  const weekday = (on.split(" ")[0] ?? "").toLowerCase()
  return DAYS.includes(weekday as Day) ? { day: weekday as Day, time: clock } : null
}
