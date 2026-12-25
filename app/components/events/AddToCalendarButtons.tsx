import { DropdownMenu } from "radix-ui";
import { CaretDownIcon } from "@radix-ui/react-icons";
import { Link } from "react-router";
import { externalLinkProps, LinkLabel } from "~/lib/external-link";

type Props = {
  googleCalendarUrl: string;
  icsUrl: string;
};

export default function AddToCalendarButtons({
  googleCalendarUrl,
  icsUrl,
}: Props) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button className="inline-flex items-center gap-1 bg-almost-black text-white rounded-full px-6 py-2 font-semibold hover:bg-gray-700 transition-colors hover:cursor-pointer">
          Add to calendar
          <CaretDownIcon aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          className="bg-white border-2 border-almost-black rounded-lg shadow-lg py-1 min-w-[260px]"
        >
          <DropdownMenu.Item asChild>
            <Link
              to={googleCalendarUrl}
              className="block px-4 py-2 outline-none hover:bg-gray-100 hover:cursor-pointer"
              {...externalLinkProps(googleCalendarUrl)}
            >
              <LinkLabel href={googleCalendarUrl}>
                Add to Google Calendar
              </LinkLabel>
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild>
            <Link
              to={icsUrl}
              download
              reloadDocument
              className="block px-4 py-2 outline-none hover:bg-gray-100 hover:cursor-pointer"
            >
              Download .ics (Apple, Outlook, etc.)
            </Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
