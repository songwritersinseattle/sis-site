import { useState, type ReactNode } from "react";
import { Button } from "~/components/ui/Button";

type Props = {
  label: string;
  plainText: string;
  html?: string;
  children: ReactNode;
};

export function CopyField({ label, plainText, html, children }: Props) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    // Some paste targets (e.g. Meetup's and Facebook's rich-text editors)
    // lose bold/link formatting if we only write plain text, so write
    // text/html too whenever we have it.
    if (html) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plainText], { type: "text/plain" }),
        }),
      ]);
    } else {
      await navigator.clipboard.writeText(plainText);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="font-semibold">{label}</span>
        <Button type="button" size="sm" onClick={handleCopy}>
          {copied ? "Copied!" : "Copy"}
        </Button>
      </div>
      {children}
    </div>
  );
}
