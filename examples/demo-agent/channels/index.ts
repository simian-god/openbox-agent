// One Sender over two channels.
//
// Customers are on WhatsApp and the salon owner is on the terminal, and
// the core takes a single `sender`. It calls `capabilities(channel)` and
// hands `send` an Outbound that names its own channel, so the dispatch
// belongs here rather than inside either channel file.
//
// Without this, an operator alert addressed to `terminal:owner` would be
// posted to the WhatsApp Cloud API as a phone number called "owner", and
// the failure would read as a Meta error rather than as the wiring
// mistake it is.
import type { Agent, Outbound, SendResult, Sender, SenderCapabilities } from "openbox-agent"
import terminal from "./terminal.ts"
import whatsapp from "./whatsapp.ts"

const byChannel: Record<string, Sender> = {
  whatsapp: whatsapp.sender,
  terminal: terminal.sender,
}

const sender: Sender = {
  capabilities(channel: string): SenderCapabilities {
    const one = byChannel[channel]
    if (one !== undefined) return one.capabilities(channel)

    // An unknown channel gets the most cautious answer there is, so
    // nothing is attempted on a channel nobody wired up: no buttons, no
    // files, no templates, and sends that cannot be assumed idempotent.
    return { buttons: false, files: false, templates: false, idempotentSends: false }
  },

  async send(out: Outbound): Promise<SendResult> {
    const one = byChannel[out.channel]
    if (one === undefined) {
      // Not retryable: waiting will not add a channel. SEND-2 leaves it
      // alone and the error says what is actually wrong.
      return {
        status: "rejected",
        retryable: false,
        error: `no glue for channel "${out.channel}". This agent sends on: ${Object.keys(byChannel).join(", ")}`,
      }
    }
    return one.send(out)
  },
}

export default {
  sender,
  // WhatsApp is the line this process sits on. The terminal is for
  // `openbox chat`, which builds its own channel and does not come
  // through here.
  serve: (agent: Agent): Promise<void> => whatsapp.serve(agent),
}
