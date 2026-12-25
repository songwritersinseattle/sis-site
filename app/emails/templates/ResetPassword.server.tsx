import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { Paragraph } from "~/emails/components/Paragraph.server";

export type ResetPasswordProps = {
  url: string;
};

export function ResetPassword({ url }: ResetPasswordProps) {
  return (
    <Layout previewText="Reset your password on songwritersinseattle.com">
      <Paragraph>
        To reset your password on songwritersinseattle.com, please visit:
      </Paragraph>
      <ActionButton href={url}>Reset my password</ActionButton>
    </Layout>
  );
}
