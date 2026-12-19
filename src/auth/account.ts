/**
 * Address of the "My account" link: the app's own `/auth/account` (served by
 * the proxy), which redirects to the provider's account page and lets it link
 * back to `next`. Null in the no-sign-in mode, where there is no provider.
 */
export function accountHrefFrom(
  noAuth: boolean,
  accountPath: (next?: string) => string,
  next?: string,
): string | null {
  return noAuth ? null : accountPath(next);
}
