import { describe, it, expect } from "vitest";
import type z from "zod";
import type { bannerFormSchema } from "~/routes/admin/banners/bannerForm";
import { validateBannerFormValues } from "~/routes/admin/banners/bannerValidation.server";

type FormValues = z.infer<typeof bannerFormSchema>;

const valid: FormValues = {
  title: "  Heads up  ",
  body: "Hello",
  variant: "warning",
  audience: "everyone",
  dismissible: false,
  active: true,
  startsAt: null,
  endsAt: null,
  sortOrder: null,
};

describe("validateBannerFormValues", () => {
  it("trims the title and passes the other fields through", () => {
    const result = validateBannerFormValues(valid);
    expect(result).toEqual({
      data: {
        title: "Heads up",
        body: "Hello",
        variant: "warning",
        audience: "everyone",
        dismissible: false,
        active: true,
        startsAt: null,
        endsAt: null,
        sortOrder: null,
      },
    });
  });

  it("turns a blank title into null", () => {
    const result = validateBannerFormValues({ ...valid, title: "   " });
    expect("data" in result && result.data.title).toBeNull();
  });

  it("requires a body", () => {
    expect(validateBannerFormValues({ ...valid, body: "  \n " })).toEqual({
      error: "Body is required",
    });
  });

  it("reads start and end as Pacific wall-clock times", () => {
    const result = validateBannerFormValues({
      ...valid,
      startsAt: "2026-07-01T09:00", // PDT, UTC-7
      endsAt: "2026-12-01T09:00", // PST, UTC-8
    });
    expect("data" in result && result.data.startsAt?.toISOString()).toBe(
      "2026-07-01T16:00:00.000Z",
    );
    expect("data" in result && result.data.endsAt?.toISOString()).toBe(
      "2026-12-01T17:00:00.000Z",
    );
  });

  it("rejects an end that isn't after the start", () => {
    expect(
      validateBannerFormValues({
        ...valid,
        startsAt: "2026-07-01T09:00",
        endsAt: "2026-07-01T09:00",
      }),
    ).toEqual({ error: "End time must be after the start time" });
  });

  it("rejects an unparseable time", () => {
    expect(validateBannerFormValues({ ...valid, startsAt: "soon" })).toEqual({
      error: "Start time isn't valid",
    });
    expect(
      validateBannerFormValues({ ...valid, endsAt: "2026-13-45T99:99" }),
    ).toEqual({ error: "End time isn't valid" });
  });

  it("rejects a fractional sort order", () => {
    expect(validateBannerFormValues({ ...valid, sortOrder: 1.5 })).toEqual({
      error: "Sort order must be a whole number",
    });
  });
});
