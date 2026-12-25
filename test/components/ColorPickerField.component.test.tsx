// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useAppForm } from "~/lib/form-contexts";

function TestForm({ color }: { color: string | null }) {
  const form = useAppForm({
    defaultValues: { color },
    onSubmit: () => {},
  });

  return (
    <form.AppForm>
      <form.Form>
        <form.AppField
          name="color"
          children={(field) => <field.ColorPickerField label="Color" />}
        />
      </form.Form>
    </form.AppForm>
  );
}

const textInput = () => screen.getByLabelText<HTMLInputElement>("Color");
const picker = () => screen.getByLabelText<HTMLInputElement>("Color picker");

describe("ColorPickerField", () => {
  it("writes the picked color to the text input", () => {
    render(<TestForm color={null} />);

    fireEvent.input(picker(), { target: { value: "#336699" } });

    expect(textInput().value).toBe("#336699");
  });

  it("shows a named CSS color in the picker as hex", () => {
    render(<TestForm color="rebeccapurple" />);

    expect(picker().value).toBe("#663399");
    expect(textInput().value).toBe("rebeccapurple");
  });

  it("clears the color", async () => {
    const user = userEvent.setup();
    render(<TestForm color="#336699" />);

    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(textInput().value).toBe("");
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });
});
