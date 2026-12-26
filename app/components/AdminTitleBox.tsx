import { AdminFooter } from "~/components/AdminFooter";
import { CanAll } from "~/components/auth/AppAbility";
import { Box } from "~/components/ui/Box";
import { Heading2 } from "~/components/ui/Typography";

/**
 * The management box above a page or post, shown only to whoever manages that
 * kind of content. Decided in the browser: the server sends everyone the same
 * page.
 */
export function AdminTitleBox({
  type,
  title,
  adminPath,
}: {
  type: "Page" | "Post";
  title: string;
  /** The record's admin address, e.g. /admin/cms/pages/7. */
  adminPath: string;
}) {
  return (
    <CanAll action="manage" type={type}>
      <div className="mb-8">
        <Box
          footer={
            <AdminFooter
              links={[
                { to: adminPath, label: "Edit" },
                { to: `${adminPath}/history`, label: "History" },
              ]}
            />
          }
        >
          <Heading2>{title}</Heading2>
        </Box>
      </div>
    </CanAll>
  );
}
