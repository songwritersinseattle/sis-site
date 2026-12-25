import { renderToStaticMarkup } from "react-dom/server";
import {
  createStaticHandler,
  createStaticRouter,
  StaticRouterProvider,
} from "react-router";
import { describe, expect, it } from "vitest";
import { EventsToolbar } from "~/components/events/browse/EventsToolbar";
import { ShowFilter } from "~/components/events/browse/ShowFilter";
import { Noscript } from "~/components/ui/Noscript";

/** The deepest `<noscript>` nesting in some markup. */
function noscriptDepth(html: string) {
  let depth = 0;
  let deepest = 0;
  for (const [tag] of html.matchAll(/<\/?noscript>/g)) {
    depth += tag === "<noscript>" ? 1 : -1;
    deepest = Math.max(deepest, depth);
  }
  expect(depth).toBe(0);
  return deepest;
}

describe("Noscript", () => {
  it("wraps its children in a noscript", () => {
    expect(renderToStaticMarkup(<Noscript>hi</Noscript>)).toBe(
      "<noscript>hi</noscript>",
    );
  });

  it("doesn't nest inside another one", () => {
    expect(
      renderToStaticMarkup(
        <Noscript>
          a<Noscript>b</Noscript>
        </Noscript>,
      ),
    ).toBe("<noscript>ab</noscript>");
  });
});

describe("EventsToolbar without JavaScript", () => {
  it("never nests one noscript in another, which fails hydration", async () => {
    const routes = [
      {
        path: "/",
        Component: () => (
          <EventsToolbar
            categories={[
              { slug: "open-mic", name: "Open mic" },
              { slug: "showcase", name: "Showcase" },
            ]}
            filters={<ShowFilter />}
            filterParams={["show"]}
          />
        ),
      },
    ];
    const context = await createStaticHandler(routes).query(
      new Request("http://localhost/"),
    );
    if (context instanceof Response) throw new Error("unexpected redirect");
    const html = renderToStaticMarkup(
      <StaticRouterProvider
        router={createStaticRouter(routes, context)}
        context={context}
        hydrate={false}
      />,
    );

    expect(html).toContain("<noscript>");
    expect(noscriptDepth(html)).toBe(1);
  });
});
