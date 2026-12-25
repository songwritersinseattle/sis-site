import { useId, type ComponentProps, type ReactNode } from "react";
import { Switch as RadixSwitch } from "radix-ui";
import clsx from "clsx";

type SwitchProps = ComponentProps<typeof RadixSwitch.Root> & {
  label?: ReactNode;
};

export function Switch({ label, id, className, ...props }: SwitchProps) {
  const generatedId = useId();
  const switchId = id ?? generatedId;

  const control = (
    <RadixSwitch.Root
      id={switchId}
      {...props}
      className={clsx(
        "w-11 h-6 shrink-0 rounded-full border-2 border-black bg-white transition-colors",
        "data-[state=checked]:bg-sis-red",
        "disabled:opacity-50 disabled:cursor-not-allowed",
        className,
      )}
    >
      <RadixSwitch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-black transition-transform data-[state=checked]:translate-x-[22px] data-[state=checked]:bg-white" />
    </RadixSwitch.Root>
  );

  if (!label) {
    return control;
  }

  return (
    <label
      htmlFor={switchId}
      className="inline-flex items-center gap-2 cursor-pointer"
    >
      {control}
      {label}
    </label>
  );
}
