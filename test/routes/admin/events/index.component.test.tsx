// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach } from "vitest";
import { Profiler } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import AdminEvents from "~/routes/admin/events/index";

// The route imports its server-side action, which pulls in the event
// lifecycle code and, through it, the mail transport.
vi.mock("~/lib/events/emails.server", () => ({}));

afterEach(cleanup);

const SERIES_EVENT = {
  id: 1,
  date: "2026-09-01",
  title: "Monthly Showcase",
  seriesId: 7,
  seriesName: "Monthly Showcase",
  categoryName: "Showcase",
  isPublic: true,
  status: "scheduled" as const,
  attendeeCount: 12,
};

const STANDALONE_EVENT = {
  id: 2,
  date: "2026-09-15",
  title: "Songwriter Meetup",
  seriesId: null,
  seriesName: null,
  categoryName: "Workshop",
  isPublic: false,
  status: "cancelled" as const,
  attendeeCount: 0,
};

function renderPage(rows = [SERIES_EVENT, STANDALONE_EVENT]) {
  const requestedUrls: string[] = [];
  const Stub = createRoutesStub([
    {
      path: "/admin/events",
      Component: AdminEvents,
      HydrateFallback: () => null,
      loader: ({ request }) => {
        requestedUrls.push(request.url);
        return {
          events: rows,
          totalCount: rows.length,
          sort: "date",
          dir: "desc",
          columnFilters: [],
          pageIndex: 0,
          pageSize: 25,
          categories: [
            { id: 1, name: "Showcase" },
            { id: 2, name: "Workshop" },
          ],
          seriesList: [{ id: 7, name: "Monthly Showcase" }],
        };
      },
    },
  ]);
  render(<Stub initialEntries={["/admin/events"]} />);
  return requestedUrls;
}

/** The filter row is hidden until the "Filters" toggle button is opened. */
async function openFilters(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /^Filters/ }));
}

describe("admin events table", () => {
  it("shows every event with its series, category, visibility, status and attendee count", async () => {
    renderPage();

    const showcaseRow = (await screen.findByText("12")).closest("tr")!;
    expect(within(showcaseRow).getByText("Showcase")).toBeVisible();
    // The title links to the event, the series column to its series.
    expect(
      within(showcaseRow)
        .getAllByRole("link", { name: "Monthly Showcase" })
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/events/1/manage", "/admin/events/series/7"]);

    const meetupRow = screen.getByText("Songwriter Meetup").closest("tr")!;
    expect(within(meetupRow).getByText("Standalone")).toBeVisible();
    expect(within(meetupRow).getByText("Workshop")).toBeVisible();
    expect(within(meetupRow).getByText("cancelled")).toBeVisible();
    expect(within(meetupRow).getAllByText("Hidden").length).toBeGreaterThan(0);
  });

  it("puts a row's actions in a menu: its public page and every management tab", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole("button", {
        name: "Actions for Songwriter Meetup",
      }),
    );

    const hrefOf = (name: string) =>
      screen.getByRole("menuitem", { name }).getAttribute("href");
    expect(hrefOf("View")).toBe("/events/2");
    expect(hrefOf("Manage")).toBe("/events/2/manage");
    expect(hrefOf("Attendees")).toBe("/events/2/manage/attendees");
    expect(hrefOf("Registration")).toBe("/events/2/manage/registration");
    expect(hrefOf("Publish")).toBe("/events/2/manage/publish");
    expect(hrefOf("Access")).toBe("/events/2/manage/access");
  });

  it("keeps the actions out of the row until the menu is opened", async () => {
    renderPage();

    await screen.findByText("Songwriter Meetup");
    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Actions for Monthly Showcase" }),
    ).toBeVisible();
  });

  it("only offers Delete, behind a confirmation, for a standalone event", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole("button", {
        name: "Actions for Monthly Showcase",
      }),
    );
    expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
    await user.keyboard("{Escape}");

    await user.click(
      screen.getByRole("button", { name: "Actions for Songwriter Meetup" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));

    expect(await screen.findByText("Delete event?")).toBeVisible();
  });

  it("filters server-side: choosing a status reloads with ?f_status=", async () => {
    const user = userEvent.setup();
    const requestedUrls = renderPage();

    await openFilters(user);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Filter status" }),
      "Cancelled",
    );

    const last = new URL(requestedUrls.at(-1)!);
    expect(last.searchParams.get("f_status")).toBe("cancelled");
  });

  it("sorts server-side: clicking a header reloads with ?sort=", async () => {
    const user = userEvent.setup();
    const requestedUrls = renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Sort by Title" }),
    );

    expect(new URL(requestedUrls.at(-1)!).searchParams.get("sort")).toBe(
      "title",
    );
  });

  it("offers the series, category and visibility filters", async () => {
    const user = userEvent.setup();
    renderPage();

    await openFilters(user);
    expect(
      screen.getByRole("combobox", { name: "Filter series" }),
    ).toBeVisible();
    expect(
      screen.getByRole("combobox", { name: "Filter category" }),
    ).toBeVisible();
    expect(
      screen.getByRole("combobox", { name: "Filter visibility" }),
    ).toBeVisible();
  });

  it("settles after loading instead of re-rendering on its own", async () => {
    let renders = 0;
    const Stub = createRoutesStub([
      {
        path: "/admin/events",
        Component: (props: Parameters<typeof AdminEvents>[0]) => (
          <Profiler id="admin-events" onRender={() => renders++}>
            <AdminEvents {...props} />
          </Profiler>
        ),
        HydrateFallback: () => null,
        loader: () => ({
          events: [SERIES_EVENT, STANDALONE_EVENT],
          totalCount: 2,
          sort: "date",
          dir: "desc",
          columnFilters: [],
          pageIndex: 0,
          pageSize: 25,
          categories: [{ id: 1, name: "Showcase" }],
          seriesList: [{ id: 7, name: "Monthly Showcase" }],
        }),
      },
    ]);
    render(<Stub initialEntries={["/admin/events"]} />);

    await screen.findByText("Songwriter Meetup");
    const settled = renders;
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(renders).toBe(settled);
  });
});
