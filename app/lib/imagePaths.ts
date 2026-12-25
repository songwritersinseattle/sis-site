/**
 * Where the relative image paths (`images/a.jpg`) in a page's or a post's
 * markdown are served from. Shared by the renderer and the rich-text editor, so
 * an image that shows on the public site also shows while it is being edited.
 */

export const PAGE_IMAGE_BASE_URL = "/";

/**
 * Where the imported posts' images were. They are in the uploads bucket now,
 * and this address redirects there (routes/legacy-media-redirect.ts).
 */
export const POST_IMAGE_BASE_URL = "/post-content/";

/**
 * A relative path is resolved against `baseUrl`. A path that starts with `/`,
 * `//` or a scheme is already absolute.
 */
export function absoluteImagePath(src: string, baseUrl: string): string {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(src)) return src;
  return `${baseUrl}${src}`;
}
