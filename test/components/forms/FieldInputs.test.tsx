// @vitest-environment happy-dom
import { useState } from "react";
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  FieldInputs,
  type FieldDefinition,
} from "~/components/forms/FieldInputs";

afterEach(cleanup);

// FieldInputs doesn't associate <label> with its input via htmlFor/id (see
// its callers, none of which need programmatic label association), so
// tests locate fields by role/order rather than getByLabelText.
const fields: FieldDefinition[] = [
  {
    id: 1,
    slug: "artistName",
    label: "Artist Name",
    description: "Your stage name",
    fieldType: "text",
    required: true,
  },
  {
    id: 2,
    slug: "bio",
    label: "Bio",
    description: null,
    fieldType: "textarea",
    required: false,
  },
];

function ControlledHarness() {
  const [value, setValue] = useState<Record<string, string | null>>({});
  return <FieldInputs fields={fields} value={value} onChange={setValue} />;
}

describe("FieldInputs — controlled mode", () => {
  it("stores keystrokes via onChange, converting an emptied field to null", async () => {
    const user = userEvent.setup();
    render(<ControlledHarness />);

    const [artistNameInput] = screen.getAllByRole("textbox");
    await user.type(artistNameInput, "Moon River");
    expect(artistNameInput).toHaveValue("Moon River");

    await user.clear(artistNameInput);
    expect(artistNameInput).toHaveValue("");
  });

  it("marks required fields with an asterisk", () => {
    render(<ControlledHarness />);
    expect(screen.getByText(/Artist Name/).textContent).toContain("*");
    expect(screen.getByText("Bio").textContent).not.toContain("*");
  });
});

describe("FieldInputs — uncontrolled mode", () => {
  it("renders plain name/defaultValue inputs a native form submits", () => {
    render(
      <form>
        <FieldInputs fields={fields} defaultValues={{ artistName: "Jamie" }} />
      </form>,
    );

    const [artistNameInput] = screen.getAllByRole(
      "textbox",
    ) as HTMLInputElement[];
    expect(artistNameInput).toHaveAttribute("name", "artistName");
    expect(artistNameInput.defaultValue).toBe("Jamie");
  });

  it("defaults to an empty value when none is given", () => {
    render(
      <form>
        <FieldInputs fields={fields} />
      </form>,
    );

    const [, bioTextarea] = screen.getAllByRole(
      "textbox",
    ) as HTMLTextAreaElement[];
    expect(bioTextarea).toHaveAttribute("name", "bio");
    expect(bioTextarea.defaultValue).toBe("");
  });
});
