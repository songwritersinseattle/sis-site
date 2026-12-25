import { DropdownMenu } from "radix-ui";
import { CaretDownIcon } from "@radix-ui/react-icons";
import { Link } from "react-router";
import clsx from "clsx";

export type ActionMenuItem =
  | { label: string; to: string; onSelect?: undefined; destructive?: boolean }
  | {
      label: string;
      onSelect: () => void;
      to?: undefined;
      destructive?: boolean;
    };

const ITEM_CLASSNAME =
  "block w-full text-left px-4 py-2 text-sm outline-none cursor-pointer data-[highlighted]:bg-gray-100";

/**
 * A compact "Actions ▾" menu for a table row: each action is a menu item,
 * either a link (`to`) or a callback (`onSelect`). Destructive items sit below
 * a divider, in red. `label` names the menu for assistive tech, e.g.
 * "Actions for Songwriter Meetup".
 */
export function ActionMenu({
  label,
  items,
}: {
  label: string;
  items: ActionMenuItem[];
}) {
  const safe = items.filter((item) => !item.destructive);
  const destructive = items.filter((item) => item.destructive);

  function renderItem(item: ActionMenuItem) {
    const className = clsx(ITEM_CLASSNAME, item.destructive && "text-red-600");
    return (
      <DropdownMenu.Item
        key={item.label}
        asChild={item.to !== undefined}
        className={item.to === undefined ? className : undefined}
        onSelect={item.onSelect}
      >
        {item.to !== undefined ? (
          <Link to={item.to} className={className}>
            {item.label}
          </Link>
        ) : (
          item.label
        )}
      </DropdownMenu.Item>
    );
  }

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          className="inline-flex items-center gap-1 border-2 border-almost-black rounded-full px-3 py-1 text-sm font-semibold hover:bg-almost-black hover:text-white cursor-pointer"
        >
          Actions
          <CaretDownIcon aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="bg-white border-2 border-almost-black rounded-lg shadow-lg py-1 min-w-[180px] z-50"
        >
          {safe.map(renderItem)}
          {safe.length > 0 && destructive.length > 0 && (
            <DropdownMenu.Separator className="my-1 h-px bg-gray-300" />
          )}
          {destructive.map(renderItem)}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
