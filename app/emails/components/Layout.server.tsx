import {
  Body,
  Container,
  Head,
  Hr,
  Html,
  Img,
  Preview,
  Section,
  Tailwind,
  Text,
} from "@react-email/components";
import type { ReactNode } from "react";
import { emailTheme } from "~/emails/theme";

export type LayoutProps = {
  previewText: string;
  children: ReactNode;
};

export function Layout({ previewText, children }: LayoutProps) {
  return (
    <Html>
      <Head />
      <Preview>{previewText}</Preview>
      <Tailwind config={emailTheme}>
        <Body className="bg-light-grey font-sans-serif">
          <Container className="mx-auto my-8 max-w-[480px] border-2 border-solid border-almost-black bg-white px-8 py-6">
            <Img
              src="https://www.songwritersinseattle.com/brand/logo-orange.png"
              width="120"
              alt="Songwriters in Seattle"
              className="mx-auto mb-4"
            />
            <Section>{children}</Section>
            <Hr className="my-6 border-almost-black" />
            <Text className="text-center text-xs text-almost-black">
              Songwriters in Seattle
              <br />
              <a
                href="https://www.songwritersinseattle.com"
                className="text-sis-red"
              >
                songwritersinseattle.com
              </a>
            </Text>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}
