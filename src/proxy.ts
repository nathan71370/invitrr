import { oidcProxy } from "oidc-app-auth/next";
import { NextResponse } from "next/server";
import { noAuth } from "@/auth/mode";
import { isPublicPath, oidc } from "@/auth/oidc";
import { formerHostTarget } from "@/lib/former-host";

let run: ((request: Request) => Promise<Response>) | undefined;

/**
 * Serves the sign-in routes (`/auth/login`, `/auth/callback`, `/auth/logout`,
 * `/auth/account`), renews the session (a server component cannot write cookies) and sends
 * signed-out visitors to sign-in, coming back to the page asked for. API
 * routes get a 401 in JSON instead of a redirect.
 */
export function proxy(request: Request): Promise<Response> {
  // The app's former address: send people to the same page at the current one.
  // Temporary redirect on purpose (browsers keep a permanent one for ever);
  // 307 keeps the method of anything that is not a plain page load.
  const url = new URL(request.url);
  const moved = formerHostTarget(
    request.headers.get("x-forwarded-host") ?? request.headers.get("host"),
    url.pathname + url.search,
  );
  if (moved) {
    const plain = request.method === "GET" || request.method === "HEAD";
    return Promise.resolve(NextResponse.redirect(moved, plain ? 302 : 307));
  }
  // No sign-in mode (local look only, see `auth/mode.ts`): nothing to guard.
  if (noAuth()) return Promise.resolve(NextResponse.next());
  run ??= oidcProxy(oidc(), { public: isPublicPath });
  return run(request);
}

export const config = {
  // Every path that reads the session must go through the proxy, `api/`
  // included: that is where a session is renewed. Only build output is left out.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
