// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { OptionalFieldGroup } from "~/components/SeriesAdmin/OptionalFieldGroup";

describe("OptionalFieldGroup", () => {
  it("hides the fields behind an Add button when empty and there's no series default", async () => {
    const user = userEvent.setup();
    render(
      <OptionalFieldGroup
        title="Location"
        noun="location"
        hasValue={false}
        onClear={vi.fn<() => void>()}
      >
        <input aria-label="Location" />
      </OptionalFieldGroup>,
    );

    expect(screen.queryByLabelText("Location")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add location" }));
    expect(screen.getByLabelText("Location")).toBeInTheDocument();
  });

  it("shows the series default and an Override button when one exists", async () => {
    const user = userEvent.setup();
    render(
      <OptionalFieldGroup
        title="Location"
        noun="location"
        hasValue={false}
        seriesDefault={<p>Couth Buzzard Books</p>}
        onClear={vi.fn<() => void>()}
      >
        <input aria-label="Location" />
      </OptionalFieldGroup>,
    );

    expect(screen.getByText("Couth Buzzard Books")).toBeInTheDocument();
    expect(screen.queryByLabelText("Location")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Override location" }));
    expect(screen.getByLabelText("Location")).toBeInTheDocument();
  });

  it("shows the fields straight away when they already have a value", () => {
    render(
      <OptionalFieldGroup
        title="Location"
        noun="location"
        hasValue
        onClear={vi.fn<() => void>()}
      >
        <input aria-label="Location" />
      </OptionalFieldGroup>,
    );

    expect(screen.getByLabelText("Location")).toBeInTheDocument();
  });

  it("clears the fields and collapses again when backing out of an override", async () => {
    const user = userEvent.setup();
    const onClear = vi.fn<() => void>();
    render(
      <OptionalFieldGroup
        title="Location"
        noun="location"
        hasValue={false}
        seriesDefault={<p>Couth Buzzard Books</p>}
        onClear={onClear}
      >
        <input aria-label="Location" />
      </OptionalFieldGroup>,
    );

    await user.click(screen.getByRole("button", { name: "Override location" }));
    await user.click(
      screen.getByRole("button", { name: "Use the series' location" }),
    );

    expect(onClear).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText("Location")).toBeNull();
    expect(screen.getByText("Couth Buzzard Books")).toBeInTheDocument();
  });

  it("has a heading above the button while collapsed", () => {
    render(
      <OptionalFieldGroup
        title="Location"
        noun="location"
        hasValue={false}
        onClear={vi.fn<() => void>()}
      >
        <input aria-label="Location" />
      </OptionalFieldGroup>,
    );

    expect(
      screen.getByRole("heading", { name: "Location" }),
    ).toBeInTheDocument();
  });

  it("calls onExpand when opened so the caller can pre-fill the series default", async () => {
    const user = userEvent.setup();
    const onExpand = vi.fn<() => void>();
    render(
      <OptionalFieldGroup
        title="Location"
        noun="location"
        hasValue={false}
        seriesDefault={<p>Couth Buzzard Books</p>}
        onExpand={onExpand}
        onClear={vi.fn<() => void>()}
      >
        <input aria-label="Location" />
      </OptionalFieldGroup>,
    );

    await user.click(screen.getByRole("button", { name: "Override location" }));

    expect(onExpand).toHaveBeenCalledOnce();
  });
});
