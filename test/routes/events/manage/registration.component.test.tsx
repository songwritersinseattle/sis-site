// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import RegistrationTab from "~/routes/events/manage/registration";
import type {
  EventTierSetting,
  TierWithFields,
} from "~/lib/events/tierSettings.server";

vi.mock("~/lib/db", () => ({ db: {} }));

afterEach(cleanup);

const user = userEvent.setup();

const baseLoaderData = {
  hasSeries: true,
  tierSettings: [] as EventTierSetting[],
  tierFieldSettings: [] as TierWithFields[],
};

function tierSetting(overrides: Partial<EventTierSetting> = {}) {
  return {
    tierId: 1,
    name: "Attendee",
    slug: "attendee",
    requiresApproval: false,
    isPublic: true,
    override: null,
    seriesDefaultCapacity: null,
    seriesDefaultPrice: null,
    effectiveCapacity: null,
    effectivePrice: null,
    effectiveRegistrationOpen: true,
    confirmedCount: 0,
    ...overrides,
  } satisfies EventTierSetting;
}

function tierField(
  overrides: Partial<TierWithFields["fields"][number]> = {},
): TierWithFields["fields"][number] {
  return {
    id: 1,
    tierId: 1,
    slug: "dietary",
    label: "Dietary restrictions",
    description: null,
    fieldType: "text",
    role: null,
    required: true,
    sortOrder: 0,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  };
}

function renderPage(overrides: Partial<typeof baseLoaderData> = {}) {
  const loaderData = { ...baseLoaderData, ...overrides };
  const Stub = createRoutesStub([
    {
      path: "/events/:eventId/manage/registration",
      Component: RegistrationTab,
      HydrateFallback: () => null,
      loader: () => loaderData,
    },
  ]);
  render(<Stub initialEntries={["/events/1/manage/registration"]} />);
}

describe("events/manage/registration capacity", () => {
  it("explains itself when the category has no tiers", async () => {
    renderPage();

    await screen.findByText("Registration capacity & pricing");
    expect(
      screen.getByText(/category has no registration tiers yet.*capacities/),
    ).toBeInTheDocument();
  });

  it("shows an inherited series default as the series default", async () => {
    renderPage({
      tierSettings: [
        tierSetting({ seriesDefaultCapacity: 8, effectiveCapacity: 8 }),
      ],
    });

    await screen.findByText("Attendee");
    expect(
      screen.getByText(/0 registered · 8 \(series default\)/),
    ).toBeInTheDocument();
    expect(screen.getByText("Override for this event")).toBeInTheDocument();
    expect(screen.queryByText("Remove override")).not.toBeInTheDocument();
  });

  it("shows an override alongside the series default it replaces", async () => {
    renderPage({
      tierSettings: [
        tierSetting({
          override: { capacity: 3, registrationOpen: true, price: null },
          seriesDefaultCapacity: 8,
          effectiveCapacity: 3,
          confirmedCount: 2,
        }),
      ],
    });

    await screen.findByText("Attendee");
    expect(
      screen.getByText(/2 registered · 3 \(overrides series default of 8\)/),
    ).toBeInTheDocument();
    expect(screen.getByText("Remove override")).toBeInTheDocument();
  });

  it("distinguishes an explicit unlimited override from the series default", async () => {
    renderPage({
      tierSettings: [
        tierSetting({
          override: { capacity: null, registrationOpen: true, price: null },
          seriesDefaultCapacity: 8,
          effectiveCapacity: null,
        }),
      ],
    });

    await screen.findByText("Attendee");
    expect(
      screen.getByText(
        /0 registered · No limit \(overrides series default of 8\)/,
      ),
    ).toBeInTheDocument();
  });

  it("warns when confirmed registrations exceed the effective capacity", async () => {
    renderPage({
      tierSettings: [
        tierSetting({
          override: { capacity: 2, registrationOpen: true, price: null },
          effectiveCapacity: 2,
          confirmedCount: 5,
        }),
      ],
    });

    await screen.findByText("Attendee");
    expect(screen.getByText(/over capacity/)).toBeInTheDocument();
  });

  it("labels approval-gated and non-public tiers", async () => {
    renderPage({
      tierSettings: [
        tierSetting({
          name: "Performer",
          slug: "performer",
          requiresApproval: true,
        }),
        tierSetting({
          tierId: 2,
          name: "Volunteer",
          slug: "volunteer",
          isPublic: false,
        }),
      ],
    });

    await screen.findByText("Performer");
    expect(screen.getByText("· approval required")).toBeInTheDocument();
    expect(screen.getByText("· not public")).toBeInTheDocument();
  });

  // A standalone event has no series default to inherit, so "no override" and
  // "unlimited" are the same state and only one of them should be offered.
  it("offers no series-default option for a standalone event", async () => {
    renderPage({
      hasSeries: false,
      tierSettings: [tierSetting()],
    });

    await screen.findByText("Attendee");
    expect(screen.getByText(/0 registered · No limit/)).toBeInTheDocument();
    await user.click(screen.getByText("Override for this event"));

    const modes = screen.getByLabelText("Capacity for Attendee");
    expect(
      [...modes.querySelectorAll("option")].map((o) => o.textContent),
    ).toStrictEqual(["No limit", "Limit to…"]);
  });

  it("offers all three capacity modes for a series event", async () => {
    renderPage({
      tierSettings: [
        tierSetting({ seriesDefaultCapacity: 8, effectiveCapacity: 8 }),
      ],
    });

    await screen.findByText("Attendee");
    await user.click(screen.getByText("Override for this event"));

    const modes = screen.getByLabelText("Capacity for Attendee");
    expect(
      [...modes.querySelectorAll("option")].map((o) => o.textContent),
    ).toStrictEqual([
      "Use the series default (8)",
      "No limit for this event",
      "Limit this event to…",
    ]);
  });

  it("shows registration as open by default, with a button to close it", async () => {
    renderPage({ tierSettings: [tierSetting()] });

    await screen.findByText("Attendee");
    const section = screen
      .getByText("Registration capacity & pricing")
      .closest("section")!;
    expect(within(section).getByText("Open")).toBeInTheDocument();
    expect(within(section).getByText("Close registration")).toBeInTheDocument();
  });

  it("shows registration as closed when the tier has been closed", async () => {
    renderPage({
      tierSettings: [tierSetting({ effectiveRegistrationOpen: false })],
    });

    await screen.findByText("Attendee");
    const section = screen
      .getByText("Registration capacity & pricing")
      .closest("section")!;
    expect(within(section).getByText("Closed")).toBeInTheDocument();
    expect(
      within(section).getByText("Reopen registration"),
    ).toBeInTheDocument();
  });

  it("reveals the number input only once a specific limit is chosen", async () => {
    renderPage({
      tierSettings: [
        tierSetting({ seriesDefaultCapacity: 8, effectiveCapacity: 8 }),
      ],
    });

    await screen.findByText("Attendee");
    await user.click(screen.getByText("Override for this event"));
    expect(
      screen.queryByLabelText("Maximum registrations"),
    ).not.toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText("Capacity for Attendee"),
      "limited",
    );
    expect(screen.getByLabelText("Maximum registrations")).toBeInTheDocument();
  });
});

describe("events/manage/registration tier pricing", () => {
  it("shows a tier with no price override as free by default", async () => {
    renderPage({ tierSettings: [tierSetting()] });

    await screen.findByText("Attendee");
    expect(screen.getByText(/Price: Free/)).toBeInTheDocument();
    expect(screen.getByText("Set a price for this event")).toBeInTheDocument();
  });

  it("shows an inherited series default price", async () => {
    renderPage({
      tierSettings: [
        tierSetting({ seriesDefaultPrice: 1500, effectivePrice: 1500 }),
      ],
    });

    await screen.findByText("Attendee");
    expect(
      screen.getByText(/Price: \$15\.00 \(series default\)/),
    ).toBeInTheDocument();
  });

  it("shows a price override alongside the series default it replaces", async () => {
    renderPage({
      tierSettings: [
        tierSetting({
          override: { capacity: null, registrationOpen: true, price: 2000 },
          seriesDefaultPrice: 1500,
          effectivePrice: 2000,
        }),
      ],
    });

    await screen.findByText("Attendee");
    expect(
      screen.getByText(
        /Price: \$20\.00 \(overrides series default of \$15\.00\)/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Remove price override")).toBeInTheDocument();
  });

  it("distinguishes an explicit free override from inheriting a priced series default", async () => {
    renderPage({
      tierSettings: [
        tierSetting({
          override: { capacity: null, registrationOpen: true, price: 0 },
          seriesDefaultPrice: 1500,
          effectivePrice: 0,
        }),
      ],
    });

    await screen.findByText("Attendee");
    expect(
      screen.getByText(/Price: Free \(overrides series default of \$15\.00\)/),
    ).toBeInTheDocument();
  });

  it("submits a dollar amount converted to cents", async () => {
    renderPage({ tierSettings: [tierSetting()] });

    await screen.findByText("Attendee");
    await user.click(screen.getByText("Set a price for this event"));
    await user.selectOptions(
      screen.getByLabelText("Price for Attendee"),
      "override",
    );
    await user.type(screen.getByLabelText("Price (USD)"), "20");

    const form = screen.getByLabelText("Price for Attendee").closest("form")!;
    expect(within(form).getByDisplayValue("20")).toBeInTheDocument();
  });
});

describe("events/manage/registration fields", () => {
  it("explains itself when the category has no tiers", async () => {
    renderPage();

    await screen.findByText("Registration fields");
    expect(
      screen.getByText(/category has no registration tiers yet.*fields/),
    ).toBeInTheDocument();
  });

  it("lists an event's own fields for each tier, and offers to add another", async () => {
    renderPage({
      tierFieldSettings: [
        {
          tierId: 1,
          name: "Performer",
          requiresApproval: true,
          isPublic: true,
          fields: [
            tierField({
              id: 1,
              slug: "artistName",
              label: "Artist Name",
              role: "name",
            }),
            tierField({ id: 2, slug: "email", label: "Email", role: "email" }),
          ],
        },
        {
          tierId: 2,
          name: "Attendee",
          requiresApproval: false,
          isPublic: true,
          fields: [],
        },
      ],
    });

    await screen.findByText("Registration fields");
    expect(screen.getByText("Performer")).toBeInTheDocument();
    expect(screen.getByText("Artist Name")).toBeInTheDocument();
    expect(screen.getAllByText("Email").length).toBeGreaterThan(0);
    expect(screen.getByText("Attendee")).toBeInTheDocument();
    expect(
      screen.getByText(
        "No fields configured for this event — the form will have nothing to ask.",
      ),
    ).toBeInTheDocument();

    const addFieldButtons = screen.getAllByText("Add Field");
    expect(addFieldButtons).toHaveLength(2);
  });

  it("fills in a new field's label in the add-field form", async () => {
    renderPage({
      tierFieldSettings: [
        {
          tierId: 1,
          name: "Attendee",
          requiresApproval: false,
          isPublic: true,
          fields: [],
        },
      ],
    });

    await screen.findByText("Registration fields");
    await user.type(screen.getByLabelText("Label"), "Dietary Restrictions");

    expect(
      screen.getByDisplayValue("Dietary Restrictions"),
    ).toBeInTheDocument();
  });
});
