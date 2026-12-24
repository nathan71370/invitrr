import type { EventRow } from "@/db/schema";
import { googleCalendarUrl } from "@/lib/ics";

export function CalendarActions({
  event,
  origin,
}: {
  event: EventRow;
  origin: string;
}) {
  return (
    <div className="flex flex-wrap gap-2.5 sm:grid sm:grid-cols-2 sm:gap-x-4">
      <a
        href={`/api/e/${event.slug}/ics`}
        className="btn btn-quiet sm:w-full sm:justify-center"
        download
        data-testid="ics-download"
      >
        <span aria-hidden>↓</span> Apple / Outlook
      </a>
      <a
        href={googleCalendarUrl(event, origin)}
        target="_blank"
        rel="noreferrer noopener"
        className="btn btn-quiet sm:w-full sm:justify-center"
      >
        Google Agenda ↗
      </a>
    </div>
  );
}
