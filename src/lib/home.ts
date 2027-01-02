/**
 * Where the home button of the header leads: `HOME_URL`, the address of a
 * start page listing the apps of the instance. No button without it, and a
 * value that is not an http(s) address is ignored. Read on every request, so
 * the same built image serves any instance.
 */
export function homeHref(env: Record<string, string | undefined> = process.env): string | null {
  const url = (env.HOME_URL ?? "").trim();
  return /^https?:\/\//i.test(url) ? url : null;
}
