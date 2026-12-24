import { deleteEvent, updateEvent } from "@/app/actions";
import { AlbumButton } from "@/components/AlbumButton";
import { TricountButton } from "@/components/TricountButton";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { CopyField } from "@/components/CopyField";
import { GuestAdminList } from "@/components/GuestAdminList";
import { PageTop } from "@/components/PageTop";
import { EventForm } from "@/components/EventForm";
import { ShareButton } from "@/components/ShareButton";
import { listRsvps, requireOwnedEvent } from "@/lib/events";
import { AuthProblem } from "@/components/AuthProblem";
import { pageAuth } from "@/lib/session";
import { tally } from "@/lib/rsvp";
import { immichConfigured, readImmichConfig } from "@/lib/immich";
import { getOrigin } from "@/lib/origin";
import { shareLink, tricountEnabled } from "@/lib/tricount";
import { epochToLocalInput } from "@/lib/zoned";

export const metadata = { robots: { index: false } };

export default async function ManagePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const auth = await pageAuth(`/e/${slug}/manage`);
  if (auth.status !== "ok") {
    return <AuthProblem />;
  }
  const user = auth.user;
  const [event, origin] = await Promise.all([
    requireOwnedEvent(slug, user.id),
    getOrigin(),
  ]);

  const guests = await listRsvps(event.id);
  const counts = tally(guests);

  const publicUrl = `${origin}/e/${event.slug}`;
  const total = counts.yes + counts.maybe + counts.no;

  return (
    <div className="col">
      <PageTop back={{ href: `/e/${event.slug}`, label: <>Retour à la page de l&apos;événement</> }} />

      <div>
        <p className="eyebrow">Gérer l&apos;événement</p>
        <h1 className="title mt-1">{event.title}</h1>
        {/* The app's one coloured element: how many people are coming. */}
        <p className="text-muted mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="sticker">{counts.heads}</span>
          <span className="text-ink font-semibold">
            présent{counts.heads > 1 ? "s" : ""}
          </span>
          <span>
            {counts.heads > counts.yes
              ? `(dont ${counts.heads - counts.yes} accompagnant${counts.heads - counts.yes > 1 ? "s" : ""}) `
              : ""}
            · {counts.maybe} peut-être · {counts.no} absent{counts.no > 1 ? "s" : ""}
          </span>
        </p>
      </div>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-12">
        <section className="surface-block self-start sm:p-7">
          <h2 className="subtitle mb-5">Les informations</h2>
          <EventForm
            action={updateEvent}
            submitLabel="Enregistrer"
            hidden={{ slug: event.slug }}
            timezone={event.timezone}
            detectTimezone={false}
            initial={{
              title: event.title,
              description: event.description ?? "",
              location: event.location ?? "",
              startLocal: epochToLocalInput(event.startsAt, event.timezone, event.allDay),
              endLocal: event.endsAt
                ? epochToLocalInput(event.endsAt, event.timezone, event.allDay)
                : "",
              deadlineLocal: event.rsvpDeadline
                ? epochToLocalInput(event.rsvpDeadline, event.timezone, false)
                : "",
              allDay: event.allDay,
            }}
          />
        </section>

        <div className="min-w-0 space-y-9">
          {/* First on a phone: inviting people is why a host comes back here. */}
          <section>
            <CopyField
              label="Lien à partager"
              hint="celui que reçoivent tes invités"
              value={publicUrl}
            />
            <ShareButton
              url={publicUrl}
              title={event.title}
              label="Envoyer le lien"
              className="btn btn-quiet mt-3"
            />
          </section>

          <section>
            <h2 className="eyebrow mb-2">Les réponses · {guests.length}</h2>
            <GuestAdminList guests={guests} slug={event.slug} />
          </section>

          <section>
            <h2 className="eyebrow mb-3">Album photo</h2>
            {event.immichShareUrl ? (
              <a
                href={event.immichShareUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="btn btn-quiet"
              >
                Ouvrir l&apos;album ↗
              </a>
            ) : immichConfigured(readImmichConfig()) ? (
              <AlbumButton slug={event.slug} />
            ) : (
              <p className="text-muted text-sm">
                Immich n&apos;est pas configuré sur ce serveur.
              </p>
            )}
          </section>

          {event.tricountToken ? (
            <section>
              <h2 className="eyebrow mb-3">Tricount</h2>
              <a
                href={shareLink(event.tricountToken)}
                target="_blank"
                rel="noreferrer noopener"
                className="btn btn-quiet"
              >
                Ouvrir le tricount ↗
              </a>
            </section>
          ) : tricountEnabled() ? (
            <section>
              <h2 className="eyebrow mb-3">Tricount</h2>
              <TricountButton slug={event.slug} />
            </section>
          ) : null}

          <form action={deleteEvent} className="border-line border-t pt-6">
            <input type="hidden" name="slug" value={event.slug} />
            <h2 className="eyebrow">Zone sans retour</h2>
            <p className="text-muted mt-2 mb-4 text-sm text-pretty">
              Supprimer l&apos;événement efface aussi{" "}
              {total === 0
                ? "la conversation"
                : `les ${total} réponse${total > 1 ? "s" : ""} reçue${total > 1 ? "s" : ""}`}
              . Le lien partagé cessera de fonctionner immédiatement.
              {event.tricountToken ? " Le tricount, lui, reste ouvert." : ""}
            </p>
            <ConfirmSubmit
              label="Supprimer l'événement"
              confirmLabel="Oui, supprimer définitivement"
              className="btn btn-danger-quiet"
            />
          </form>
        </div>
      </div>
    </div>
  );
}
