// @vitest-environment happy-dom
import { fakeDirectUploads } from "@ballast-js/attachments/client/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { DOMSerializer } from "prosemirror-model";
import { describe, expect, it, vi } from "vitest";
import { markdownEditorSchema } from "~/lib/markdownEditorSchema";
import { PageForm } from "~/routes/admin/pages/components/PageForm";

const saved = vi.fn<() => null>(() => null);

// The editor needs a form around it; the page form is the one the CMS uses.
const IFRAME =
  '<iframe src="https://www.reverbnation.com/widget" width="100%"></iframe>';

function renderEditor(body: string) {
  const Stub = createRoutesStub([
    {
      path: "/",
      action: saved,
      Component: () => (
        <PageForm
          actionName="updatePage"
          submitLabel="Save"
          initialValues={{
            slug: "music",
            title: "Music",
            body,
            published: true,
            showTableOfContents: false,
          }}
          editorMode="wysiwyg"
          savedSlug="music"
          linkers={{ pages: [], posts: [] }}
        />
      ),
    },
  ]);
  render(<Stub initialEntries={["/"]} />);
}

describe("MarkdownEditorField rich text", () => {
  it("shows a table as a table, with its headers", async () => {
    renderEditor("| Month | Goals |\n| --- | --- |\n| July | Launch |\n");

    const table = await screen.findByRole("table");
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual(["Month", "Goals"]);
    expect(within(table).getByText("Launch")).toBeTruthy();
  });

  it("shows raw HTML as labelled text, never as markup", async () => {
    renderEditor(`Listen:\n\n${IFRAME}\n\nAfter.`);

    expect(
      await screen.findByText("HTML (edit in Markdown source)"),
    ).toBeTruthy();
    expect(screen.getByText(IFRAME)).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
    expect(document.querySelector("script")).toBeNull();
  });

  it("shows a relative image from where the page serves it", async () => {
    renderEditor(
      "[![Todd](images/todd_200w.jpg)](/wp-content/uploads/todd_200w.jpg)",
    );

    const image = await screen.findByRole("img", { name: "Todd" });
    expect(image.getAttribute("src")).toBe("/images/todd_200w.jpg");
  });

  it("uploads an image into the body without saving the page", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        Response.json({ url: "https://bucket.example/uploads/a.jpg" }),
      );
    // Made after the spy, which answers the requests that aren't the upload's.
    const uploads = fakeDirectUploads();
    const user = userEvent.setup();
    renderEditor("Hello");

    await user.click(await screen.findByTitle("Upload an image"));
    const file = new File(["x"], "a.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText("Image file"), file);
    await user.type(screen.getByLabelText("Description (alt text)"), "Todd");
    await user.click(screen.getByRole("button", { name: "Insert" }));

    const image = await screen.findByRole("img", { name: "Todd" });
    expect(image.getAttribute("src")).toBe(
      "https://bucket.example/uploads/a.jpg",
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(uploads.files).toEqual([file]);
    expect(saved).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("uploads a file and links to it without saving the page", async () => {
    saved.mockClear();
    const url = "https://bucket.example/uploads/a.pdf";
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ url }));
    // Made after the spy, which answers the requests that aren't the upload's
    // first: that one and the attach share an endpoint.
    const realFetch = globalThis.fetch;
    const uploads = fakeDirectUploads({ endpoint: "/api/content-files" });
    const startUpload = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(init?.body).includes("blobId")
        ? realFetch(input, init)
        : startUpload(input, init),
    );
    const user = userEvent.setup();
    renderEditor("Hello");

    await user.click(await screen.findByTitle("Upload a file and link to it"));
    const file = new File(["x"], "bylaws.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText("File"), file);
    await user.click(screen.getByRole("button", { name: "Insert" }));

    const link = await screen.findByRole("link", { name: "bylaws.pdf" });
    expect(link.getAttribute("href")).toBe(url);
    expect(uploads.files).toEqual([file]);
    expect(saved).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it("inserts a link without saving the page", async () => {
    saved.mockClear();
    const user = userEvent.setup();
    renderEditor("Hello");

    await user.click(await screen.findByTitle("Link"));
    await user.type(
      screen.getByPlaceholderText("https://example.com"),
      "https://example.com",
    );
    await user.click(screen.getByRole("button", { name: "Insert" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(saved).not.toHaveBeenCalled();
  });

  it("renders held HTML as a text node, whatever it contains", () => {
    const serializer = DOMSerializer.fromSchema(markdownEditorSchema);
    const hostile =
      '<script>alert(1)</script><iframe src="https://evil.example"></iframe>';

    const block = serializer.serializeNode(
      markdownEditorSchema.nodes.html_block.create({ html: hostile }),
    ) as HTMLElement;
    const inline = serializer.serializeNode(
      markdownEditorSchema.nodes.html_inline.create({ html: hostile }),
    ) as HTMLElement;

    for (const dom of [block, inline]) {
      expect(dom.querySelector("script, iframe")).toBeNull();
      expect(dom.textContent).toContain(hostile);
    }
  });
});
