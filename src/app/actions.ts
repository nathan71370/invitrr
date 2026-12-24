"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, ready } from "@/db";
import { events, rsvps, tricountMembers } from "@/db/schema";
import { getEventBySlug, requireOwnedEvent } from "@/lib/events";
import { newId, slugify } from "@/lib/ids";
import { createSharedAlbum, immichConfigured, readImmichConfig } from "@/lib/immich";
import { rsvpClosed } from "@/lib/rsvp";
import { requireUser } from "@/lib/session";
import { tricountEnabled } from "@/lib/tricount";
import { createTricount, syncQuietly } from "@/lib/tricount-sync";
import {
  eventInputSchema,
  fieldErrors,
  guestRsvpSchema,
  rsvpInputSchema,
} from "@/lib/validation";
import { zonedToEpoch } from "@/lib/zoned";

export type FormState = { errors?: Record<string, string>; ok?: boolean };

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

function optional(form: FormData, key: string): string | null {
  const value = text(form, key).trim();
  return value || null;
}

/**
 * The form posts wall-clock strings plus the zone they were written in; the
 * database wants instants. Doing the conversion here — not in the browser —
 * is what lets a host in one zone edit an event pinned to another.
 */
function eventFieldsFrom(form: FormData, fallbackZone: string) {
  const timezone = text(form, "timezone").trim() || fallbackZone;
  const toEpoch = (key: string) => {
    const local = optional(form, key);
    return local === null ? null : zonedToEpoch(local, timezone);
  };

  return {
    title: text(form, "title"),
    description: optional(form, "description"),
    location: optional(form, "location"),
    startsAt: toEpoch("startsAt"),
    endsAt: toEpoch("endsAt"),
    rsvpDeadline: toEpoch("rsvpDeadline"),
    allDay: form.get("allDay") === "on",
    timezone,
  };
}

export async function createEvent(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  // Avoir accès à Invitrr suffit pour organiser : le droit est porté par le
  // SSO, et `requireUser` refuse quiconque ne l'a pas.
  const user = await requireUser("/");

  const parsed = eventInputSchema.safeParse(eventFieldsFrom(form, "Europe/Paris"));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  await ready();
  let slug = slugify(parsed.data.title);

  for (let attempt = 0; ; attempt++) {
    try {
      await db.insert(events).values({
        id: newId(),
        slug,
        hostUserId: user.id,
        ...parsed.data,
      });
      break;
    } catch (error) {
      // Slug collisions are rare but not impossible; retry with a fresh suffix.
      if (attempt >= 3) throw error;
      slug = slugify(parsed.data.title);
    }
  }

  if (form.get("immichAlbum") === "on") {
    await attachAlbum(slug, parsed.data.title, parsed.data.description);
  }

  redirect(`/e/${slug}/share`);
}

/**
 * Deliberately after the event exists and never inside the same failure path:
 * Immich being down must not stop anyone from inviting people. A failure is
 * recoverable from the manage page, where the same call is one button away.
 */
async function attachAlbum(
  slug: string,
  title: string,
  description: string | null,
): Promise<string | null> {
  try {
    const album = await createSharedAlbum(title, description ?? `Photos de « ${title} »`);
    await db
      .update(events)
      .set({ immichAlbumId: album.albumId, immichShareUrl: album.shareUrl })
      .where(eq(events.slug, slug));
    return null;
  } catch (cause) {
    console.error("[immich] création de l'album impossible", cause);
    return cause instanceof Error ? cause.message : "Création de l'album impossible.";
  }
}

/** Retry button on the manage page, and the way to add an album afterwards. */
export async function createAlbumForEvent(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const slug = text(form, "slug");
  const user = await requireUser(`/e/${slug}/manage`);
  const event = await requireOwnedEvent(slug, user.id);

  if (!immichConfigured(readImmichConfig())) {
    return { errors: { form: "Immich n'est pas configuré sur ce serveur." } };
  }
  if (event.immichShareUrl) return { ok: true };

  const failure = await attachAlbum(event.slug, event.title, event.description);
  if (failure) return { errors: { form: failure } };

  revalidatePath(`/e/${event.slug}`);
  revalidatePath(`/e/${event.slug}/manage`);
  return { ok: true };
}

/**
 * Creates the event's Tricount, with the host and everyone who said yes in it.
 * Also the retry: a failure leaves the event intact and the button in place.
 */
export async function createTricountForEvent(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const slug = text(form, "slug");
  const user = await requireUser(`/e/${slug}/manage`);
  const event = await requireOwnedEvent(slug, user.id);

  if (!tricountEnabled()) {
    return { errors: { form: "Tricount n'est pas activé sur ce serveur." } };
  }

  if (!event.tricountToken) {
    try {
      await createTricount(event);
    } catch (cause) {
      console.error("[tricount] création impossible", cause);
      return {
        errors: {
          form: "Tricount n'a pas répondu comme prévu. Réessaie dans un instant.",
        },
      };
    }
  }

  revalidatePath(`/e/${event.slug}`);
  revalidatePath(`/e/${event.slug}/manage`);
  return { ok: true };
}

export async function submitRsvp(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const slug = text(form, "slug");
  const user = await requireUser(`/e/${slug}`);

  const event = await getEventBySlug(slug);
  if (!event) return { errors: { form: "Cet événement n'existe plus." } };

  if (rsvpClosed(event)) {
    return { errors: { form: "Les réponses sont closes pour cet événement." } };
  }

  const parsed = rsvpInputSchema.safeParse({
    status: text(form, "status"),
    plusOnes: text(form, "plusOnes") || 0,
    message: optional(form, "message"),
  });

  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const now = Date.now();
  const { status, plusOnes, message } = parsed.data;
  // "no" carries no head count: keep the data honest rather than trusting the
  // form to have hidden the field.
  const heads = status === "yes" ? plusOnes : 0;

  await db
    .insert(rsvps)
    .values({
      id: newId(),
      eventId: event.id,
      userId: user.id,
      status,
      plusOnes: heads,
      message,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [rsvps.eventId, rsvps.userId],
      // Answering for yourself clears the host's mark: the answer is yours again.
      set: { status, plusOnes: heads, message, hostEditedAt: null, updatedAt: now },
    });

  // A new "yes" joins the Tricount; nobody ever leaves it.
  if (status === "yes") await syncQuietly(event);

  revalidatePath(`/e/${slug}`);
  return { ok: true };
}

export async function withdrawRsvp(form: FormData): Promise<void> {
  const slug = text(form, "slug");
  const user = await requireUser(`/e/${slug}`);

  const event = await getEventBySlug(slug);
  if (!event || rsvpClosed(event)) return;

  await db
    .delete(rsvps)
    .where(and(eq(rsvps.eventId, event.id), eq(rsvps.userId, user.id)));

  revalidatePath(`/e/${slug}`);
}

/**
 * The host answering on someone's behalf — for the friend who says it out loud
 * and never opens the link.
 *
 * The change is stamped rather than silent. Someone who finds their own answer
 * flipped without explanation has no way to tell a mistake from a bug, and the
 * guest page says who changed it.
 */
export async function setGuestRsvp(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const slug = text(form, "slug");
  const user = await requireUser(`/e/${slug}/manage`);
  const event = await requireOwnedEvent(slug, user.id);

  const rsvpId = text(form, "rsvpId");
  const parsed = guestRsvpSchema.safeParse({
    status: text(form, "status"),
    plusOnes: text(form, "plusOnes") || 0,
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const { status, plusOnes } = parsed.data;
  const now = Date.now();

  await db
    .update(rsvps)
    .set({
      status,
      plusOnes: status === "yes" ? plusOnes : 0,
      hostEditedAt: now,
      updatedAt: now,
    })
    .where(and(eq(rsvps.id, rsvpId), eq(rsvps.eventId, event.id)));

  if (status === "yes") await syncQuietly(event);

  revalidatePath(`/e/${event.slug}`);
  revalidatePath(`/e/${event.slug}/manage`);
  return { ok: true };
}

/** Removes someone's answer entirely; they can always answer again. */
export async function removeGuestRsvp(form: FormData): Promise<void> {
  const slug = text(form, "slug");
  const user = await requireUser(`/e/${slug}/manage`);
  const event = await requireOwnedEvent(slug, user.id);

  await db
    .delete(rsvps)
    .where(and(eq(rsvps.id, text(form, "rsvpId")), eq(rsvps.eventId, event.id)));

  revalidatePath(`/e/${event.slug}`);
  revalidatePath(`/e/${event.slug}/manage`);
}

export async function updateEvent(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const slug = text(form, "slug");
  const user = await requireUser(`/e/${slug}/manage`);
  const event = await requireOwnedEvent(slug, user.id);

  const parsed = eventInputSchema.safeParse(eventFieldsFrom(form, event.timezone));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  await db.update(events).set(parsed.data).where(eq(events.id, event.id));

  revalidatePath(`/e/${event.slug}`);
  revalidatePath(`/e/${event.slug}/manage`);
  return { ok: true };
}

export async function deleteEvent(form: FormData): Promise<void> {
  const slug = text(form, "slug");
  const user = await requireUser(`/e/${slug}/manage`);
  const event = await requireOwnedEvent(slug, user.id);

  // The Tricount itself is left alone: the money in it outlives the invitation.
  await db.delete(tricountMembers).where(eq(tricountMembers.eventId, event.id));
  await db.delete(rsvps).where(eq(rsvps.eventId, event.id));
  await db.delete(events).where(eq(events.id, event.id));

  redirect("/?deleted=1");
}
