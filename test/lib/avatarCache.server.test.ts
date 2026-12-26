import { vi, describe, it, expect, afterEach } from "vitest";

import {
  cacheExternalAvatar,
  rehostExternalImage,
} from "~/lib/avatarCache.server";
import { fileStore } from "~/test/storage";

afterEach(() => {
  vi.unstubAllGlobals();
});

function mockFetchResponse(opts: {
  ok?: boolean;
  contentType?: string;
  bytes?: number;
}) {
  const bytes = opts.bytes ?? 100;
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: opts.ok ?? true,
      headers: new Headers(
        opts.contentType ? { "content-type": opts.contentType } : {},
      ),
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(bytes)),
    }),
  );
}

describe("cacheExternalAvatar", () => {
  it("returns null for a null/undefined URL", async () => {
    await expect(cacheExternalAvatar(null)).resolves.toBeNull();
    await expect(cacheExternalAvatar(undefined)).resolves.toBeNull();
  });

  it("returns null for a non-http(s) URL", async () => {
    await expect(cacheExternalAvatar("not-a-url")).resolves.toBeNull();
  });

  it("returns null (skips re-caching) for a URL already in our own bucket", async () => {
    await expect(
      cacheExternalAvatar(
        "https://test-bucket.s3.us-east-1.amazonaws.com/avatars/existing.jpg",
      ),
    ).resolves.toBeNull();
    expect(fileStore.objects.size).toBe(0);
  });

  it("downloads and re-uploads an external image, returning the S3 URL", async () => {
    mockFetchResponse({ contentType: "image/jpeg" });

    const result = await cacheExternalAvatar(
      "https://lh3.googleusercontent.com/a/abc=s96-c",
    );

    expect(result).toMatch(
      /^https:\/\/test-bucket\.s3\.us-east-1\.amazonaws\.com\/avatars\/.+\.jpg$/,
    );
    expect([...fileStore.objects.values()]).toEqual([
      expect.objectContaining({ contentType: "image/jpeg" }),
    ]);
    expect(fileStore.objects.has(fileStore.keyFromUrl(result!)!)).toBe(true);
  });

  it("returns null when the fetch fails", async () => {
    mockFetchResponse({ ok: false });

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
    expect(fileStore.objects.size).toBe(0);
  });

  it("returns null when fetch throws", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network error")),
    );

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
    expect(fileStore.objects.size).toBe(0);
  });

  it("returns null for an unrecognized content type", async () => {
    mockFetchResponse({ contentType: "text/html" });

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
    expect(fileStore.objects.size).toBe(0);
  });

  it("returns null for an empty body", async () => {
    mockFetchResponse({ contentType: "image/jpeg", bytes: 0 });

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
    expect(fileStore.objects.size).toBe(0);
  });

  it("returns null for an oversized body", async () => {
    mockFetchResponse({ contentType: "image/jpeg", bytes: 6 * 1024 * 1024 });

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
    expect(fileStore.objects.size).toBe(0);
  });

  it("returns null when the S3 upload fails", async () => {
    mockFetchResponse({ contentType: "image/jpeg" });
    const put = vi
      .spyOn(fileStore, "put")
      .mockRejectedValueOnce(new Error("s3 error"));

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
    put.mockRestore();
  });
});

describe("rehostExternalImage", () => {
  const other = "https://other-bucket.s3.us-west-2.amazonaws.com/uploads/a.jpg";

  it("puts the file under the prefix it's given", async () => {
    mockFetchResponse({ contentType: "image/jpeg" });

    const result = await rehostExternalImage(other, { keyPrefix: "banners" });

    expect(result).toMatch(
      /^https:\/\/test-bucket\.s3\.us-east-1\.amazonaws\.com\/banners\/.+\.jpg$/,
    );
  });

  it("refuses a file over the size it's given, but takes a bigger one when allowed", async () => {
    mockFetchResponse({ contentType: "image/jpeg", bytes: 6 * 1024 * 1024 });

    await expect(rehostExternalImage(other)).resolves.toBeNull();
    await expect(
      rehostExternalImage(other, { maxBytes: 10 * 1024 * 1024 }),
    ).resolves.not.toBeNull();
  });
});
