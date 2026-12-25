import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import {
  addWalkIn,
  withAttendanceHistoryRules,
  getAttendanceHistory,
  getCheckInList,
  setRegistrationAttendance,
} from "~/lib/events/attendance.server";
import { eq } from "drizzle-orm";
import { buildAbility } from "~/lib/ability.server";
import {
  eventCategories,
  eventHosts,
  eventSeries,
  eventSeriesHosts,
  eventTierSettings,
  events,
  registrationTiers,
  registrations,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertUser(id: string, roles?: string[]) {
  await db.insert(user).values({
    id,
    name: id,
    email: `${id}@example.com`,
    emailVerified: true,
  });
  return { id, roles };
}

async function insertFixtures(
  status: "confirmed" | "waitlisted" = "confirmed",
) {
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: "open-mic" })
    .returning();
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category.id, name: "RSVP", slug: "rsvp" })
    .returning();
  const [series] = await db
    .insert(eventSeries)
    .values({
      name: "Test Series",
      categoryId: category.id,
      startTime: "19:00:00",
      endTime: "21:00:00",
    })
    .returning();
  const [event] = await db
    .insert(events)
    .values({
      seriesId: series.id,
      originalDate: "2026-06-13",
      ...eventTimes(),
    })
    .returning();
  await insertUser("attendee");
  const [registration] = await db
    .insert(registrations)
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId: "attendee",
      status,
    })
    .returning();
  return { event, series, registration };
}

describe("setRegistrationAttendance", () => {
  it("lets an event host record attendance, stamping who and when", async () => {
    const { event, registration } = await insertFixtures();
    const host = await insertUser("host");
    await db.insert(eventHosts).values({ eventId: event.id, userId: host.id });

    expect(
      await setRegistrationAttendance(registration.id, "attended", host, db),
    ).toEqual({ ok: true });

    const row = await db.query.registrations.findFirst({
      where: eq(registrations.id, registration.id),
    });
    expect(row?.attendance).toBe("attended");
    expect(row?.attendanceRecordedBy).toBe("host");
    expect(row?.attendanceRecordedAt).toBeInstanceOf(Date);
  });

  it("lets a series host record attendance", async () => {
    const { series, registration } = await insertFixtures();
    const host = await insertUser("series-host");
    await db
      .insert(eventSeriesHosts)
      .values({ seriesId: series.id, userId: host.id });

    expect(
      await setRegistrationAttendance(registration.id, "no_show", host, db),
    ).toEqual({ ok: true });
  });

  it("lets an admin record attendance", async () => {
    const { registration } = await insertFixtures();
    const admin = await insertUser("admin", ["superadmin"]);
    expect(
      await setRegistrationAttendance(registration.id, "not_coming", admin, db),
    ).toEqual({ ok: true });
  });

  it("rejects someone who can't manage the event", async () => {
    const { registration } = await insertFixtures();
    const stranger = await insertUser("stranger");

    expect(
      await setRegistrationAttendance(
        registration.id,
        "attended",
        stranger,
        db,
      ),
    ).toEqual({ error: "Not authorized" });
    const row = await db.query.registrations.findFirst({
      where: eq(registrations.id, registration.id),
    });
    expect(row?.attendance).toBeNull();
  });

  it("rejects a registration that isn't confirmed", async () => {
    const { registration } = await insertFixtures("waitlisted");
    const admin = await insertUser("admin", ["superadmin"]);

    expect(
      await setRegistrationAttendance(registration.id, "attended", admin, db),
    ).toEqual({
      error: "Attendance can only be recorded on a confirmed registration",
    });
  });

  it("restamps who and when when a recorded status is changed", async () => {
    const { event, registration } = await insertFixtures();
    const first = await insertUser("first-host");
    const second = await insertUser("second-host");
    await db.insert(eventHosts).values([
      { eventId: event.id, userId: first.id },
      { eventId: event.id, userId: second.id },
    ]);

    await setRegistrationAttendance(registration.id, "no_show", first, db);
    // Back-date the first stamp so the change is distinguishable.
    const longAgo = new Date("2026-01-01T00:00:00Z");
    await db
      .update(registrations)
      .set({ attendanceRecordedAt: longAgo })
      .where(eq(registrations.id, registration.id));

    // A correction long after the event: no time cutoff applies.
    expect(
      await setRegistrationAttendance(registration.id, "attended", second, db),
    ).toEqual({ ok: true });

    const row = await db.query.registrations.findFirst({
      where: eq(registrations.id, registration.id),
    });
    expect(row?.attendance).toBe("attended");
    expect(row?.attendanceRecordedBy).toBe("second-host");
    expect(row?.attendanceRecordedAt!.getTime()).toBeGreaterThan(
      longAgo.getTime(),
    );
  });

  it("clears a recorded attendance", async () => {
    const { registration } = await insertFixtures();
    const admin = await insertUser("admin", ["superadmin"]);
    await setRegistrationAttendance(registration.id, "attended", admin, db);

    expect(
      await setRegistrationAttendance(registration.id, null, admin, db),
    ).toEqual({ ok: true });
    const row = await db.query.registrations.findFirst({
      where: eq(registrations.id, registration.id),
    });
    expect(row?.attendance).toBeNull();
    expect(row?.attendanceRecordedAt).toBeNull();
    expect(row?.attendanceRecordedBy).toBeNull();
  });

  it("reports a missing registration", async () => {
    const admin = await insertUser("admin", ["superadmin"]);
    expect(
      await setRegistrationAttendance(999999, "attended", admin, db),
    ).toEqual({ error: "Registration not found" });
  });
});

describe("getCheckInList", () => {
  it("lists only confirmed registrations, sorted by name, with attendance", async () => {
    const { event, registration } = await insertFixtures();
    const tier = await db.query.registrationTiers.findFirst();
    await insertUser("aaron");
    await insertUser("wait");
    await db.insert(registrations).values([
      {
        eventId: event.id,
        tierId: tier!.id,
        userId: "aaron",
        attendance: "no_show",
      },
      {
        eventId: event.id,
        tierId: tier!.id,
        userId: "wait",
        status: "waitlisted",
      },
    ]);

    expect(await getCheckInList(event.id, db)).toEqual([
      {
        registrationId: expect.any(Number),
        name: "aaron",
        tierName: "RSVP",
        attendance: "no_show",
      },
      {
        registrationId: registration.id,
        name: "attendee",
        tierName: "RSVP",
        attendance: null,
      },
    ]);
  });
});

describe("addWalkIn", () => {
  async function walkInFixtures() {
    const { event, series, registration } = await insertFixtures();
    const tier = (await db.query.registrationTiers.findFirst())!;
    const admin = await insertUser("admin", ["superadmin"]);
    await insertUser("walker");
    return {
      input: {
        eventId: event.id,
        tierId: tier.id,
        seriesId: series.id,
        userId: "walker",
      },
      admin,
      registration,
    };
  }

  it("registers the member as confirmed and checks them in", async () => {
    const { input, admin } = await walkInFixtures();

    expect(await addWalkIn(input, admin, db)).toEqual({
      ok: true,
      overCapacity: false,
    });

    const row = await db.query.registrations.findFirst({
      where: eq(registrations.userId, "walker"),
    });
    expect(row).toMatchObject({
      status: "confirmed",
      attendance: "attended",
      attendanceRecordedBy: "admin",
      notes: "Walk-in",
    });
  });

  it("admits a walk-in past capacity and reports it", async () => {
    const { input, admin } = await walkInFixtures();
    // "attendee" already holds the only spot.
    await db.insert(eventTierSettings).values({
      eventId: input.eventId,
      tierId: input.tierId,
      capacity: 1,
    });

    expect(await addWalkIn(input, admin, db)).toEqual({
      ok: true,
      overCapacity: true,
    });
    const row = await db.query.registrations.findFirst({
      where: eq(registrations.userId, "walker"),
    });
    expect(row?.attendance).toBe("attended");
  });

  it("rejects someone who can't manage the event", async () => {
    const { input } = await walkInFixtures();
    const stranger = await insertUser("stranger");

    expect(await addWalkIn(input, stranger, db)).toEqual({
      error: "Not authorized",
    });
    expect(
      await db.query.registrations.findFirst({
        where: eq(registrations.userId, "walker"),
      }),
    ).toBeUndefined();
  });

  it("refuses a member who is already registered for the tier", async () => {
    const { input, admin } = await walkInFixtures();
    expect(
      await addWalkIn({ ...input, userId: "attendee" }, admin, db),
    ).toEqual({ error: "attendee is already registered for this tier" });
  });
});

describe("getAttendanceHistory", () => {
  it("tallies registrations by status and recorded attendance", async () => {
    const { event, series, registration } = await insertFixtures();
    const tier = (await db.query.registrationTiers.findFirst())!;
    // The fixture's confirmed registration becomes an attended one.
    await db
      .update(registrations)
      .set({ attendance: "attended" })
      .where(eq(registrations.id, registration.id));

    const otherEvents = [];
    for (const date of [
      "2026-07-01",
      "2026-07-02",
      "2026-07-03",
      "2026-07-04",
    ]) {
      const [e] = await db
        .insert(events)
        .values({
          seriesId: series.id,
          originalDate: date,
          ...eventTimes({ date }),
        })
        .returning();
      otherEvents.push(e);
    }
    const base = { tierId: tier.id, userId: "attendee" };
    await db.insert(registrations).values([
      { ...base, eventId: otherEvents[0].id, attendance: "no_show" },
      { ...base, eventId: otherEvents[1].id, attendance: "not_coming" },
      { ...base, eventId: otherEvents[2].id, status: "waitlisted" },
      { ...base, eventId: otherEvents[3].id, status: "cancelled" },
    ]);
    // Someone else's registration must not count.
    await insertUser("other");
    await db.insert(registrations).values({
      eventId: event.id,
      tierId: tier.id,
      userId: "other",
      attendance: "attended",
    });

    expect(await getAttendanceHistory("attendee", db)).toEqual({
      rsvps: 3,
      attended: 1,
      noShows: 1,
      notComing: 1,
      waitlisted: 1,
      cancelled: 1,
    });
  });
});

describe("withAttendanceHistoryRules", () => {
  async function canRead(
    viewer: Awaited<ReturnType<typeof insertUser>> | null,
  ) {
    const base = await buildAbility(viewer);
    const ability = await withAttendanceHistoryRules(base, viewer, db);
    return ability.canAll("read", "AttendanceHistory");
  }

  it("allows admins and hosts, and no one else", async () => {
    const { event } = await insertFixtures();
    const admin = await insertUser("admin", ["superadmin"]);
    const host = await insertUser("host");
    await db.insert(eventHosts).values({ eventId: event.id, userId: host.id });
    const member = await insertUser("member");

    expect(await canRead(admin)).toBe(true);
    expect(await canRead(host)).toBe(true);
    expect(await canRead(member)).toBe(false);
    expect(await canRead(null)).toBe(false);
  });

  it("allows a series host", async () => {
    const { series } = await insertFixtures();
    const host = await insertUser("host");
    await db
      .insert(eventSeriesHosts)
      .values({ seriesId: series.id, userId: host.id });

    expect(await canRead(host)).toBe(true);
  });

  it("does not give the base ability's other rules to anyone", async () => {
    const { event } = await insertFixtures();
    const host = await insertUser("host");
    await db.insert(eventHosts).values({ eventId: event.id, userId: host.id });
    const ability = await withAttendanceHistoryRules(
      await buildAbility(host),
      host,
      db,
    );
    expect(ability.canAll("manage", "Event")).toBe(false);
  });
});
