// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { NavigationItemForm } from "~/routes/admin/navigation/components/NavigationItemForm";
import { navigationItemFormOptions } from "~/routes/admin/navigation/navigationItemForm";

const pages = [
  { id: 1, title: "About", published: true },
  { id: 2, title: "Secret", published: false },
];

function renderForm(
  props: Partial<Parameters<typeof NavigationItemForm>[0]> = {},
  values: Partial<typeof navigationItemFormOptions.defaultValues> = {},
) {
  const initialValues = {
    ...navigationItemFormOptions.defaultValues,
    ...values,
  };
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <NavigationItemForm
          actionName="createItem"
          submitLabel="Add"
          initialValues={initialValues}
          pages={pages}
          {...props}
        />
      ),
    },
  ]);
  render(<Stub initialEntries={["/"]} />);
}

const optionLabels = (label: RegExp) =>
  Array.from(
    (screen.getByLabelText(label) as HTMLSelectElement).options,
    (o) => o.textContent,
  );

describe("NavigationItemForm", () => {
  it("offers links and submenus at the top level", async () => {
    renderForm();
    expect(optionLabels(/^Kind/)).toEqual(["Link", "Submenu"]);
  });

  it("offers headings and dividers inside a submenu", async () => {
    renderForm({}, { parentId: "5" });
    expect(optionLabels(/^Kind/)).toEqual(["Link", "Heading", "Divider"]);
  });

  it("shows a page picker for a link to a page, marking drafts", async () => {
    renderForm();

    expect(optionLabels(/^Page/)).toEqual([
      "Choose a page…",
      "About",
      "Secret (not published)",
    ]);
    expect(screen.queryByLabelText(/Path or address/)).toBeNull();
    expect(screen.getByLabelText(/^Icon/)).toBeTruthy();
  });

  it("shows an address field instead when the link goes to an address", async () => {
    renderForm();
    const user = userEvent.setup();

    await user.selectOptions(screen.getByLabelText(/^Goes to/), "path");

    expect(await screen.findByLabelText(/Path or address/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Page/)).toBeNull();
  });

  it("shows only what a submenu, heading and divider have", async () => {
    renderForm({}, { parentId: "5" });
    const user = userEvent.setup();

    await user.selectOptions(screen.getByLabelText(/^Kind/), "heading");
    expect(await screen.findByLabelText(/^Label/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Shown to/)).toBeNull();
    expect(screen.queryByLabelText(/^Icon/)).toBeNull();

    await user.selectOptions(screen.getByLabelText(/^Kind/), "divider");
    expect(screen.queryByLabelText(/^Label/)).toBeNull();
    expect(screen.queryByLabelText(/^Goes to/)).toBeNull();
  });

  it("shows who sees a submenu but no icon or highlight", async () => {
    renderForm({}, { kind: "submenu" });

    expect(screen.getByLabelText(/^Shown to/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Icon/)).toBeNull();
    expect(screen.queryByLabelText(/Highlight it/)).toBeNull();
  });

  it("shows the kind as text when editing, and lets a link pick its submenu", async () => {
    renderForm(
      {
        actionName: "updateItem",
        submitLabel: "Save",
        submenus: [{ id: 5, label: "Resources" }],
      },
      { target: "path", path: "/events", label: "Events" },
    );

    expect(screen.queryByLabelText(/^Kind/)).toBeNull();
    expect(screen.getByText("Link")).toBeTruthy();
    expect(optionLabels(/^In/)).toEqual([
      "The top level of the menu",
      "Resources",
    ]);
  });

  it("doesn't offer a place to move a heading", async () => {
    renderForm(
      { actionName: "updateItem", submitLabel: "Save" },
      { kind: "heading", label: "Group", parentId: "5" },
    );

    expect(screen.queryByLabelText(/^In/)).toBeNull();
  });
});
