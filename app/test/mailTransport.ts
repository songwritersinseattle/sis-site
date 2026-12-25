import { vi } from "vitest";
import type { SendMailOptions, SentMessageInfo } from "nodemailer";

/** What a transport resolves `sendMail()` with, minus anything a test cares about. */
export const SENT_MESSAGE_INFO: SentMessageInfo = {
  envelope: { from: false, to: [] },
  messageId: "<test@example.test>",
};

/**
 * A stand-in for `transporter.sendMail` that resolves like a real transport,
 * so it satisfies `Pick<Transporter, "sendMail">` (nodemailer 10 types the
 * result, which a bare `async () => ({})` or `Promise<void>` no longer fits).
 */
export function mockSendMail() {
  return vi.fn<(mail: SendMailOptions) => Promise<SentMessageInfo>>(
    async () => SENT_MESSAGE_INFO,
  );
}
