import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { WaitlistPromotion } from "~/emails/templates/WaitlistPromotion.server";

describe("WaitlistPromotion", () => {
  it("renders without a charge line when chargeLine is null", async () => {
    const { html, text } = await renderEmail(
      <WaitlistPromotion
        attendeeName="Jamie"
        eventTitle="Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
        chargeLine={null}
      />,
    );

    expect(html).toContain("<html");
    expect(text).toContain("Jamie");
    expect(text).toContain("now confirmed for: Open Mic Night");
    expect(text).not.toContain("charged your card");
  });

  it("includes the charge line when given", async () => {
    const { text } = await renderEmail(
      <WaitlistPromotion
        attendeeName="Jamie"
        eventTitle="Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
        chargeLine="We charged your card on file $10.00 to hold your spot."
      />,
    );

    expect(text).toContain(
      "We charged your card on file $10.00 to hold your spot.",
    );
  });
});
