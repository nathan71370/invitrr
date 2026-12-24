import "server-only";
import { and, eq } from "drizzle-orm";
import { db, ready } from "@/db";
import {
  type EventRow,
  events,
  rsvps,
  tricountInstallation,
  tricountMembers,
  users,
} from "@/db/schema";
import {
  type DuesSplit,
  dues,
  duesByUser,
  isStale,
  membershipPayload,
  parseDues,
  plan,
  shareLink,
} from "./tricount";
import { type Installation, TricountClient, newInstallation } from "./tricount-api";

/**
 * Tricount, the half that remembers: which tricount an event has, who is who
 * in it, and the last settlement plan read.
 *
 * Everything goes through one reconciliation, `syncTricount`: read the
 * tricount, add whoever said yes and is missing, store who owes whom. Creating
 * a tricount, an answer changing and a page being opened all end up there.
 */

/** One client per process: it carries the session token between calls. */
let client: Promise<TricountClient> | undefined;

function getClient(): Promise<TricountClient> {
  client ??= (async () => {
    await ready();
    const [stored] = await db.select().from(tricountInstallation).limit(1);
    let installation: Installation;

    if (stored) {
      installation = {
        appId: stored.appId,
        publicKeyPem: stored.publicKeyPem,
        deviceToken: stored.deviceToken,
      };
    } else {
      installation = newInstallation();
      await db.insert(tricountInstallation).values({
        id: 1,
        appId: installation.appId,
        publicKeyPem: installation.publicKeyPem,
      });
    }

    return new TricountClient(installation, async (deviceToken) => {
      await db.update(tricountInstallation).set({ deviceToken }).where(eq(tricountInstallation.id, 1));
    });
  })();
  // A failed start must not be remembered: the next call tries again.
  client.catch(() => {
    client = undefined;
  });
  return client;
}

async function displayName(userId: string): Promise<string> {
  const [row] = await db.select({ name: users.pseudo }).from(users).where(eq(users.id, userId)).limit(1);
  return row?.name ?? "Sans nom";
}

/**
 * Creates the event's tricount. Throws on failure, leaving the event as it
 * was or with a tricount whose members the next reading completes.
 */
export async function createTricount(event: EventRow): Promise<void> {
  if (event.tricountToken) return;
  const api = await getClient();

  const id = await api.createRegistry(event.title);
  const registry = await api.findRegistry(id);
  await db
    .update(events)
    .set({ tricountId: id, tricountToken: registry.token })
    .where(eq(events.id, event.id));

  // Tricount puts its creator in as "tricount participant": that is the host.
  const [first] = registry.members;
  if (first && event.hostUserId) {
    await db
      .insert(tricountMembers)
      .values({ eventId: event.id, userId: event.hostUserId, memberUuid: first.uuid })
      .onConflictDoNothing();
    await api.putMembers(
      id,
      membershipPayload(registry.members, [], {
        uuid: first.uuid,
        name: await displayName(event.hostUserId),
      }),
    );
  }

  await syncTricount({ ...event, tricountId: id, tricountToken: registry.token });
}

/** Reads the tricount, adds the missing "yes" answers, stores the dues. Throws. */
export async function syncTricount(event: EventRow): Promise<void> {
  if (!event.tricountToken || event.tricountId === null) return;
  const api = await getClient();
  let registry = await api.readRegistry(event.tricountToken);

  const [yes, mapped] = await Promise.all([
    db
      .select({ userId: rsvps.userId, name: users.pseudo })
      .from(rsvps)
      .innerJoin(users, eq(users.id, rsvps.userId))
      .where(and(eq(rsvps.eventId, event.id), eq(rsvps.status, "yes"))),
    db.select().from(tricountMembers).where(eq(tricountMembers.eventId, event.id)),
  ]);

  const additions = plan(
    registry,
    yes.map((row) => ({ userId: row.userId, name: row.name ?? "Sans nom" })),
    new Map(mapped.map((row) => [row.userId, row.memberUuid])),
  );

  if (additions.length > 0) {
    // The mapping is written before Tricount is told: a reading running at the
    // same moment then sends the same UUID instead of inventing a twin.
    for (const { userId, uuid } of additions) {
      await db
        .insert(tricountMembers)
        .values({ eventId: event.id, userId, memberUuid: uuid })
        .onConflictDoNothing();
    }
    const kept = await db.select().from(tricountMembers).where(eq(tricountMembers.eventId, event.id));
    const uuidOf = new Map(kept.map((row) => [row.userId, row.memberUuid]));
    const present = new Set(registry.members.map((m) => m.uuid));
    const added = additions
      .map((a) => ({ uuid: uuidOf.get(a.userId) ?? a.uuid, name: a.name }))
      .filter((a) => !present.has(a.uuid));

    if (added.length > 0) {
      await api.putMembers(event.tricountId, membershipPayload(registry.members, added));
      registry = await api.readRegistry(event.tricountToken);
    }
  }

  await db
    .update(events)
    .set({ tricountDues: JSON.stringify(dues(registry)), tricountSyncedAt: Date.now() })
    .where(eq(events.id, event.id));
}

async function reload(event: EventRow): Promise<EventRow> {
  const [row] = await db.select().from(events).where(eq(events.id, event.id)).limit(1);
  return row ?? event;
}

/**
 * For a page view: a fresh reading when the last one is old, within a few
 * seconds. Never throws — Tricount being slow or down leaves the page with
 * what it knew.
 */
export async function refreshIfStale(event: EventRow, now: number): Promise<EventRow> {
  if (!event.tricountToken || !isStale(event.tricountSyncedAt, now)) return event;
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("délai dépassé")), 4000);
    });
    const sync = syncTricount(event);
    // Past the timeout the reading carries on alone; its failure is its own.
    sync.catch(() => {});
    await Promise.race([sync, timeout]).finally(() => clearTimeout(timer));
    return await reload(event);
  } catch (cause) {
    console.error("[tricount] lecture impossible", cause);
    return event;
  }
}

/** After an answer changed. Never throws: an RSVP must not fail over this. */
export async function syncQuietly(event: EventRow): Promise<void> {
  if (!event.tricountToken) return;
  try {
    await syncTricount(event);
  } catch (cause) {
    console.error("[tricount] mise à jour des participants impossible", cause);
  }
}

export type DuesView = DuesSplit & {
  link: string;
  /** Null when Tricount was never read: only the link can be shown. */
  syncedAt: number | null;
};

/** `shown` is who the guest list displays: their debts are written on their row. */
export async function readDues(
  event: EventRow,
  userId: string,
  shown: string[],
): Promise<DuesView | null> {
  if (!event.tricountToken) return null;
  const snapshot = parseDues(event.tricountDues);
  const mapped = await db
    .select()
    .from(tricountMembers)
    .where(eq(tricountMembers.eventId, event.id));

  const split = snapshot
    ? duesByUser(
        snapshot,
        new Map(mapped.map((row) => [row.memberUuid, row.userId])),
        new Set(shown),
        userId,
      )
    : { byUser: {}, others: [] };

  return {
    ...split,
    link: shareLink(event.tricountToken),
    syncedAt: snapshot ? event.tricountSyncedAt : null,
  };
}
