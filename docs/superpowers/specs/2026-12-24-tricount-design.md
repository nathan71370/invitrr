# Tricount on an event — Design

## Why

The host usually buys for everyone, a few guests bring things too, and the
group opens a Tricount to split it. Today that Tricount is created by hand,
its participants typed one by one, and nobody sees what they owe without
opening the app. The event already knows who comes.

## What

- The host, and only the host, creates the Tricount with one button on the
  manage page. It carries the event's title, in euros.
- Participants: the host and everyone who answered "yes" at that moment.
  Someone who answers "yes" later is added on the next sync. Nobody is ever
  removed. Companions ("+1") are not participants.
- The event page writes what each person owes on their row of the guest list
  ("doit 12,40 € à Nathan"), from the few payments that clear all debts. The
  link to the Tricount sits above the list, with when it was last read. Debts
  of members the list does not show (added by hand in the app) are spelled
  out under the link. (Revised the day of release: it first was a separate
  "Les comptes" block, which a long guest list pushed out of sight.)
- The guest list is bounded in height and scrolls on its own, so a long one
  no longer hides the conversation.
- Expenses are entered in the Tricount app. Invitrr only reads.

Non-goals: entering expenses from Invitrr, notifications or reminders,
currencies other than the euro, deleting the Tricount with the event.

Anti-goal: Tricount being down, slow or blocked must never break or slow an
event page beyond a short timeout, nor stop anyone from inviting people.

## Constraints

Tricount has no official API. This uses the private API of the mobile app
(`api.tricount.bunq.com`), as documented by the MIT-licensed
`elrandar/tricount-api` Python client. bunq can change or block it at any
time, so:

- the feature is off unless `TRICOUNT_ENABLED=1`;
- the User-Agent it must imitate can be overridden with `TRICOUNT_USER_AGENT`
  without a release;
- every failure degrades to the last known state plus the link.

Since 2026-12-19 an installation registers once and later logins need the
device token returned by that first registration: it must be persisted.

## Approaches

1. **Port the few calls to TypeScript inside Invitrr** — chosen. Four calls
   (log in, create, update members, read), next to `lib/immich.ts`; the app
   stays one container. Cost: when bunq changes something, the fix is ours.
2. A Python sidecar running the library as is. Upstream fixes would arrive by
   dependency updates, but a second container for four calls is too much for
   a small public app.
3. An expense split built into Invitrr. Never breaks, but the group already
   uses the Tricount app to type expenses; refused by the owner.

## How

- `lib/tricount.ts` — pure parts (parse a registry, balances in cents,
  settlement plan, membership payload) and the HTTP client.
- One installation per server, in table `tricount_installation` (app id,
  public key, device token). The session token lives in memory and is
  renewed on 401.
- `events` gains `tricount_id`, `tricount_token`, `tricount_dues` (JSON
  snapshot) and `tricount_synced_at`.
- `tricount_members` maps `(event_id, user_id)` to the member UUID, which
  Invitrr generates itself when it adds someone.
- One reconciliation path, `syncTricount(event)`: read the registry, add the
  missing "yes" answers (resending every existing member unchanged, read
  fresh), compute the dues, store the snapshot. It runs on creation, after an
  RSVP change, and on an event page view when the snapshot is older than
  one minute, bounded by a 4 s timeout.
- The member Tricount creates by default ("tricount participant") is renamed
  to the host.

## Left to the builder

Wording, exact layout of the block within the existing Inkrr styles.
