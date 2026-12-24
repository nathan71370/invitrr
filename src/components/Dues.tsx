import { formatEuros } from "@/lib/tricount";
import type { DuesView } from "@/lib/tricount-sync";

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
 * Who owes whom, as last read from Tricount. Read-only: expenses are typed in
 * the Tricount app, one link away.
 */
export function Dues({ view, now }: { view: DuesView; now: number }) {
  return (
    <div className="surface-block sm:p-7">
      {view.syncedAt === null ? (
        <p className="text-muted text-pretty">
          Les comptes n&apos;ont pas encore pu être lus. Ils sont dans le tricount.
        </p>
      ) : view.lines.length === 0 ? (
        <p className="font-semibold">Tout le monde est quitte.</p>
      ) : (
        <ul className="space-y-2.5">
          {view.lines.map((line, index) => (
            <li
              key={index}
              className={`flex flex-wrap items-baseline justify-between gap-x-4 ${line.mine ? "font-semibold" : ""}`}
            >
              <span className="min-w-0 text-pretty">
                {line.mine === "from" ? (
                  <>Tu dois à {line.to}</>
                ) : line.mine === "to" ? (
                  <>{line.from} te doit</>
                ) : (
                  <>
                    {line.from} doit à {line.to}
                  </>
                )}
              </span>
              <span className="tabular-nums">{formatEuros(line.cents)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <a href={view.link} target="_blank" rel="noreferrer noopener" className="btn btn-quiet">
          Ouvrir le tricount ↗
        </a>
        {view.syncedAt !== null ? (
          <p className="text-muted text-sm">Mis à jour {ago(view.syncedAt, now)}</p>
        ) : null}
      </div>
    </div>
  );
}
