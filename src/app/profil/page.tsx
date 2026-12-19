import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import type { EventRow } from "@/db/schema";
import { requestTime } from "@/lib/clock";
import { formatRange } from "@/lib/datetime";
import { listAnsweredEvents, listHostedEvents } from "@/lib/events";
import { AuthProblem } from "@/components/AuthProblem";
import { PageTop } from "@/components/PageTop";
import { accountHref } from "@/auth/oidc";
import { APP_NAME } from "@/lib/app";
import { pageAuth } from "@/lib/session";

export const metadata = { title: `Mon profil — ${APP_NAME}`, robots: { index: false } };

function EventList({ events, empty }: { events: EventRow[]; empty: string }) {
  if (events.length === 0) {
    return <p className="text-muted text-sm">{empty}</p>;
  }

  return (
    <ul className="grid gap-2">
      {events.map((event) => (
        <li key={event.id}>
          <Link href={`/e/${event.slug}`} className="event-row block">
            <span className="event-name block">{event.title}</span>
            <span className="event-meta first-letter:uppercase">
              {formatRange(event.startsAt, event.endsAt, event.allDay, event.timezone)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Where the display name and photo are changed, when the instance has such a place. */
function dashboardUrl(): string | null {
  const url = (process.env.DASHBOARD_URL ?? "").trim().replace(/\/+$/, "");
  return url || null;
}

export default async function ProfilePage() {
  const auth = await pageAuth("/profil");
  if (auth.status !== "ok") {
    return <AuthProblem />;
  }
  const user = auth.user;
  const dashboard = dashboardUrl();
  const account = accountHref("/profil");
  const now = requestTime();

  const [hosted, answered] = await Promise.all([
    listHostedEvents(user.id),
    listAnsweredEvents(user.id, now),
  ]);

  return (
    <div className="col-narrow">
      <PageTop title="Mon profil" />

      <div className="flex items-center gap-4">
        <Avatar name={auth.pseudo} photo={auth.avatarSrc} size={64} />
        <div className="min-w-0">
          <h2 className="title">{auth.pseudo}</h2>
          <p className="text-muted truncate text-sm">{user.email}</p>
        </div>
      </div>

      {/* The name and the photo belong to the account at the provider:
          editing them here would create a second identity that drifts. */}
      <div className="surface-block mt-6">
        <p className="text-muted text-pretty">
          Ton pseudo et ta photo sont ceux de ton compte : les changer{" "}
          {account ? "sur la page de ton compte" : dashboard ? "sur le tableau de bord" : "chez ton fournisseur de connexion"} les change
          aussi ici, et dans toutes tes applications.
        </p>
        {/* A plain link, not <Link>: `/auth/account` is served by the proxy
            and redirects to the provider's account page. */}
        {account && (
          <a href={account} className="btn btn-quiet mt-4">
            Mon compte
          </a>
        )}
        {/* The dashboard link is the fallback of an instance whose provider has
            no account page route: with one, it would be a second, staler way. */}
        {!account && dashboard && (
          <a href={dashboard} className="btn btn-quiet mt-4">
            Changer mon pseudo ou ma photo ↗
          </a>
        )}
      </div>

      <section className="mt-9">
        <h2 className="eyebrow mb-3">Que tu organises · {hosted.length}</h2>
        <EventList events={hosted} empty="Tu n'as encore rien organisé." />
      </section>

      <section className="mt-9">
        <h2 className="eyebrow mb-3">À venir · {answered.upcoming.length}</h2>
        <EventList
          events={answered.upcoming}
          empty="Aucune invitation en attente pour le moment."
        />
      </section>

      <section className="mt-9">
        <h2 className="eyebrow mb-3">Déjà passés · {answered.past.length}</h2>
        <EventList events={answered.past} empty="Rien dans tes archives." />
      </section>

      {/* POST, never GET, to the app's own `/auth/logout` (served by the
          proxy): an <img> tag on another site must not sign anyone out. It ends
          the session here, then at the provider — hence in every application. */}
      <form action="/auth/logout" method="post" className="border-line mt-10 border-t pt-5">
        <button
          type="submit"
          className="link text-muted hover:text-danger min-h-11"
        >
          Me déconnecter de toutes les applications
        </button>
      </form>
    </div>
  );
}
