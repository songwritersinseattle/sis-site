import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { Paragraph } from "~/emails/components/Paragraph.server";

export type ChangeEmailConfirmationProps = {
  oldEmail: string;
  newEmail: string;
  url: string;
};

export function ChangeEmailConfirmation({
  oldEmail,
  newEmail,
  url,
}: ChangeEmailConfirmationProps) {
  return (
    <Layout previewText="Confirm your email change on songwritersinseattle.com">
      <Paragraph>
        A request was made to change the email address on your
        songwritersinseattle.com account from {oldEmail} to {newEmail}.
      </Paragraph>
      <Paragraph>If you made this request, confirm it by visiting:</Paragraph>
      <ActionButton href={url}>Confirm email change</ActionButton>
      <Paragraph>
        If you didn't request this change, you can ignore this email — your
        address will not be changed.
      </Paragraph>
    </Layout>
  );
}
