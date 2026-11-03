// Reading a list out of the Spec, for the tests whose subject is what the
// Spec promises.
//
// Here rather than in one test file, because two tests now read rules out
// of `docs/Spec.md` and a second copy of this reader is a second thing to
// keep in step. The point of reading is that a Spec edit fails a test
// instead of quietly leaving the code behind, and two readers that drift
// apart would take that away again.
import { readFileSync } from "node:fs"
import { join } from "node:path"

const spec = readFileSync(join(import.meta.dir, "..", "..", "..", "..", "docs", "Spec.md"), "utf8")

/** The text of one Spec rule, up to wherever the next one starts. */
export function rule(id: string): string {
  const start = spec.indexOf(`**${id}.**`)
  if (start === -1) throw new Error(`no such Spec rule: ${id}`)
  const after = spec.slice(start + id.length + 7)
  const end = after.search(/\n\*\*[A-Z]+-\d+\.\*\*|\n---/)
  return end === -1 ? after : after.slice(0, end)
}
