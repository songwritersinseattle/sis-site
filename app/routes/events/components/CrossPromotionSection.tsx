import { Tabs } from "radix-ui";
import { Box } from "~/components/ui/Box";
import { TabTrigger } from "~/components/ui/TabTrigger";
import { Heading2 } from "~/components/ui/Typography";
import { MeetupCrossPostSection } from "./MeetupCrossPostSection";
import { FacebookCrossPostSection } from "./FacebookCrossPostSection";

type Props = {
  title: string;
  description: string | null;
  eventUrl: string;
};

export function CrossPromotionSection({ title, description, eventUrl }: Props) {
  return (
    <section>
      <Heading2 className="mb-4">Cross-promotion</Heading2>
      <Box>
        <Tabs.Root defaultValue="meetup">
          <Tabs.List className="flex gap-0 border-b-2 border-black mb-4">
            <TabTrigger value="meetup">Meetup</TabTrigger>
            <TabTrigger value="facebook">Facebook</TabTrigger>
          </Tabs.List>
          <Tabs.Content value="meetup">
            <MeetupCrossPostSection
              title={title}
              description={description}
              eventUrl={eventUrl}
            />
          </Tabs.Content>
          <Tabs.Content value="facebook">
            <FacebookCrossPostSection
              title={title}
              description={description}
              eventUrl={eventUrl}
            />
          </Tabs.Content>
        </Tabs.Root>
      </Box>
    </section>
  );
}
