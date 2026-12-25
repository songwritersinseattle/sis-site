/**
 * Where a "Log In" link on the page at `pathname` + `search` should go: back to
 * this page after logging in.
 *
 * On the login page itself that's the login page as it already is. Wrapping it
 * again (`/login?redirect=/login?redirect=...`) gives every visit a link to a
 * deeper copy of the same page, and a crawler that follows links never reaches
 * the end of it.
 */
export function loginPath(pathname: string, search: string) {
  if (pathname === "/login") {
    return `/login${search}`;
  }
  return `/login?redirect=${encodeURIComponent(pathname + search)}`;
}
