import { createOidcAuth, readConfig, type OidcAuth } from "oidc-app-auth";
import { APP_NAME } from "@/lib/app";
import { accountHrefFrom } from "./account";
import { avatarUrl } from "./identity";
import { noAuth } from "./mode";

export { isPublicPath } from "./public-path";

let instance: OidcAuth | undefined;

/**
 * The OpenID Connect sign-in of the app. Built on first use, never at import:
 * `next build` loads every module, and the Docker build stage has no runtime
 * environment (`readConfig` throws, naming what is missing).
 */
export function oidc(): OidcAuth {
  return (instance ??= createOidcAuth({ config: readConfig(), appName: APP_NAME }));
}

/**
 * Absolute address of a cached avatar path. Resolved on the server: the photo
 * is served by the provider, on its own origin, to a browser signed in there.
 */
export function photoUrl(avatarPath: string | null | undefined): string | null {
  // No provider in the no-sign-in mode, hence no photo: initials are shown.
  if (noAuth()) return null;
  return avatarUrl(avatarPath, oidc().config.issuer);
}

/** The "My account" link of a page, coming back to `next`; null without sign-in. */
export function accountHref(next?: string): string | null {
  return accountHrefFrom(noAuth(), (path) => oidc().accountPath(path), next);
}
