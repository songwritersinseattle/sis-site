// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { EventCard } from "~/components/events/EventCard";
import type { LocationValue } from "~/lib/events/location";
import type { CardPeople } from "~/lib/events/cardPeople.server";

function renderCard(
  location: LocationValue,
  isOnline: boolean,
  people?: CardPeople,
) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <EventCard
          eventId={1}
          date="2026-12-09"
          title="Song Circle"
          location={location}
          attendeeCount={0}
          isOnline={isOnline}
          people={people}
        />
      ),
    },
  ]);
  render(<Stub />);
}

const VENUE: LocationValue = {
  type: "Feature",
  geometry: { type: "Point", coordinates: [-122.3, 47.6] },
  properties: { name: "The Hall" },
};

describe("EventCard", () => {
  it("calls an online event without a location virtual", () => {
    renderCard(null, true);

    expect(screen.getByText("Virtual event")).toBeInTheDocument();
  });

  it("shows the venue of a hybrid event instead", () => {
    renderCard(VENUE, true);

    expect(screen.getByText("The Hall")).toBeInTheDocument();
    expect(screen.queryByText("Virtual event")).toBeNull();
  });

  it("leads to the event only through its Details button", () => {
    renderCard(VENUE, false);

    const link = screen.getByRole("link");
    expect(link).toHaveAccessibleName("Details for Song Circle");
    expect(link).toHaveAttribute("href", "/events/1");
    expect(link).not.toHaveTextContent("The Hall");
  });

  it("names the hosts and each lineup under its tier's name", () => {
    renderCard(VENUE, false, {
      hosts: ["Ana", "Ben"],
      lineups: [{ tierId: 1, tierName: "Performer", names: ["Cat", "Dee"] }],
    });

    expect(screen.getByText("Hosts:").closest("p")).toHaveTextContent(
      "Hosts: Ana, Ben",
    );
    expect(screen.getByText("Performer:").closest("p")).toHaveTextContent(
      "Performer: Cat, Dee",
    );
  });
});
