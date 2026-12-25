import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { NewEventAnnouncement } from "~/emails/templates/NewEventAnnouncement.server";

describe("NewEventAnnouncement", () => {
  it("renders location, hosts, and a description excerpt when given", async () => {
    const { html, text } = await renderEmail(
      <NewEventAnnouncement
        memberName="Jamie"
        eventTitle="Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
        locationName="The Blue Moon Tavern"
        hostNames={["Jordan Host", "Alex Cohost"]}
        descriptionExcerpt="Come sing your heart out at our monthly open mic."
        imageUrl={null}
        ctaUrl="https://www.songwritersinseattle.com/events/42"
      />,
    );

    expect(html).toContain("<html");
    expect(html).toContain("https://www.songwritersinseattle.com/events/42");
    expect(text).toContain("Jamie");
    expect(text).toContain("Open Mic Night");
    expect(text).toContain("Friday, January 1, 2027 at 7:00 PM");
    expect(text).toContain("The Blue Moon Tavern");
    expect(text).toContain("Hosts: Jordan Host, Alex Cohost");
    expect(text).toContain("Come sing your heart out at our monthly open mic.");
  });

  it("labels a single host as 'Host', not 'Hosts'", async () => {
    const { text } = await renderEmail(
      <NewEventAnnouncement
        memberName="Jamie"
        eventTitle="Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
        locationName={null}
        hostNames={["Jordan Host"]}
        descriptionExcerpt={null}
        imageUrl={null}
        ctaUrl="https://www.songwritersinseattle.com/events/42"
      />,
    );

    expect(text).toContain("Host: Jordan Host");
    expect(text).not.toContain("Hosts:");
  });

  it("omits location, hosts, and description lines when none are given", async () => {
    const { text } = await renderEmail(
      <NewEventAnnouncement
        memberName="Jamie"
        eventTitle="Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
        locationName={null}
        hostNames={[]}
        descriptionExcerpt={null}
        imageUrl={null}
        ctaUrl="https://www.songwritersinseattle.com/events/42"
      />,
    );

    expect(text).not.toContain("Location:");
    expect(text).not.toContain("Host");
  });

  it("includes the event's banner image when given (#264)", async () => {
    const { html } = await renderEmail(
      <NewEventAnnouncement
        memberName="Jamie"
        eventTitle="Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
        locationName={null}
        hostNames={[]}
        descriptionExcerpt={null}
        imageUrl="https://uploads.example.com/banner.jpg"
        ctaUrl="https://www.songwritersinseattle.com/events/42"
      />,
    );

    expect(html).toContain("https://uploads.example.com/banner.jpg");
  });

  it("omits the banner image entirely when there isn't one (#264)", async () => {
    const { html } = await renderEmail(
      <NewEventAnnouncement
        memberName="Jamie"
        eventTitle="Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
        locationName={null}
        hostNames={[]}
        descriptionExcerpt={null}
        imageUrl={null}
        ctaUrl="https://www.songwritersinseattle.com/events/42"
      />,
    );

    // The Layout wrapper always renders the SiS logo <img> — only that one
    // should be present when there's no banner image.
    expect(html.match(/<img/g)).toHaveLength(1);
  });
});
