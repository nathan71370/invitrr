import { Avatar } from "./Avatar";
import type { RsvpStatus } from "@/db/schema";
import type { RsvpView, Tally } from "@/lib/rsvp";
import { formatEuros } from "@/lib/tricount";
import type { DuesView } from "@/lib/tricount-sync";

const GROUPS: { status: RsvpStatus; title: string; mark: string }[] = [
  { status: "yes", title: "Présents", mark: "✓" },
  { status: "maybe", title: "Peut-être", mark: "?" },
  { status: "no", title: "Absents", mark: "✕" },
];

function ago(then: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - then) / 60_000));
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  return `il y a ${days} jour${days > 1 ? "s" : ""}`;
}

/**
 * The way into the event's Tricount, above the guests. Who owes what is
 * written on each guest's row; only debts of people the list does not show
 * are spelled out here.
 */
function Tricount({ dues, now }: { dues: DuesView; now: number }) {
  const settled =
    dues.syncedAt !== null && dues.others.length === 0 && Object.keys(dues.byUser).length === 0;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <a href={dues.link} target="_blank" rel="noreferrer noopener" className="btn btn-quiet">
          Ouvrir le tricount ↗
        </a>
        <p className="text-muted text-sm">
          {dues.syncedAt === null
            ? "Les comptes n'ont pas encore pu être lus."
            : `${settled ? "Tout le monde est quitte · " : ""}comptes lus ${ago(dues.syncedAt, now)}`}
        </p>
      </div>
      {dues.others.length > 0 ? (
        <ul className="text-muted text-sm">
          {dues.others.map((line, index) => (
            <li key={index}>
              {line.from} doit {formatEuros(line.cents)} à {line.to}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function GuestList({
  guests,
  counts,
  mineId,
  dues,
  now,
}: {
  guests: RsvpView[];
  counts: Tally;
  mineId?: string | null;
  /** The event's Tricount, when it has one. */
  dues?: DuesView | null;
  now: number;
}) {
  if (guests.length === 0) {
    return (
      <div className="space-y-7">
        {dues ? <Tricount dues={dues} now={now} /> : null}
        <p className="aside">
          Personne n&apos;a encore répondu. Sois le premier à te prononcer.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {dues ? <Tricount dues={dues} now={now} /> : null}

      {/* The app's one coloured element: how many people are coming. */}
      <p className="heads">
        <span className="sticker">{counts.heads}</span>
        <span>{counts.heads > 1 ? "personnes attendues" : "personne attendue"}</span>
        {counts.maybe > 0 ? <small>· {counts.maybe} en attente</small> : null}
      </p>

      {/* A long list keeps its own height and scrolls, so that what comes
          after it — the conversation — stays within reach. */}
      <div className="guest-scroll space-y-7">
        {GROUPS.map(({ status, title, mark }) => {
          const group = guests.filter((guest) => guest.status === status);
          if (group.length === 0) return null;

          return (
            <section key={status}>
              <h3 className="eyebrow flex items-center gap-2">
                <span className="mark" data-status={status} aria-hidden>
                  {mark}
                </span>
                {/* Companions count: « Présents · 13 » under « 16 attendues »
                    read as three people gone missing. */}
                {title} · {status === "yes" ? counts.heads : group.length}
                {status === "yes" && counts.heads > group.length ? (
                  <span className="hint">
                    dont {counts.heads - group.length} accompagnant
                    {counts.heads - group.length > 1 ? "s" : ""}
                  </span>
                ) : null}
              </h3>
              <ul className="mt-3 space-y-3.5">
                {group.map((guest) => (
                  <li key={guest.id} className="flex items-start gap-3.5">
                    <Avatar
                      name={guest.name}
                      photo={guest.photo}
                      size={40}
                      mine={guest.id === mineId}
                    />
                    <div className="min-w-0 pt-0.5">
                      <p className="leading-tight font-semibold">
                        {guest.name}
                        {guest.plusOnes > 0 ? (
                          <span className="text-muted font-normal">
                            {" "}
                            + {guest.plusOnes}
                          </span>
                        ) : null}
                        {guest.id === mineId ? (
                          <span className="tag ml-2 align-middle">toi</span>
                        ) : null}
                      </p>
                      {guest.message ? (
                        <p className="text-muted text-sm text-pretty">
                          « {guest.message} »
                        </p>
                      ) : null}
                      {dues?.byUser[guest.userId]?.owes.map((debt, index) => (
                        <p key={index} className="mt-0.5 text-sm font-semibold">
                          doit {formatEuros(debt.cents)} à {debt.toMe ? "toi" : debt.to}
                        </p>
                      ))}
                      {dues?.byUser[guest.userId]?.owed ? (
                        <p className="text-muted mt-0.5 text-sm">
                          à recevoir : {formatEuros(dues.byUser[guest.userId].owed)}
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
