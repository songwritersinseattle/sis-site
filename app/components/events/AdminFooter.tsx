import { ButtonLink } from "~/components/ui/Button";

/** The row of management buttons along the bottom of an event or series box. */
export function AdminFooter({
  links,
}: {
  links: { to: string; label: string; newTab?: boolean }[];
}) {
  return (
    <div className="p-2 bg-sis-red flex justify-end gap-2">
      {links.map((link) => (
        <ButtonLink
          key={link.to}
          to={link.to}
          size="sm"
          variant="gold"
          {...(link.newTab && {
            target: "_blank",
            rel: "noopener noreferrer",
          })}
        >
          {link.label}
        </ButtonLink>
      ))}
    </div>
  );
}
