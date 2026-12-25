import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const sendMock = vi.fn<(command: unknown) => Promise<unknown>>();

vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: class {
    send = sendMock;
  },
  PutObjectCommand: class {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(public input: any) {}
  },
}));

// ── imports that need mocks to be registered first ────────────────────────────

import {
  cacheExternalAvatar,
  rehostExternalImage,
} from "~/lib/avatarCache.server";

beforeEach(() => {
  sendMock.mockClear();
  sendMock.mockResolvedValue({});
});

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
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("downloads and re-uploads an external image, returning the S3 URL", async () => {
    mockFetchResponse({ contentType: "image/jpeg" });

    const result = await cacheExternalAvatar(
      "https://lh3.googleusercontent.com/a/abc=s96-c",
    );

    expect(result).toMatch(
      /^https:\/\/test-bucket\.s3\.us-east-1\.amazonaws\.com\/avatars\/.+\.jpg$/,
    );
    expect(sendMock).toHaveBeenCalledTimes(1);
    const command = sendMock.mock.calls[0][0] as { input: unknown };
    expect(command.input).toMatchObject({
      Bucket: "test-bucket",
      ContentType: "image/jpeg",
    });
  });

  it("returns null when the fetch fails", async () => {
    mockFetchResponse({ ok: false });

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("returns null when fetch throws", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network error")),
    );

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("returns null for an unrecognized content type", async () => {
    mockFetchResponse({ contentType: "text/html" });

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("returns null for an empty body", async () => {
    mockFetchResponse({ contentType: "image/jpeg", bytes: 0 });

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("returns null for an oversized body", async () => {
    mockFetchResponse({ contentType: "image/jpeg", bytes: 6 * 1024 * 1024 });

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("returns null when the S3 upload fails", async () => {
    mockFetchResponse({ contentType: "image/jpeg" });
    sendMock.mockRejectedValue(new Error("s3 error"));

    await expect(
      cacheExternalAvatar("https://lh3.googleusercontent.com/a/abc=s96-c"),
    ).resolves.toBeNull();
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
