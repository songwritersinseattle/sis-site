import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { WaitlistPromotionPaymentNeeded } from "~/emails/templates/WaitlistPromotionPaymentNeeded.server";

describe("WaitlistPromotionPaymentNeeded", () => {
  it("renders both html and text with the expiry window and event link", async () => {
    const { html, text } = await renderEmail(
      <WaitlistPromotionPaymentNeeded
        attendeeName="Jamie"
        eventTitle="Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
        hoursUntilExpiry={24}
        eventUrl="https://www.songwritersinseattle.com/events/42"
      />,
    );

    expect(html).toContain("<html");
    expect(html).toContain("https://www.songwritersinseattle.com/events/42");

    expect(text).toContain("Jamie");
    expect(text).toContain("Open Mic Night");
    expect(text).toContain("24");
    expect(text).toContain("https://www.songwritersinseattle.com/events/42");
  });
});
