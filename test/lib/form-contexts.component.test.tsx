// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { formOptions } from "@tanstack/react-form";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useAppForm } from "~/lib/form-contexts";

const testFormOptions = formOptions({
  defaultValues: {
    venue: "",
    amenities: [] as string[],
  },
});

function TestForm() {
  const form = useAppForm({
    ...testFormOptions,
    onSubmit: () => {},
  });

  return (
    <form.AppForm>
      <form.Form method="post">
        <form.AppField
          name="venue"
          children={(field) => (
            <field.RadioGroupField
              label="Venue"
              options={[
                { value: "a", label: "Couth Buzzard" },
                { value: "b", label: "Peace of Mind Brewing" },
              ]}
            />
          )}
        />
        <form.AppField
          name="amenities"
          children={(field) => (
            <field.CheckboxGroupField
              label="Amenities"
              options={[
                { value: "parking", label: "Parking" },
                { value: "wifi", label: "WiFi" },
              ]}
            />
          )}
        />
      </form.Form>
    </form.AppForm>
  );
}

describe("RadioGroupField / CheckboxGroupField", () => {
  it("selects a radio option without throwing", async () => {
    const user = userEvent.setup();
    render(<TestForm />);

    const option = screen.getByLabelText("Couth Buzzard");
    await user.click(option);

    expect(option).toBeChecked();
  });

  it("toggles a checkbox option without throwing", async () => {
    const user = userEvent.setup();
    render(<TestForm />);

    const option = screen.getByLabelText("WiFi");
    await user.click(option);

    expect(option).toBeChecked();
  });

  it("groups options under a <fieldset>/<legend>, not a <label>", () => {
    render(<TestForm />);

    const fieldset = screen.getByRole("group", { name: "Venue" });
    expect(fieldset.tagName).toBe("FIELDSET");
  });
});
