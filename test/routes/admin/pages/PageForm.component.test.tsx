// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { PageForm } from "~/routes/admin/pages/components/PageForm";
import type { ContentLinkers } from "~/lib/contentAdmin.server";

const values = {
  slug: "about",
  title: "About us",
  body: "We sing.",
  published: true,
  showTableOfContents: false,
};

const linkers: ContentLinkers = {
  pages: [{ id: 7, title: "Home" }],
  posts: [{ id: 3, title: "Spring news" }],
};

function renderForm(props: Partial<Parameters<typeof PageForm>[0]> = {}) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <PageForm
          actionName="updatePage"
          submitLabel="Save"
          initialValues={values}
          editorMode="wysiwyg"
          savedSlug="about"
          linkers={linkers}
          {...props}
        />
      ),
    },
  ]);
  render(<Stub initialEntries={["/"]} />);
}

const slugField = () => screen.findByLabelText(/^Slug/);

describe("PageForm slug warning", () => {
  it("says nothing while the slug is unchanged", async () => {
    renderForm();
    await slugField();

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("warns, and lists what links to the old address, once the slug changes", async () => {
    renderForm();
    const user = userEvent.setup();

    const field = await slugField();
    await user.clear(field);
    await user.type(field, "about-us");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Changing the slug from /about to /about-us breaks every link to /about",
    );
    expect(alert).toHaveTextContent("Menu entries follow the page");
    expect(alert).toHaveTextContent("Home (page)");
    expect(alert).toHaveTextContent("Spring news (post)");
  });

  it("warns without a list when nothing on the site links to it", async () => {
    renderForm({ linkers: { pages: [], posts: [] } });
    const user = userEvent.setup();

    const field = await slugField();
    await user.type(field, "-2");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("breaks every link to /about");
    expect(alert).not.toHaveTextContent("would need updating");
  });

  it("goes away when the slug is put back", async () => {
    renderForm();
    const user = userEvent.setup();

    const field = await slugField();
    await user.type(field, "x");
    await screen.findByRole("alert");
    await user.clear(field);
    await user.type(field, "about");

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("doesn't warn on a new page, which has no address to break", async () => {
    renderForm({
      actionName: "createPage",
      submitLabel: "Create",
      savedSlug: undefined,
      linkers: undefined,
      initialValues: { ...values, slug: "" },
    });
    const user = userEvent.setup();

    await user.type(await slugField(), "fresh");

    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("PageForm body", () => {
  it("opens in the mode it is given: source", async () => {
    renderForm({ editorMode: "source" });

    // In source mode the toggle offers the way back to rich text.
    expect(
      await screen.findByRole("button", { name: "Back to rich text" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Edit Markdown source" }),
    ).toBeNull();
  });

  it("opens in the mode it is given: rich text", async () => {
    renderForm({ editorMode: "wysiwyg" });

    expect(
      await screen.findByRole("button", { name: "Edit Markdown source" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Back to rich text" }),
    ).toBeNull();
  });
});
