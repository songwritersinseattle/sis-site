import { describe, expect, it } from "vitest";
import { canonicalInlineHtml } from "~/lib/canonicalInlineHtml";

const canon = canonicalInlineHtml;

describe("canonicalInlineHtml", () => {
  it("ignores the order bold and italic are nested in", () => {
    expect(canon("<p><strong><em>x</em></strong></p>")).toBe(
      canon("<p><em><strong>x</strong></em></p>"),
    );
  });

  it("ignores a mark applied twice, and b/i for strong/em", () => {
    expect(canon("<p><strong><strong>x</strong></strong></p>")).toBe(
      canon("<p><strong>x</strong></p>"),
    );
    expect(canon("<p><b>x</b> <i>y</i></p>")).toBe(
      canon("<p><strong>x</strong> <em>y</em></p>"),
    );
  });

  it("ignores a link split around a bold word", () => {
    expect(canon('<p><a href="/a"><strong>Tour</strong> Smart</a></p>')).toBe(
      canon(
        '<p><strong><a href="/a">Tour</a></strong><a href="/a"> Smart</a></p>',
      ),
    );
  });

  it("sees a mark on different text", () => {
    expect(canon("<p><strong>a</strong> b</p>")).not.toBe(
      canon("<p>a <strong>b</strong></p>"),
    );
    expect(canon("<p>a <em>b</em></p>")).not.toBe(canon("<p>a b</p>"));
  });

  it("sees a different link target, text or block structure", () => {
    expect(canon('<p><a href="/a">x</a></p>')).not.toBe(
      canon('<p><a href="/b">x</a></p>'),
    );
    expect(canon("<p>x</p>")).not.toBe(canon("<p>y</p>"));
    expect(canon("<p>x</p><p>y</p>")).not.toBe(canon("<p>xy</p>"));
    expect(canon("<h2>x</h2>")).not.toBe(canon("<h3>x</h3>"));
  });

  it("keeps images, tables and attributes", () => {
    expect(canon('<p><img src="/a.jpg" alt="a"></p>')).not.toBe(
      canon('<p><img src="/b.jpg" alt="a"></p>'),
    );
    expect(canon("<table><tr><td>x</td></tr></table>")).not.toBe(
      canon("<p>x</p>"),
    );
    expect(canon('<p><img alt="a" src="/a.jpg"></p>')).toBe(
      canon('<p><img src="/a.jpg" alt="a"></p>'),
    );
  });

  it("compares text after decoding entities", () => {
    expect(canon("<p>a &amp; b</p>")).toBe(canon("<p>a & b</p>"));
  });
});
