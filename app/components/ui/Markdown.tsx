import clsx from "clsx";
import { renderMarkdown } from "~/lib/markdown";

export function Markdown({
  content,
  className,
  breaks,
  openLinksInNewTab,
}: {
  content: string;
  className?: string;
  breaks?: boolean;
  openLinksInNewTab?: boolean;
}) {
  return (
    <div
      className={clsx("prose max-w-none", className)}
      dangerouslySetInnerHTML={{
        __html: renderMarkdown(content, { breaks, openLinksInNewTab }),
      }}
    />
  );
}
