import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CalendarActions } from "@/components/CalendarActions";
import { Chat } from "@/components/Chat";
import { GuestList } from "@/components/GuestList";
import { PageTop } from "@/components/PageTop";
import { RsvpForm } from "@/components/RsvpForm";
import { ShareButton } from "@/components/ShareButton";
import { countdown, formatRange, zoneLabel } from "@/lib/datetime";
import { getEventBySlug, hostName, listRsvps } from "@/lib/events";
import { loadConversation } from "@/lib/messages";
import { findMine, rsvpClosed, tally } from "@/lib/rsvp";
import { requestTime } from "@/lib/clock";
import { AuthProblem } from "@/components/AuthProblem";
import { pageAuth } from "@/lib/session";
import { syncMembers } from "@/lib/accounts";
import { APP_NAME } from "@/lib/app";
import { getOrigin } from "@/lib/origin";
import { readAgo } from "@/lib/tricount";
import { readDues, refreshIfStale } from "@/lib/tricount-sync";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const event = await getEventBySlug(slug);
  if (!event) return { title: "Événement introuvable" };

  return {
    title: `${event.title} — ${APP_NAME}`,
    description: formatRange(event.startsAt, event.endsAt, event.allDay, event.timezone),
    openGraph: {
      title: event.title,
      description: [
        formatRange(event.startsAt, event.endsAt, event.allDay, event.timezone),
        event.location,
      ]
        .filter(Boolean)
        .join(" · "),
    },
  };
}

export default async function EventPage({ params }: Props) {
  const { slug } = await params;
  const found = await getEventBySlug(slug);
  if (!found) notFound();

  // Every page needs a session: the guest list is exactly the sort of thing a
  // stranger with a leaked link should not read.
  const auth = await pageAuth(`/e/${slug}`);
  if (auth.status !== "ok") {
    return <AuthProblem />;
  }
  const user = auth.user;

  // Avant de lire la liste : le cache local des pseudos et des photos se
  // remet à jour depuis le SSO, pour qu'un visage changé sur le dashboard se
  // voie ici tout de suite. Une panne du service n'empêche rien — la liste
  // s'affiche alors avec le dernier état connu.
  // The provider refusing the access token means the session ended there:
  // back to sign-in, like any signed-out visit.
  if ((await syncMembers(auth.accessToken)) === "signedOut") {
    redirect(`/login?next=${encodeURIComponent(`/e/${slug}`)}`);
  }

  // Alongside the rest, so a slow Tricount costs the page nothing extra until
  // its own short timeout.
  const [event, guests, host, origin, conversation] = await Promise.all([
    refreshIfStale(found, requestTime()),
    listRsvps(found.id),
    hostName(found),
    getOrigin(),
    loadConversation(found.id, user.id),
  ]);
  const duesView = await readDues(
    event,
    user.id,
    guests.map((guest) => guest.userId),
  );

  const counts = tally(guests);
  const mine = findMine(guests, user.id);
  const now = requestTime();
  const closed = rsvpClosed(event, now);
  const past = event.startsAt < now;
  const isHost = event.hostUserId === user.id;

  const when = formatRange(event.startsAt, event.endsAt, event.allDay, event.timezone);
  const publicUrl = `${origin}/e/${event.slug}`;

  return (
    <div className="col">
      <PageTop back={{ href: "/", label: "Mes événements" }} />

      {/* Ownership used to travel in a secret URL. Now that it lives on the
          account, the way in has to be visible — otherwise a host who closed
          the replies has no way back to reopen them. */}
      {isHost ? (
        <div className="surface-block mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-3">
          <p className="font-semibold">Tu organises cet événement</p>
          <div className="flex flex-wrap gap-2">
            <ShareButton
              url={publicUrl}
              title={event.title}
              text={`${event.title} — ${when}`}
              label="Inviter"
              className="btn btn-sm"
            />
            <Link href={`/e/${event.slug}/manage`} className="btn btn-quiet btn-sm">
              Gérer
            </Link>
          </div>
        </div>
      ) : null}

      <article>
        <p className="eyebrow">
          {past ? "Événement passé" : countdown(event.startsAt, now)}
          {host ? ` · organisé par ${isHost ? "toi" : host}` : ""}
        </p>

        <h1 className="title-xl mt-2 text-balance">{event.title}</h1>

        <dl className="border-line mt-6 grid gap-x-10 gap-y-5 border-t pt-5 sm:grid-cols-2">
          <div>
            <dt className="eyebrow">Quand</dt>
            <dd className="mt-1 text-[17px] leading-snug font-semibold first-letter:uppercase">
              {when}
              <span className="text-muted block text-sm font-normal">
                heure de {zoneLabel(event.timezone)}
              </span>
            </dd>
          </div>
          {event.location ? (
            <div>
              <dt className="eyebrow">Où</dt>
              <dd className="mt-1 text-[17px] leading-snug font-semibold">
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="decoration-muted hover:decoration-ink underline decoration-1 underline-offset-4"
                >
                  {event.location}
                </a>
                <span className="text-muted block text-sm font-normal">ouvrir l&apos;itinéraire ↗</span>
              </dd>
            </div>
          ) : null}
        </dl>

        {event.description ? (
          <p className="mt-6 max-w-2xl text-[17px] text-pretty whitespace-pre-line">
            {event.description}
          </p>
        ) : null}
      </article>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-12">
        <div className="min-w-0 space-y-8">
          <section className="surface-block sm:p-7">
            {closed ? (
              <div>
                <h2 className="subtitle">Les réponses sont closes</h2>
                <p className="text-muted mt-2">
                  {isHost
                    ? "La date limite que tu as fixée est passée. Modifie l'événement pour la repousser ou la retirer."
                    : "La date limite fixée par l'organisateur est passée. La liste ci-contre reste consultable."}
                </p>
                {isHost ? (
                  <Link href={`/e/${event.slug}/manage`} className="btn mt-5">
                    Modifier la date limite
                  </Link>
                ) : null}
              </div>
            ) : past ? (
              <div>
                <h2 className="subtitle">C&apos;est déjà passé</h2>
                <p className="text-muted mt-2">
                  Cet événement a eu lieu. Tu peux encore voir qui était de la partie.
                </p>
              </div>
            ) : (
              <>
                <h2 className="subtitle">
                  {mine ? `Bon retour, ${mine.name}` : "Tu viens ?"}
                </h2>
                {mine?.hostEditedAt ? (
                  <p className="aside mt-3 text-pretty">
                    L&apos;organisateur a modifié ta réponse. Si ce n&apos;est pas
                    ce que tu voulais, corrige-la ci-dessous — elle redeviendra la
                    tienne.
                  </p>
                ) : null}
                <div className="mt-4">
                  <RsvpForm slug={event.slug} mine={mine} />
                </div>
              </>
            )}
          </section>

          {/* Under the answer, not above it: the calendar matters once you
              have said yes, and on a phone it used to push the question down. */}
          {/* Every button the same width on a two-column grid, each under its
              own label: the calendar pair fills a row, the rest follow. */}
          <section className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
            {past ? null : (
              <div className="sm:col-span-2">
                <h2 className="eyebrow mb-2">Ajouter à mon calendrier</h2>
                <CalendarActions event={event} origin={origin} />
              </div>
            )}

            {event.immichShareUrl ? (
              <div>
                <h2 className="eyebrow mb-2">Album photo</h2>
                <a
                  href={event.immichShareUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="btn btn-quiet sm:w-full sm:justify-center"
                >
                  Voir et déposer des photos ↗
                </a>
              </div>
            ) : null}

            {duesView ? (
              <div>
                <h2 className="eyebrow mb-2">Les comptes</h2>
                <a
                  href={duesView.link}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="btn btn-quiet sm:w-full sm:justify-center"
                >
                  Ouvrir le tricount ↗
                </a>
                <p className="text-muted mt-2 text-sm">
                  {duesView.syncedAt === null
                    ? "Pas encore lus."
                    : `${
                        duesView.others.length === 0 &&
                        Object.keys(duesView.byUser).length === 0
                          ? "Tout le monde est quitte · "
                          : ""
                      }lus ${readAgo(duesView.syncedAt, now)}`}
                </p>
              </div>
            ) : null}
            <div>
              <h2 className="eyebrow mb-2">Faire passer</h2>
              <ShareButton
                url={publicUrl}
                title={event.title}
                text={`${event.title} — ${when}`}
                label="Partager le lien"
                className="btn btn-quiet sm:w-full sm:justify-center"
              />
            </div>
          </section>
        </div>

        <section>
          <h2 className="eyebrow mb-4">Qui sera là</h2>
          <GuestList guests={guests} counts={counts} mineId={mine?.id} dues={duesView} />
        </section>
      </div>

      <section className="mt-12">
        <h2 className="eyebrow mb-3">La conversation</h2>
        <Chat slug={event.slug} initial={conversation} canModerate={isHost} />
      </section>
    </div>
  );
}
