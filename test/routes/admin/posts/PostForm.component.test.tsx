// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { PostForm } from "~/routes/admin/posts/components/PostForm";
import type { ContentLinkers } from "~/lib/contentAdmin.server";

const values = {
  slug: "hello",
  title: "Hello",
  body: "First post.",
  published: true,
  publishedOn: "2026-03-01",
  authorUserId: "u1" as string | null,
  authorName: "Char Seawell",
  termIds: "2",
};

const terms = [
  { id: 1, kind: "category" as const, name: "News" },
  { id: 2, kind: "tag" as const, name: "tips" },
  { id: 3, kind: "tag" as const, name: "gear" },
];

const linkers: ContentLinkers = {
  pages: [{ id: 7, title: "Home" }],
  posts: [{ id: 3, title: "Spring news" }],
};

function renderForm(props: Partial<Parameters<typeof PostForm>[0]> = {}) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <PostForm
          actionName="updatePost"
          submitLabel="Save"
          initialValues={values}
          editorMode="wysiwyg"
          terms={terms}
          initialAuthor={{
            id: "u1",
            name: "Char Seawell",
            email: "char@example.com",
            image: null,
          }}
          savedSlug="hello"
          linkers={linkers}
          {...props}
        />
      ),
    },
  ]);
  render(<Stub initialEntries={["/"]} />);
}

const slugField = () => screen.findByLabelText(/^Slug/);

describe("PostForm slug warning", () => {
  it("says nothing while the slug is unchanged", async () => {
    renderForm();
    await slugField();

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("warns with the post addresses, and lists pages and posts that link to it", async () => {
    renderForm();
    const user = userEvent.setup();

    const field = await slugField();
    await user.clear(field);
    await user.type(field, "hello-again");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Changing the slug from /posts/hello to /posts/hello-again breaks every link to /posts/hello",
    );
    expect(alert).toHaveTextContent("Home (page)");
    expect(alert).toHaveTextContent("Spring news (post)");
    expect(screen.getByRole("link", { name: "Spring news" })).toHaveAttribute(
      "href",
      "/admin/cms/posts/3",
    );
  });

  it("doesn't warn on a new post", async () => {
    renderForm({
      actionName: "createPost",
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

describe("PostForm fields", () => {
  it("shows the author's name on the picker, not just an id", async () => {
    renderForm();

    expect(await screen.findByText(/char@example.com/)).toBeVisible();
    expect(
      screen.getByText("Char Seawell", { selector: "span" }),
    ).toBeVisible();
  });

  it("asks for a publish date only while the post is published", async () => {
    renderForm();
    const user = userEvent.setup();

    expect(await screen.findByLabelText(/^Publish date/)).toHaveValue(
      "2026-03-01",
    );

    await user.click(screen.getByLabelText(/^Published/));

    expect(screen.queryByLabelText(/^Publish date/)).toBeNull();
  });

  it("keeps categories and tags apart, each with only its own kind in the menu", async () => {
    renderForm();

    expect(
      (await screen.findByLabelText("Add a category")).textContent,
    ).toContain("News");
    const tags = screen.getByLabelText("Add a tag");
    expect(tags.textContent).toContain("gear");
    expect(tags.textContent).not.toContain("tips");
    expect(screen.getByRole("button", { name: "Remove tips" })).toBeVisible();
  });
});

describe("PostForm body", () => {
  it("opens in the mode it is given", async () => {
    renderForm({ editorMode: "source" });

    expect(
      await screen.findByRole("button", { name: "Back to rich text" }),
    ).toBeInTheDocument();
  });
});
