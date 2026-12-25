import { createMailTransport } from "@ballast-js/mail";
import { sesDelivery } from "@ballast-js/mail/ses";
import type { Transporter } from "nodemailer";
import { env } from "~/lib/env";

// Local dev sets SMTP_URL to a local SMTP catcher so nothing leaves the
// machine; deployed stages send through SES. Staging redirects every message
// to EMAIL_OVERRIDE_RECIPIENT. The configuration set, if any, attaches an SES
// configuration set (see sis-infra's ses.tf for one with click tracking off,
// added after SES's link rewriter broke an email-change confirmation link).
export const mailTransport: Transporter = createMailTransport({
  smtpUrl: env.SMTP_URL,
  delivery: sesDelivery({
    region: env.AWS_REGION,
    configurationSetName: env.SES_CONFIGURATION_SET_NAME,
  }),
  overrideRecipient: env.EMAIL_OVERRIDE_RECIPIENT,
});
