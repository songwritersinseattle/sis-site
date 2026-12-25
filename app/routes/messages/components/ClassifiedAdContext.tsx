import type { ConversationClassifiedAdDetail } from "~/lib/messages.server";
import { Box } from "~/components/ui/Box";
import { ClassifiedAdView } from "~/components/classifieds/ClassifiedAdView";

/**
 * The classified ad a conversation is about (#205), shown above the thread
 * or the new-message composer so the member can see what they're responding
 * to (or being asked about) without leaving the page.
 */
export function ClassifiedAdContext({
  ad,
}: {
  ad: ConversationClassifiedAdDetail;
}) {
  return (
    <Box variant="secondary" className="mb-6">
      <ClassifiedAdView ad={ad} images={ad.images} headingLevel={2} linkTitle />
    </Box>
  );
}
