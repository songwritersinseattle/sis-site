import { createMailTransport, testAdapter } from "@ballast-js/mail";
import type { SendMailOptions } from "nodemailer";

const delivery = testAdapter();

/**
 * Stands in for ~/lib/mail.server in tests (aliased in vitest.config.ts):
 * nothing is sent, and each message is kept in `sentMail`, emptied before each
 * test (see vitest.setup.ts).
 */
export const mailTransport = createMailTransport({ delivery });
export const sentMail: SendMailOptions[] = delivery.sent;

export const resetMail = () => {
  sentMail.length = 0;
};

/** "address: subject" for each message sent, in order. */
export const sentSubjects = () =>
  sentMail.map((mail) => `${String(mail.to)}: ${mail.subject}`);

/** A message's plain-text body on one line, however it was wrapped. */
export const textOf = (mail: SendMailOptions) =>
  String(mail.text).replace(/\s+/g, " ");

/** The messages whose subject starts with `subject`, to `address` if given. */
export const sentAbout = (subject: string, address?: string) =>
  sentMail.filter(
    (mail) =>
      mail.subject?.startsWith(subject) &&
      (address === undefined || mail.to === address),
  );
