import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { Paragraph } from "~/emails/components/Paragraph.server";

export type ExistingAccountProps = {
  signInUrl: string;
  resetPasswordUrl: string;
};

export function ExistingAccount({
  signInUrl,
  resetPasswordUrl,
}: ExistingAccountProps) {
  return (
    <Layout previewText="You already have an account on songwritersinseattle.com">
      <Paragraph>
        Someone — hopefully you — tried to create an account on
        songwritersinseattle.com with this email address, but there&rsquo;s
        already an account for it. If that was you, you can log in:
      </Paragraph>
      <ActionButton href={signInUrl}>Log in</ActionButton>
      <Paragraph>
        If you&rsquo;ve never set a password, or you&rsquo;ve forgotten it, you
        can set a new one:
      </Paragraph>
      <ActionButton href={resetPasswordUrl}>
        Set or reset my password
      </ActionButton>
      <Paragraph>
        If this wasn&rsquo;t you, you can ignore this email — nothing about your
        account has changed.
      </Paragraph>
    </Layout>
  );
}
