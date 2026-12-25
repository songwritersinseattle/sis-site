// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { TermPicker } from "~/routes/admin/posts/components/TermPicker";

const terms = [
  { id: 1, kind: "tag" as const, name: "tips" },
  { id: 2, kind: "tag" as const, name: "gear" },
  { id: 3, kind: "tag" as const, name: "news" },
];

function Harness({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <TermPicker
        label="Tags"
        noun="tag"
        terms={terms}
        value={value}
        onChange={setValue}
      />
      <output data-testid="value">{value}</output>
    </>
  );
}

const value = () => screen.getByTestId("value").textContent;

describe("TermPicker", () => {
  it("shows the chosen terms as chips and offers only the rest", () => {
    render(<Harness initial="2" />);

    expect(screen.getByText("gear")).toBeInTheDocument();
    const options = screen
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual(["Add a tag…", "tips", "news"]);
  });

  it("adds a term from the menu, and the menu then leaves it out", async () => {
    render(<Harness />);
    const user = userEvent.setup();

    await user.selectOptions(screen.getByLabelText("Add a tag"), "3");

    expect(value()).toBe("3");
    expect(screen.getByRole("button", { name: "Remove news" })).toBeVisible();
    expect(
      screen.queryByRole("option", { name: "news" }),
    ).not.toBeInTheDocument();
  });

  it("removes a term, keeping the others", async () => {
    render(<Harness initial="1,3" />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Remove tips" }));

    expect(value()).toBe("3");
    expect(screen.getByRole("option", { name: "tips" })).toBeInTheDocument();
  });

  it("has no menu once every term is chosen", () => {
    render(<Harness initial="1,2,3" />);

    expect(screen.queryByLabelText("Add a tag")).toBeNull();
  });
});
