// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TierFieldsList } from "~/components/events/TierFieldsList";
import { EventInfoForm } from "~/components/SeriesAdmin/EventInfoForm";
import { ScheduleSection } from "~/components/SeriesAdmin/ScheduleSection";
import { SeriesInfoForm } from "~/components/SeriesAdmin/SeriesInfoForm";
import { AccountSetupForm } from "~/routes/account-setup/components/AccountSetupForm";
import { CategoryInfoForm } from "~/routes/admin/event-categories/components/CategoryInfoForm";
import { FieldsPanel } from "~/routes/admin/event-categories/components/FieldsPanel";
import { TiersPanel } from "~/routes/admin/event-categories/components/TiersPanel";

vi.mock("~/lib/db", () => ({ db: {} }));

const MESSAGE = "The server says no";

type Case = {
  name: string;
  element: ReactElement;
  submit: string;
  /** Shows "Saved!" after a successful save. */
  confirms?: boolean;
  /** Clicked first, to open the form. */
  open?: string;
  /** A required field that starts empty. */
  fill?: string;
};

const schedule = {
  recurrenceFreq: "monthly" as const,
  recurrenceWeekday: "SA",
  recurrenceOrdinal: 2,
  recurrenceInterval: 1,
  recurrenceAnchorDate: null,
  recurrenceUntil: null,
  startTime: "19:00",
  endTime: "21:00",
  timeZone: "America/Los_Angeles",
};

const series = {
  ...schedule,
  id: 1,
  name: "Showcase",
  slug: "showcase",
  isPublic: true,
  isActive: true,
  location: null,
  description: "",
  onlineUrl: null,
  onlineInstructions: null,
};

const cases = [
  {
    name: "account setup",
    element: (
      <AccountSetupForm
        name="Bob"
        bio={null}
        mailingListOptIn={false}
        profileVisibility="members"
        newEventNotifications={false}
        links={[]}
      />
    ),
    submit: "Finish setup",
  },
  {
    name: "series info",
    element: <SeriesInfoForm series={series as never} bannerImage={null} />,
    submit: "Save",
    confirms: true,
  },
  {
    name: "series schedule",
    element: <ScheduleSection series={schedule} />,
    open: "Edit",
    submit: "Save Schedule",
    confirms: true,
  },
  {
    name: "event info",
    element: (
      <EventInfoForm
        heading="Event details"
        submitLabel="Save"
        actionName="updateEvent"
        defaultValues={{
          title: "",
          description: "",
          location: null,
          startTime: "19:00",
          endTime: "21:00",
          timeZone: "America/Los_Angeles",
          customFields: {},
          onlineUrl: null,
          onlineInstructions: null,
          commentsEnabled: "true",
        }}
      />
    ),
    submit: "Save",
    confirms: true,
  },
  {
    name: "tier application field",
    element: (
      <TierFieldsList
        fields={[]}
        addActionName="addField"
        deleteActionName="deleteField"
      />
    ),
    fill: "Label",
    submit: "Add Field",
  },
  {
    name: "category info",
    element: (
      <CategoryInfoForm
        category={{
          name: "Open Mic",
          description: null,
          color: null,
          hostReviewDefault: "allowed",
        }}
      />
    ),
    submit: "Save",
  },
  {
    name: "category field",
    element: <FieldsPanel fields={[]} />,
    fill: "Label",
    submit: "Add Field",
  },
  {
    name: "category tier",
    element: <TiersPanel categoryId={1} tiers={[]} />,
    fill: "Name",
    submit: "Add Tier",
  },
] satisfies Case[];

describe.each<Case>(cases)("$name form", (testCase) => {
  it("shows a server error, then clears it once a save succeeds", async () => {
    const events = userEvent.setup();
    let attempts = 0;
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () => testCase.element,
        // The first save is rejected, the way createServerValidate does it.
        action: () =>
          attempts++ === 0
            ? {
                formState: {
                  errors: [MESSAGE],
                  errorMap: { onServer: MESSAGE },
                  values: {},
                },
              }
            : { ok: true },
      },
    ]);
    render(<Stub />);
    if (testCase.open) {
      await events.click(screen.getByRole("button", { name: testCase.open }));
    }
    if (testCase.fill) {
      await events.type(
        screen.getByRole("textbox", { name: testCase.fill }),
        "Something",
      );
    }

    await events.click(screen.getByRole("button", { name: testCase.submit }));

    expect(await screen.findByText(MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText("Saved!")).not.toBeInTheDocument();

    await events.click(screen.getByRole("button", { name: testCase.submit }));

    await vi.waitFor(() => expect(attempts).toBe(2));
    await vi.waitFor(() =>
      expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument(),
    );
    await vi.waitFor(() =>
      expect(screen.queryAllByText("Saved!")).toHaveLength(
        testCase.confirms ? 1 : 0,
      ),
    );
  });
});
