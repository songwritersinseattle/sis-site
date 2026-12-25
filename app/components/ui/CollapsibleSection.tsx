import { useState } from "react";
import { Collapsible } from "radix-ui";
import type { ReactNode } from "react";

type Props = {
  title: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
};

export function CollapsibleSection({
  title,
  children,
  defaultOpen = false,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Collapsible.Root open={open} onOpenChange={setOpen}>
      <Collapsible.Trigger className="flex items-center gap-2 w-full text-left font-bold hover:underline cursor-pointer">
        <span
          className="text-sm transition-transform duration-200"
          aria-hidden
          style={{ display: "inline-block", rotate: open ? "90deg" : "0deg" }}
        >
          ▶
        </span>
        {title}
      </Collapsible.Trigger>
      <Collapsible.Content className="mt-2">{children}</Collapsible.Content>
    </Collapsible.Root>
  );
}
