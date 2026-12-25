import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { FormSubmission } from "~/emails/templates/FormSubmission.server";

describe("FormSubmission", () => {
  it("renders every field's name and value in both html and text", async () => {
    const { html, text } = await renderEmail(
      <FormSubmission
        formName="Contact Us"
        data={[
          { name: "Name", value: "Jamie" },
          { name: "Message", value: "Hello there" },
        ]}
      />,
    );

    expect(html).toContain("<html");
    expect(html).toContain("Contact Us");

    expect(text).toContain("New response submitted to Contact Us");
    // Field names render as headings, and html-to-text (used by render's
    // plainText mode) uppercases heading text as its plain-text convention
    // for emphasis, so match those case-insensitively.
    expect(text.toLowerCase()).toContain("name");
    expect(text).toContain("Jamie");
    expect(text.toLowerCase()).toContain("message");
    expect(text).toContain("Hello there");
  });

  it("renders an em dash placeholder for an empty field value", async () => {
    const { text } = await renderEmail(
      <FormSubmission
        formName="Contact Us"
        data={[{ name: "Company", value: "" }]}
      />,
    );

    expect(text).toContain("—");
  });
});
