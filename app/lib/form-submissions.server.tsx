import type Mail from "nodemailer/lib/mailer";
import { mailTransport } from "~/lib/mail.server";
import { sendTemplatedMail } from "~/emails/send";
import { FormSubmission } from "~/emails/templates/FormSubmission.server";

export type FormResponseField = {
  name: string;
  value: string;
};

export type SendFormSubmissionEmailOptions = {
  data: FormResponseField[];
  from: string;
  to: Mail.Options["to"];
  cc?: Mail.Options["cc"];
  formName: string;
};

export async function sendFormSubmissionEmail({
  data,
  from,
  to,
  cc,
  formName,
}: SendFormSubmissionEmailOptions) {
  await sendTemplatedMail({
    transport: mailTransport,
    from,
    to,
    cc,
    subject: `${formName} - New response submitted`,
    element: <FormSubmission formName={formName} data={data} />,
  });
}
