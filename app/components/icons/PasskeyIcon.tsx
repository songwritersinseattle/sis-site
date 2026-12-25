import type { ComponentProps } from "react";
import { LockClosedIcon } from "@radix-ui/react-icons";

export function PasskeyIcon(props: ComponentProps<typeof LockClosedIcon>) {
  return <LockClosedIcon width={18} height={18} {...props} />;
}
