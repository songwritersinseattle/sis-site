// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { TextAnchor } from "~/components/ui/TextAnchor";

afterEach(cleanup);

describe("TextAnchor", () => {
  it("renders a plain anchor, passing through extra props", () => {
    render(
      <TextAnchor href="https://example.com" target="_blank" rel="noreferrer">
        External
      </TextAnchor>,
    );
    const link = screen.getByRole("link", { name: "External" });
    expect(link.tagName).toBe("A");
    expect(link).toHaveAttribute("href", "https://example.com");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.className).toContain("underline hover:no-underline");
  });

  it("applies the size class and merges extra className", () => {
    render(
      <TextAnchor href="#section" size="xs" className="text-gray-500">
        Jump
      </TextAnchor>,
    );
    const link = screen.getByRole("link", { name: "Jump" });
    expect(link.className).toContain("text-xs");
    expect(link.className).toContain("text-gray-500");
  });
});
