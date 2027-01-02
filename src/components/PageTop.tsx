import Link from "next/link";
import { homeHref } from "@/lib/home";
import { TopTools } from "./TopTools";

/**
 * The first line of every page: its title (or the way back) on the left, the
 * round tools on the right. Only signed-in pages have one, so the home button
 * (`HOME_URL`, read here on the server at request time) shows to members only.
 */
export function PageTop({
  title,
  back,
}: {
  title?: React.ReactNode;
  back?: { href: string; label: React.ReactNode };
}) {
  return (
    <header className="top">
      {back ? (
        <Link href={back.href} className="back">
          <span aria-hidden>←</span> {back.label}
        </Link>
      ) : null}
      {title ? <h1>{title}</h1> : null}
      <TopTools home={homeHref()} />
    </header>
  );
}
