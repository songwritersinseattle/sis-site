// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDebouncedCommittedValue } from "~/lib/useDebouncedCommittedValue";

function renderDraft(initial: string) {
  const commit = vi.fn<(value: string) => void>();
  const view = renderHook(
    ({ committed }) => useDebouncedCommittedValue(committed, commit, 10),
    { initialProps: { committed: initial } },
  );
  return { ...view, commit };
}

describe("useDebouncedCommittedValue", () => {
  it("commits a typed draft once it settles", async () => {
    const { result, commit } = renderDraft("");

    act(() => result.current[1]("moon"));

    expect(result.current[0]).toBe("moon");
    await waitFor(() => expect(commit).toHaveBeenCalledWith("moon"));
  });

  it("replaces the draft when the committed value changes from outside", async () => {
    const { result, rerender, commit } = renderDraft("moon");

    rerender({ committed: "river" });

    expect(result.current[0]).toBe("river");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(commit).not.toHaveBeenCalledWith("moon");
  });
});
