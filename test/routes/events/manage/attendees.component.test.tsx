// @vitest-environment happy-dom
import { vi, describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import AttendeesTab from "~/routes/events/manage/attendees";
import type {
  RegistrationRequestDisplay,
  RosterEntryDisplay,
} from "~/lib/events/display";

vi.mock("~/lib/db", () => ({ db: {} }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const user = userEvent.setup();

const baseLoaderData = {
  canReview: true,
  rosterEntries: [] as RosterEntryDisplay[],
  requests: [] as RegistrationRequestDisplay[],
  tierCapacities: {} as Record<number, { max: number | null; count: number }>,
  addToRosterTiers: [] as {
    tierId: number;
    tierName: string | null;
    fields: {
      id: number;
      slug: string;
      label: string;
      fieldType: "text" | "textarea";
      required: boolean;
    }[];
    isFull: boolean;
  }[],
  registerMemberTiers: [] as {
    tierId: number;
    tierName: string | null;
    price: number | null;
    isFull: boolean;
  }[],
  rsvpSections: [] as {
    tierId: number;
    label: string;
    fields: {
      slug: string;
      label: string;
      fieldType: "text" | "textarea";
      required: boolean;
    }[];
    registrants: {
      id: number;
      userId: string;
      name: string;
      email: string;
      status: string;
      paymentStatus: string | null;
      paymentId: number | null;
      paymentMethod: string | null;
      paymentAmount: number | null;
      stripePaymentIntentId: string | null;
      notes: string | null;
      answers: { slug: string; label: string; value: string | null }[];
    }[];
  }[],
};

function renderPage(overrides: Partial<typeof baseLoaderData> = {}) {
  const loaderData = { ...baseLoaderData, ...overrides };
  const Stub = createRoutesStub([
    {
      path: "/events/:eventId/manage/attendees",
      Component: AttendeesTab,
      HydrateFallback: () => null,
      loader: () => loaderData,
    },
    {
      // ApplicationDetailDialog loads this itself (#271) whenever it opens
      // for a pending request — a fixture here, not real reassignment data.
      path: "/api/registration-request-reassignment-targets",
      loader: () => Response.json({ targets: [] }),
    },
  ]);
  render(<Stub initialEntries={["/events/1/manage/attendees"]} />);
}

describe("events/manage/attendees", () => {
  it("shows attendee RSVP details including email, status, and payment", async () => {
    renderPage({
      rsvpSections: [
        {
          tierId: 1,
          label: "Attendee",
          fields: [],
          registrants: [
            {
              id: 1,
              userId: "u3",
              name: "Ada Lovelace",
              email: "ada@example.com",
              status: "confirmed",
              paymentStatus: "succeeded",
              paymentMethod: "stripe",
              paymentAmount: 2000,
              paymentId: null,
              stripePaymentIntentId: null,
              notes: null,
              answers: [],
            },
          ],
        },
      ],
    });

    await screen.findByText("Ada Lovelace");
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.getByText("confirmed")).toBeInTheDocument();
    expect(screen.getByText("Paid")).toBeInTheDocument();
  });

  it("shows a column per answer for an RSVP tier with fields (#174)", async () => {
    renderPage({
      rsvpSections: [
        {
          tierId: 1,
          label: "Attendee",
          fields: [],
          registrants: [
            {
              id: 1,
              userId: "u3",
              name: "Ada Lovelace",
              email: "ada@example.com",
              status: "confirmed",
              paymentStatus: null,
              paymentMethod: null,
              paymentAmount: null,
              paymentId: null,
              stripePaymentIntentId: null,
              notes: null,
              answers: [
                {
                  slug: "dietary",
                  label: "Dietary restrictions",
                  value: "Vegan",
                },
              ],
            },
          ],
        },
      ],
    });

    await screen.findByText("Ada Lovelace");
    expect(screen.getByText("Dietary restrictions")).toBeInTheDocument();
    expect(screen.getByText("Vegan")).toBeInTheDocument();
  });

  it("opens the roster entry detail dialog when View is clicked", async () => {
    renderPage({
      rosterEntries: [
        {
          id: 1,
          requestId: null,
          name: "Moon River",
          email: "moon@example.com",
          url: null,
          answers: [
            { slug: "bio", label: "Bio", value: "Folk-rock songwriter." },
          ],
          notes: null,
          paymentStatus: null,
        },
      ],
    });

    await screen.findByText("Moon River");
    await user.click(screen.getByRole("button", { name: "View" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Moon River" }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("moon@example.com")).toBeInTheDocument();
    expect(
      within(dialog).getByText("Folk-rock songwriter."),
    ).toBeInTheDocument();
  });
});

describe("events/manage/attendees add to roster (#349)", () => {
  it("only enables Add once a member account is chosen, and submits their id", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          results: [{ id: "u1", name: "Pat Member", image: null }],
        }),
      ),
    );
    renderPage({
      addToRosterTiers: [
        { tierId: 1, tierName: "Performer", fields: [], isFull: false },
      ],
    });

    const add = await screen.findByRole("button", { name: "Add" });
    expect(add).toBeDisabled();

    await user.type(screen.getByRole("combobox"), "pat");
    await user.click(await screen.findByRole("option", { name: /Pat Member/ }));

    expect(add).toBeEnabled();
    expect(document.querySelector('input[name="userId"]')).toHaveValue("u1");
  });
});

describe("events/manage/attendees application review permission", () => {
  const pendingRequest: RegistrationRequestDisplay = {
    id: 200,
    eventId: 1,
    tierId: 1,
    userId: null,
    name: "Moon River",
    email: "moon@example.com",
    url: null,
    answers: [],
    rawAnswers: {},
    preferredDate: "2026-08-15",
    status: "pending",
    createdAt: new Date("2025-01-01T00:00:00"),
  };

  // #181 — a host of a review-restricted category can reach this page (and
  // see the application), but shouldn't see Approve/Reject at all.
  it("hides Approve/Reject in the application dialog when canReview is false", async () => {
    renderPage({ canReview: false, requests: [pendingRequest] });

    await user.click(await screen.findByRole("button", { name: "Moon River" }));
    const dialog = await screen.findByRole("dialog");

    expect(
      within(dialog).queryByRole("button", { name: "Approve" }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "Reject" }),
    ).not.toBeInTheDocument();
  });

  it("shows Approve/Reject in the application dialog when canReview is true", async () => {
    renderPage({ canReview: true, requests: [pendingRequest] });

    await user.click(await screen.findByRole("button", { name: "Moon River" }));
    const dialog = await screen.findByRole("dialog");

    expect(
      within(dialog).getByRole("button", { name: "Approve" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Reject" }),
    ).toBeInTheDocument();
  });

  it("labels a payment an organizer recorded by hand, with method and amount (#369)", async () => {
    renderPage({
      rsvpSections: [
        {
          tierId: 1,
          label: "Attendee",
          fields: [],
          registrants: [
            {
              id: 1,
              userId: "u3",
              name: "Ada Lovelace",
              email: "ada@example.com",
              status: "confirmed",
              paymentStatus: "succeeded",
              paymentMethod: "cash",
              paymentAmount: 2000,
              paymentId: null,
              stripePaymentIntentId: null,
              notes: null,
              answers: [],
            },
          ],
        },
      ],
    });

    await screen.findByText("Ada Lovelace");
    expect(screen.getByText(/Paid \(cash\)/)).toHaveTextContent("$20.00");
  });

  it("has one Manually register a member button, with a tier selector only when there are several tiers", async () => {
    renderPage({
      registerMemberTiers: [
        { tierId: 1, tierName: "General", price: 2000, isFull: false },
        { tierId: 2, tierName: "Supporter", price: null, isFull: true },
      ],
    });

    await screen.findByRole("button", { name: "Manually register a member" });
    expect(
      screen.getAllByRole("button", { name: /Manually register/ }),
    ).toHaveLength(1);
    expect(screen.getByLabelText("Registration tier")).toBeInTheDocument();
    // The form stays closed until asked for.
    expect(screen.queryByLabelText("Amount received ($)")).toBeNull();
  });

  it("opens the form for the selected tier, pre-filling its price and offering the capacity override only when full", async () => {
    const user = userEvent.setup();
    renderPage({
      registerMemberTiers: [
        { tierId: 1, tierName: "General", price: 2000, isFull: false },
        { tierId: 2, tierName: "Supporter", price: null, isFull: true },
      ],
    });

    await user.click(
      await screen.findByRole("button", { name: "Manually register a member" }),
    );
    expect(screen.getByLabelText("Amount received ($)")).toHaveValue(20);
    expect(screen.queryByLabelText(/Register even though/)).toBeNull();

    await user.selectOptions(
      screen.getByLabelText("Registration tier"),
      "Supporter",
    );
    expect(screen.getByLabelText(/Register even though/)).toBeInTheDocument();
  });

  it("hides the tier selector when there's only one tier", async () => {
    renderPage({
      registerMemberTiers: [
        { tierId: 1, tierName: null, price: null, isFull: false },
      ],
    });

    await screen.findByRole("button", { name: "Manually register a member" });
    expect(screen.queryByLabelText("Registration tier")).toBeNull();
  });

  function registrantSection(overrides: Record<string, unknown>) {
    return {
      tierId: 1,
      label: "Attendee",
      fields: [
        {
          slug: "dietary",
          label: "Dietary restrictions",
          fieldType: "text" as const,
          required: false,
        },
      ],
      registrants: [
        {
          id: 1,
          userId: "u3",
          name: "Ada Lovelace",
          email: "ada@example.com",
          status: "confirmed",
          paymentStatus: "succeeded",
          paymentId: 9,
          paymentMethod: "cash",
          paymentAmount: 2000,
          stripePaymentIntentId: null,
          notes: "Paid at the door",
          answers: [
            { slug: "dietary", label: "Dietary restrictions", value: "Vegan" },
          ],
          ...overrides,
        },
      ],
    };
  }

  it("opens an edit dialog pre-filled with notes, answers and a manual payment (#369)", async () => {
    const user = userEvent.setup();
    renderPage({ rsvpSections: [registrantSection({})] });

    await user.click(await screen.findByRole("button", { name: "Edit" }));

    expect(screen.getByLabelText("Notes")).toHaveValue("Paid at the door");
    expect(screen.getByLabelText("Dietary restrictions")).toHaveValue("Vegan");
    expect(screen.getByLabelText("Amount received ($)")).toHaveValue(20);
    expect(screen.getByLabelText("Paid by")).toHaveValue("cash");
  });

  it("shows a Stripe payment read-only in the edit dialog (#369)", async () => {
    const user = userEvent.setup();
    renderPage({
      rsvpSections: [
        registrantSection({
          paymentMethod: "stripe",
          stripePaymentIntentId: "pi_123",
        }),
      ],
    });

    await user.click(await screen.findByRole("button", { name: "Edit" }));

    expect(screen.getByText(/through Stripe/)).toHaveTextContent("pi_123");
    expect(screen.queryByLabelText("Amount received ($)")).toBeNull();
    // Other fields stay editable.
    expect(screen.getByLabelText("Notes")).toBeInTheDocument();
  });
});
