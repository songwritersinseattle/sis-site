import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import {
  createTrustedExcerpt,
  renderTrustedMarkdown,
} from "~/lib/trustedMarkdown";

const html = (content: string, imageBaseUrl?: string) =>
  renderTrustedMarkdown(content, { imageBaseUrl }).html;

describe("renderTrustedMarkdown", () => {
  it("renders markdown", () => {
    expect(html("Hello **world**")).toBe(
      "<p>Hello <strong>world</strong></p>\n",
    );
  });

  it("lets images, figures and tables through, which user content may not have", () => {
    const out = html(
      '![A band](/band.jpg)\n\n<figure><img src="/a.jpg" alt="a"><figcaption>Cap</figcaption></figure>\n\n| a |\n| - |\n| b |',
    );
    expect(out).toContain('<img src="/band.jpg" alt="A band" />');
    expect(out).toContain("<figcaption>Cap</figcaption>");
    expect(out).toContain("<table>");
  });

  describe("cross-site scripting", () => {
    it("removes script elements and their contents", () => {
      const out = html('Hello<script>alert("xss")</script> there');
      expect(out).not.toContain("script");
      expect(out).not.toContain("alert");
      expect(out).toContain("Hello");
    });

    it("removes event handler attributes", () => {
      const out = html(
        '<img src="/a.jpg" onerror="alert(1)" onload="alert(2)">\n\n<p onclick="alert(3)">hi</p>\n\n<a href="/x" onmouseover="alert(4)">x</a>',
      );
      expect(out).not.toMatch(/on[a-z]+=/i);
      expect(out).not.toContain("alert");
      expect(out).toContain('<a href="/x">x</a>');
    });

    it.each([
      ["a markdown link", "[x](javascript:alert(1))"],
      ["an html link", '<a href="javascript:alert(1)">x</a>'],
      ["an obfuscated link", '<a href="  jAvA\tscript:alert(1)">x</a>'],
      ["an entity-encoded link", '<a href="&#106;avascript:alert(1)">x</a>'],
      ["an image", '<img src="javascript:alert(1)">'],
      [
        "a data: link",
        '<a href="data:text/html,<script>alert(1)</script>">x</a>',
      ],
      ["a data: image", '<img src="data:image/svg+xml,<svg onload=alert(1)>">'],
      ["an iframe", '<iframe src="javascript:alert(1)"></iframe>'],
    ])(
      "keeps a javascript: or data: URL out of an attribute in %s",
      (_label, content) => {
        const out = html(content);
        // markdown-it may leave an unlinkable `[x](javascript:…)` as literal
        // text, which is harmless; what matters is that no attribute carries it.
        expect(out).not.toMatch(
          /\b(?:href|src)\s*=\s*["']?\s*(?:javascript|data):/i,
        );
        expect(out).not.toContain("<script");
        expect(out).not.toContain("<iframe");
      },
    );

    it("removes style and other elements that can restyle or load code", () => {
      const out = html(
        "<style>body{display:none}</style><object data='/x'></object><embed src='/x'><form action='/x'><input></form><link rel=stylesheet href='/x'><meta http-equiv=refresh content='0'>",
      );
      for (const tag of [
        "style",
        "object",
        "embed",
        "form",
        "input",
        "link",
        "meta",
      ]) {
        expect(out).not.toContain(`<${tag}`);
      }
      expect(out).not.toContain("display:none");
    });

    it("keeps an author-chosen id off the page, so it can't shadow a global", () => {
      const out = html('<p id="location">x</p><a name="top" id="cookie">y</a>');
      expect(out).not.toContain("id=");
    });

    it("drops inline styles anywhere but on an iframe", () => {
      const out = html(
        '<p style="position:fixed;top:0;left:0;width:100%;height:100%">x</p>',
      );
      expect(out).not.toContain("style");
    });

    it("gives target=_blank links a noopener rel, even when they claim another", () => {
      const out = html(
        '<a href="https://example.com" target="_blank" rel="opener">x</a>',
      );
      expect(out).toContain('rel="noopener noreferrer"');
      expect(out).not.toContain('rel="opener"');
    });
  });

  describe("iframes", () => {
    it.each([
      ["YouTube", "https://www.youtube.com/embed/abc"],
      ["Vimeo", "https://player.vimeo.com/video/1"],
      [
        "ReverbNation",
        "https://www.reverbnation.com/widget_code/html_widget/artist_1",
      ],
      ["Spotify", "https://open.spotify.com/embed/track/1"],
    ])("keeps an allowlisted %s embed", (_name, src) => {
      const out = html(
        `<iframe src="${src}" width="560" height="315"></iframe>`,
      );
      expect(out).toContain(`<iframe src="${src}"`);
      expect(out).toContain('width="560"');
    });

    it.each([
      ["an unknown host", "https://evil.example.com/embed"],
      ["a lookalike host", "https://www.youtube.com.evil.example.com/embed"],
      ["a host that merely ends the same", "https://notyoutube.com/embed"],
      [
        "a credentialed lookalike",
        "https://www.youtube.com@evil.example.com/embed",
      ],
      ["a relative path", "/embed/x"],
      ["a file: URL", "file:///etc/passwd"],
    ])("removes an iframe pointing at %s", (_label, src) => {
      const out = html(`before <iframe src="${src}"></iframe> after`);
      expect(out).not.toContain("iframe");
      expect(out).not.toContain("evil.example.com");
      expect(out).toContain("before");
      expect(out).toContain("after");
    });

    it("removes an iframe with no src, or an srcdoc that would carry its own page", () => {
      expect(html("<iframe></iframe>")).not.toContain("iframe");
      const out = html('<iframe srcdoc="<script>alert(1)</script>"></iframe>');
      expect(out).not.toContain("iframe");
      expect(out).not.toContain("srcdoc");
    });

    it("does not render markup hidden inside an iframe's fallback content", () => {
      const out = html(
        '<iframe src="https://evil.example.com/"><script>alert(1)</script></iframe>',
      );
      expect(out).not.toContain("<script");
    });

    it("upgrades an http embed to https", () => {
      expect(
        html('<iframe src="http://www.youtube.com/embed/abc"></iframe>'),
      ).toContain('src="https://www.youtube.com/embed/abc"');
      expect(
        html('<iframe src="//www.youtube.com/embed/abc"></iframe>'),
      ).toContain('src="https://www.youtube.com/embed/abc"');
    });

    it("allows the width styles a widget sizes itself with, and nothing else", () => {
      const out = html(
        '<iframe src="https://www.reverbnation.com/w" style="width: 0px; min-width: 100%; position: fixed; background: url(javascript:alert(1))"></iframe>',
      );
      expect(out).toContain("min-width:100%");
      expect(out).not.toContain("position");
      expect(out).not.toContain("javascript");
    });
  });

  describe("headings", () => {
    it("gives h2–h6 an id and collects them in order", () => {
      const result = renderTrustedMarkdown(
        "## One\n\ntext\n\n### Two and *more*\n\n###### Six",
      );
      expect(result.headings).toEqual([
        { id: "one", text: "One", depth: 2 },
        { id: "two-and-more", text: "Two and more", depth: 3 },
        { id: "six", text: "Six", depth: 6 },
      ]);
      expect(result.html).toContain('<h2 id="one">One</h2>');
      expect(result.html).toContain(
        '<h3 id="two-and-more">Two and <em>more</em></h3>',
      );
    });

    it("leaves h1 alone, since the page title is the h1", () => {
      const result = renderTrustedMarkdown("# Title\n\n## Section");
      expect(result.headings.map((h) => h.text)).toEqual(["Section"]);
      expect(result.html).toContain("<h1>Title</h1>");
    });

    it("numbers repeated headings so each anchor is unique", () => {
      const { headings } = renderTrustedMarkdown(
        "## Same\n\n## Same\n\n## Same",
      );
      expect(headings.map((h) => h.id)).toEqual(["same", "same-1", "same-2"]);
    });

    it("finds headings written as raw html, and reads their text decoded", () => {
      const result = renderTrustedMarkdown("<h2>Q &amp; A</h2>");
      expect(result.headings).toEqual([{ id: "q-a", text: "Q & A", depth: 2 }]);
    });

    it("can't be made to inject through a heading's text", () => {
      const result = renderTrustedMarkdown('## "><script>alert(1)</script> hi');
      expect(result.html).not.toContain("<script");
      expect(result.headings.every((h) => /^[a-z0-9-]+$/.test(h.id))).toBe(
        true,
      );
    });

    it("skips a heading with no text to make an id from", () => {
      expect(renderTrustedMarkdown("## ---").headings).toEqual([]);
    });
  });

  describe("images", () => {
    it("resolves a relative path against the base URL", () => {
      expect(html("![](images/a.jpg)", "/posts/")).toContain(
        'src="/posts/images/a.jpg"',
      );
    });

    it.each([
      "/wp-content/a.jpg",
      "https://example.com/a.jpg",
      "http://example.com/a.jpg",
      "//cdn.example.com/a.jpg",
    ])("leaves %s alone", (src) => {
      expect(html(`![](${src})`, "/posts/")).toContain(`src="${src}"`);
    });

    it("leaves relative paths alone when no base is given", () => {
      expect(html("![](images/a.jpg)")).toContain('src="images/a.jpg"');
    });

    it("rewrites an image inside a link, and not the link", () => {
      const out = html("[![](images/a.jpg)](/full/a.jpg)", "/posts/");
      expect(out).toContain('<a href="/full/a.jpg">');
      expect(out).toContain('src="/posts/images/a.jpg"');
    });
  });

  describe("the legacy pages fixture", () => {
    const fixture = readFileSync("test/fixtures/legacy-content.md", "utf8");
    const result = renderTrustedMarkdown(fixture, { imageBaseUrl: "/posts/" });

    it("keeps both kinds of embed, over https", () => {
      expect(result.html).toContain(
        '<iframe src="https://www.youtube.com/embed/5UWCAs9UfBY"',
      );
      expect(result.html).toContain(
        'src="https://www.reverbnation.com/widget_code/html_widget/artist_387499?widget_id=55&amp;pwc[song_ids]=14330094',
      );
      expect(result.html).toContain('frameborder="no"');
      expect(result.html).toContain("min-width:100%");
    });

    it("rewrites its images and links", () => {
      expect(result.html).toContain(
        'src="/posts/images/Jean_GtHide-300x224.jpg"',
      );
      expect(result.html).toContain('src="/posts/images/Chris_small.jpg"');
      expect(result.html).toContain(
        'href="/wp-content/uploads/2012/08/Jean_GtHide.jpg"',
      );
      expect(result.html).toContain('href="/2011/08/mooncakes/"');
    });

    it("collects its headings with unique ids", () => {
      expect(result.headings).toEqual([
        {
          id: "frequently-asked-questions",
          text: "Frequently asked questions",
          depth: 2,
        },
        { id: "how-do-i-join", text: "How do I join?", depth: 3 },
        { id: "how-do-i-join-1", text: "How do I join?", depth: 3 },
        { id: "photos", text: "Photos", depth: 2 },
      ]);
    });

    it("renders its table and rule", () => {
      expect(result.html).toContain("<table>");
      expect(result.html).toContain("Ravenna Coffee");
      expect(result.html).toContain("<hr />");
    });
  });
});

describe("createTrustedExcerpt", () => {
  it("is the text of the content, without markup, images or embeds", () => {
    const excerpt = createTrustedExcerpt(
      '<iframe src="https://www.youtube.com/embed/abc"></iframe>\n\n![](a.jpg)\n\nOur **big** [event](/e) is *here*.',
    );
    expect(excerpt).toBe("Our big event is here.");
  });

  it("doesn't leak script, style or an unlisted iframe's contents", () => {
    const excerpt = createTrustedExcerpt(
      'Hello<script>alert(1)</script><style>p{}</style><iframe src="https://evil.example.com">fallback</iframe> world',
    );
    expect(excerpt).toBe("Hello world");
  });

  it("reads decoded text, so an ampersand isn't shown as an entity", () => {
    expect(createTrustedExcerpt("Rock &amp; roll")).toBe("Rock & roll");
  });

  it("cuts at a word boundary with an ellipsis", () => {
    const text = Array.from({ length: 50 }, (_, i) => `w${i}`).join(" ");
    const excerpt = createTrustedExcerpt(text, 5);
    expect(excerpt).toBe("w0 w1 w2 w3 w4…");
  });

  it("leaves a short body whole, and collapses its whitespace", () => {
    expect(createTrustedExcerpt("one\n\n\ntwo   three")).toBe("one two three");
  });

  it("doesn't shout headings", () => {
    expect(createTrustedExcerpt("## About us\n\nHi")).toBe("About us Hi");
  });

  it("is empty for content that is only an embed", () => {
    expect(
      createTrustedExcerpt(
        '<iframe src="https://www.youtube.com/embed/abc"></iframe>',
      ),
    ).toBe("");
  });
});
