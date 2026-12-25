import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { Paragraph } from "~/emails/components/Paragraph.server";

export type VerifyEmailProps = {
  url: string;
};

export function VerifyEmail({ url }: VerifyEmailProps) {
  return (
    <Layout previewText="Verify your email address on songwritersinseattle.com">
      <Paragraph>
        To verify your email address on songwritersinseattle.com, please visit:
      </Paragraph>
      <ActionButton href={url}>Verify my email</ActionButton>
    </Layout>
  );
}
