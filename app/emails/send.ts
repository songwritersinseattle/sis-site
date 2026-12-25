import {
  sendTemplatedMail as sendBallastTemplatedMail,
  type SendTemplatedMailOptions as BallastSendTemplatedMailOptions,
} from "@ballast-js/mail/react-email";

const DEFAULT_FROM = "noreply@songwritersinseattle.com";

export type SendTemplatedMailOptions = Omit<
  BallastSendTemplatedMailOptions,
  "from"
> & { from?: string };

/** @ballast-js/mail's sendTemplatedMail, with this site's default sender. */
export function sendTemplatedMail({
  from = DEFAULT_FROM,
  ...options
}: SendTemplatedMailOptions): Promise<void> {
  return sendBallastTemplatedMail({ from, ...options });
}
