<div align="center">

<img src="public/icons/icon-192.png" width="96" alt="" />

# Invitrr

**Create an event, share a link.**

Your guests say whether they are coming, add it to their calendar in one click, and find their answer again from any device, without an account.

[![Docker image](https://github.com/nathan71370/invitrr/actions/workflows/docker.yml/badge.svg)](https://github.com/nathan71370/invitrr/actions/workflows/docker.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-black)](LICENSE)

<a href="https://buymeacoffee.com/AzRoDoRzA"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="40"></a>

</div>

![The list of upcoming events, each with the number of people coming, next to the form that creates one](docs/screenshots/home-light.png)

## What it does

- **An event in thirty seconds**: a title and a date; the place, a word for the guests, an end time and a reply deadline are optional.
- **One link to share**: guests answer with one press (coming, maybe, not coming), say how many they bring, and can change their mind from any device.
- **Who is coming, at a glance**: the number of people expected on every event, and the guest list with everyone's note.
- **A conversation per event**: who brings what, at what time; with reactions.
- **In the calendar**: an `.ics` file for Apple Calendar and Outlook, and a Google Calendar link.
- **For the host**: edit the event, correct an answer on someone's behalf, attach a shared Immich photo album.
- **Who owes whom**: the host opens a Tricount for the event in one click, with everyone who is coming already in it; the event page shows the payments that settle the accounts.
- Light and dark themes, designed for phones, installable as an app. The interface is in French.

| An event's page | Dark theme | On a phone |
| --- | --- | --- |
| ![An event's page: the answer in one press, the guest list and the number of people expected](docs/screenshots/event.png) | ![The list of events in the dark theme](docs/screenshots/home-dark.png) | ![The list of events on a phone, with the tab bar at the bottom](docs/screenshots/phone.png) |

## Install

All you need is Docker, and an **OpenID Connect provider** for sign-in
(Authentik, Keycloak, Pocket ID, Authelia…). The image is prebuilt for
`linux/amd64` and `linux/arm64`, and published as `ghcr.io/nathan71370/invitrr`:
nothing to clone or build.

```bash
docker run -d --name invitrr -p 3000:3000 -v invitrr-data:/app/data \
  -e APP_URL=http://localhost:3000 \
  -e OIDC_ISSUER=https://auth.example.com \
  -e OIDC_CLIENT_ID=convier \
  -e OIDC_CLIENT_SECRET=... \
  ghcr.io/nathan71370/invitrr:latest
```

Then open http://localhost:3000. Register at the provider the redirect URI
`<APP_URL>/auth/callback` and the post-logout redirect URI `<APP_URL>/`. The
variables are listed under [Deployment](#deployment); all the data lives in
the `/app/data` volume.

The [`compose.yaml`](compose.yaml) of this repository builds the image from
source behind Traefik instead: see [Deploying on Komodo](#deploying-on-komodo).

## Getting started

```bash
git clone https://github.com/nathan71370/invitrr.git
```

Invitrr delegates sign-in to an OpenID Connect provider, through the
[oidc-app-auth](https://github.com/nathan71370/oidc-app-auth) package. Locally,
you therefore need to run the provider alongside it (see its README), declare
the `convier` client there with the redirect address
`http://localhost:3000/auth/callback` and the post-logout address
`http://localhost:3000/`, then in `.env.local`:

```
APP_URL=http://localhost:3000
OIDC_ISSUER=http://localhost:3100
OIDC_CLIENT_ID=convier
OIDC_CLIENT_SECRET=...
OIDC_SCOPES="openid profile email groups"
DASHBOARD_URL=http://dashboard.localhost:3200
```

```bash
npm install && npx next dev -p 3000
```

Open `http://localhost:3000`. Without these variables, the server refuses to
start and names the one that is missing.

To look at the app without an identity provider, set `AUTH_MODE=none`: there
is no sign-in and everyone is the same local person (`NO_AUTH_NAME` picks the
name shown). It is refused in production unless `ALLOW_NO_AUTH=1` is set too.

```bash
npm test        # unit tests (node --test)
npm run build   # production build
npm run lint
```

## How it works

Sign-in goes through OpenID Connect with the identity service shared by the
whole domain: a single login for Invitrr, the dashboard and the other
applications. `src/proxy.ts` serves `/auth/login`, `/auth/callback`,
`/auth/logout` and `/auth/account` (the "Mon compte" link of the profile page,
which leads to the provider's account page when it announces one), renews the session and sends anyone who has none to the
sign-in page; Invitrr's session lives in its own encrypted cookie.
An answer belongs to a person, not to a browser — you answer from your phone
and correct it from your computer.

**Access is managed in the SSO admin.** To open Invitrr to someone, give one
of their groups the right to the `convier` application. Having that right is
enough to answer invitations **and** to create them. It is the provider that
turns away, on its own page, someone Invitrr is not open to.

A local account is tied to a person by the numeric identifier of their account
in the SSO (the token's `sub`, stored in `users.auth_user_id`). The e-mail
address is used only once, to attach an account created before the SSO that
has no identifier yet; an account already attached to someone else is never
taken over this way.

The display name and the photo belong to the SSO account and are changed on
the dashboard; they then show up everywhere. Invitrr only keeps a cached copy
(`users.pseudo`, `users.avatar_path`), refreshed on every visit and every time
an event is displayed. It is used to show someone who has left the application
rather than make them vanish from a list.

Photos are served by the SSO itself, on its own origin, to anyone who is
signed in. If an image cannot load — expired session, service momentarily
unreachable — the avatar falls back to the initials.

Two states must never be confused: **without a session**, you are sent to the
sign-in page (401 in JSON on API routes); **service unreachable** when the
session is being renewed, you get a clear message (and 503 on API routes),
never a redirect to a login page that would not answer.

The following are still served without a session: the `/api/health` probe,
`/login` (which only redirects) and the files of the installable application
(manifest, service worker, offline page, icons) — see
`src/auth/public-path.ts`.

## Switching to the shared identity provider

> History: this section describes the first switch, back in the days of the
> shared cookie. Sign-in has since moved to OpenID Connect (see above); only
> step 4, the photo upload, is still usable as is.

Order matters: Invitrr cannot display photos that the service does not serve
yet.

**1.** Redeploy the identity provider, then the dashboard. The first can now
store and serve profile photos, the second lets people change them.

**2.** In the SSO admin, add the `convier` application to the catalogue and
open it to the relevant groups. Without that right, everyone — except
administrators — will see « Invitrr ne t'est pas encore ouvert » ("Invitrr is
not open to you yet").

**3.** In Invitrr's Komodo Stack, remove `AUTH_SECRET`,
`WHITELIST_HOST_FILE` and the `SMTP_*` variables, which are no longer needed,
then redeploy.

**4.** Upload the photos that Invitrr used to store itself to the service. The
script reads the old columns, which stay in the database after the switch:

```bash
docker exec <convier> node scripts/export-photos.mjs > /tmp/photos.json
docker cp /tmp/photos.json <auth-provider>:/tmp/photos.json
docker exec <auth-provider> node --import ./tests/register-ts.mjs scripts/import-avatars.ts /tmp/photos.json
docker exec <auth-provider> rm /tmp/photos.json && rm /tmp/photos.json
```

Accounts are matched **by e-mail address**, and the import leaves untouched an
account that already has a photo. Delete the file afterwards: it contains
faces.

Each existing account is attached to its SSO identity on its first sign-in, by
its address: answers, messages and hosted events remain theirs. Those who have
not signed in again yet keep the first name they had given.

The `sessions` and `login_codes` tables of the old sign-in stay in the
database, inert. They are no longer created on a fresh database.

## Migrating from the version without accounts

Earlier answers belonged to browsers and have no e-mail address. Nothing is
destroyed: the `guests` table becomes an archive.

Back up the volume first — thirty seconds, and everything else becomes
recoverable:

```bash
docker run --rm -v convier-data:/data -v "$PWD":/backup alpine \
  cp /data/local.db /backup/convier-$(date +%F).db
```

**1.** Deploy. The new tables, the `guests.email` and `guests.migrated_at`
columns, and the rebuild of `events` without `admin_token` happen at startup.

**2.** List the answers to attach, with the name the person had given:

```bash
docker exec <container> node -e '
const {createClient}=require("/app/node_modules/@libsql/client");
createClient({url:"file:/app/data/local.db"})
  .execute("select g.id, g.name, e.title from guests g join events e on e.id=g.event_id where g.migrated_at is null order by g.name")
  .then(r=>{r.rows.forEach(x=>console.log(`${x.id}\t${x.name}\t${x.title}`));process.exit(0)});'
```

**3.** Fill in the addresses, by completing the list of pairs:

```bash
docker exec <container> node -e '
const {createClient}=require("/app/node_modules/@libsql/client");
const c=createClient({url:"file:/app/data/local.db"});
const pairs = [
  ["g1","guest1@example.com"],
  ["g2","guest2@example.com"],
];
(async()=>{ for (const [id,email] of pairs) {
  await c.execute({sql:"update guests set email=? where id=?",args:[email,id]});
} console.log("done"); process.exit(0); })();'
```

**4.** Restart the container. Every row that has an address becomes an account
and an answer; the others stay in `guests`, untouched. The logs say how many
were promoted.

**5.** Claim the earlier events, which have no owner and which nobody could
therefore administer. Do this after signing in once, so that your account
exists:

```bash
docker exec <container> node -e '
const {createClient}=require("/app/node_modules/@libsql/client");
const c=createClient({url:"file:/app/data/local.db"});
const EMAIL="you@example.com";
(async()=>{
  const u=await c.execute({sql:"select id from users where email=?",args:[EMAIL]});
  if(!u.rows.length){console.log("sign in once first");process.exit(1);}
  const r=await c.execute({sql:"update events set host_user_id=? where host_user_id is null",args:[u.rows[0].id]});
  console.log("events claimed:", r.rowsAffected); process.exit(0);
})();'
```

Step 3 can be repeated as you go: the promotion is idempotent, and an answer
withdrawn afterwards is not resurrected by a restart.

If you restore a backup into the volume, hand ownership back to the
container's user, otherwise the application will refuse to start:

```bash
docker run --rm -v convier-data:/data alpine chown -R 1000:1000 /data
```

## Immich photo albums

Setting `IMMICH_URL` and `IMMICH_API_KEY` makes a checkbox appear when
creating an event, and a button on the administration page for events already
created. The album is created with a public link that allows uploads, shown to
all guests on the event page.

The album is created **after** the event: an Immich outage never prevents
inviting people, and the administration button is then used to retry.

## Tricount

Setting `TRICOUNT_ENABLED=1` adds a button to the administration page that
creates a [Tricount](https://tricount.com) for the event: it carries the
event's title, and the host and everyone who answered "yes" are its
participants. Whoever answers "yes" later is added too; nobody is ever
removed. Expenses are typed in the Tricount app, and the event page shows
every guest the few payments that settle the accounts, read again at most
once a minute.

Tricount has no public API. This goes through the private API of its mobile
app, which is **unofficial**: it can change or be blocked without notice, and
using it is at your own risk. Invitrr is not affiliated with Tricount or
bunq. Everything is built so that a failure costs nothing: the event page
keeps the last accounts it read and the link to the Tricount. If Tricount
answers "Please update your app", set `TRICOUNT_USER_AGENT` to the string a
current version of the app announces.

Invitrr signs in to Tricount as one anonymous installation per server, kept
in its database: keep the data volume, or Invitrr can no longer add
participants to the Tricounts it created.

The calendar button offers an `.ics` file (Apple Calendar, Outlook,
Thunderbird) and a Google Calendar link. The `UID` of the `.ics` file is
stable: downloading it again after a change updates the entry instead of
creating a second one.

## Installable application

Invitrr installs on the home screen: "Install app" in Chrome, or Share → "Add
to Home Screen" in Safari. The manifest is `src/app/manifest.ts`, the icons
are rendered from a single drawing, `public/icons/icon.svg` (192, 512 and
180 px; the maskable one with the glyph scaled to 0.8).

The service worker (`public/sw.js`) is deliberately cautious: it only caches
hashed build files and icons, **never a page or an API response**. All of them
depend on the session and change from one minute to the next; a stale guest
list would be worse than an error. Without network, a « Pas de connexion »
("No connection") page replaces the blank screen. It is only registered in
production, so as not to get in the way of hot reloading.

To publish a version of the service worker that changes what it caches,
increment `CACHE` (`convier-v2` → `v3`): the old cache is deleted on
activation.

## Time zones

Dates are stored as absolute instants (epoch milliseconds) and the event's
IANA time zone is kept separately. The conversion between wall-clock time and
instant is done **on the server** (`src/lib/zoned.ts`), including across
daylight saving time changes. In practice: a host in Tokyo editing a Paris
event sees and enters Paris times.

## Structure

```
src/
  app/            pages (App Router) and Server Actions
  components/     interface — never talks to the database
  db/             Drizzle schema and libSQL client
  lib/            pure functions: ics, time zones, validation, photo,
                  allowlist, codes, migration, Immich and Tricount clients
```

Each module in `lib/` has a single responsibility and its own tests. Pages are
server components that read the database directly; mutations go through
Server Actions. The only API route is the one that serves the `.ics` file,
because it has to answer with its own headers.

## Deploying on Komodo

The repository contains everything a Komodo Stack needs at its root:
`compose.yaml` and the `Dockerfile` it references. In **Git repo** mode, Komodo
clones the repository on the server then runs compose from that clone — so
`build: context: .` finds the Dockerfile and Komodo builds the image itself.
No external registry is needed.

Stack configuration:

| Field | Value |
|---|---|
| Mode | Git repo |
| Repo / Branch | your repository, `main` |
| Run directory | `.` (repository root) |
| File paths | `compose.yaml` |

In the Stack's **Environment** field — Komodo writes it to a `.env` that it
passes to compose via `--env-file`:

```
CONVIER_HOST=invitrr.example.com
OIDC_ISSUER=https://auth.example.com
IMMICH_URL=...
IMMICH_API_KEY=...
```

```
OIDC_CLIENT_SECRET=...
```

`OIDC_CLIENT_SECRET` is required: without it, compose refuses to start the
Stack. It is the secret of the `convier` client declared with the provider,
with the redirect address `https://<CONVIER_HOST>/auth/callback` and the
post-logout address `https://<CONVIER_HOST>/`. `OIDC_ISSUER` (the provider's public address, `https://auth.example.com`) is
required too. The other sign-in variables have default values (`APP_URL`
derived from `CONVIER_HOST`, client `convier`).
Invitrr reaches the provider through its public address only.

This host name feeds both the Traefik routing rule and `SITE_URL`, the public
origin used for the links shown to the host and for the URL written into the
`.ics`. Deriving them from a single variable avoids the painful case where the
proxy serves one domain while the app sends links to another. If the public
origin has to differ from `https://CONVIER_HOST`, set `SITE_URL` explicitly:
it takes precedence.

This field accepts interpolation of Komodo Variables and Secrets with the
double-bracket syntax, if you prefer to centralise the value:

```
CONVIER_HOST=[[CONVIER_HOST]]
```

### Traefik

The service attaches to the external `traefik` network and carries the routing
labels; it publishes **no port** on the host. Traefik reaches it over the
docker network on port 3000, which avoids exposing the app in plain HTTP next
to the HTTPS served by the proxy. The network must exist on the server:

```bash
docker network create traefik   # if not already done
```

The named volume `convier-data` mounted on `/app/data` holds the SQLite
database. It is the only thing not to lose: redeployments and image updates
leave it untouched, but a `down -v` wipes every event.

A webhook on the repository lets you redeploy automatically on every push.

## Deployment

The application talks to libSQL. Locally it is a file; in production, point
`DATABASE_URL` at a [Turso](https://turso.tech) database — the code does not
change.

| Variable | Role |
|---|---|
| `DATABASE_URL` | `file:./data/local.db` by default, or `libsql://…` in production |
| `DATABASE_AUTH_TOKEN` | Turso token, in production only |
| `SITE_URL` | public origin used in shared links and the `.ics`; inferred from the request headers if absent |
| `APP_URL` | public address of the application (origin, no path); required. Used for the sign-in redirect addresses |
| `OIDC_ISSUER` | the OpenID Connect provider, at its public address (`https://auth.example.com`); required. Also used for photos and the member list |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Invitrr's client with the provider (`convier`); required |
| `OIDC_SCOPES` | `openid profile email groups` — `email` is needed to create or attach an account |
| `DASHBOARD_URL` | optional: where people change their display name and photo (`https://dashboard.example.com`), linked from the profile page when sign-in gives no account page (`/auth/account`); when absent, the link is hidden |
| `HOME_URL` | optional: address of a start page listing your apps (`https://start.example.com`); a home button in the header of signed-in pages leads there. No button without it |
| `IMMICH_URL`, `IMMICH_API_KEY` | shared photo albums; when absent, the feature is hidden |
| `TRICOUNT_ENABLED` | `1` to let hosts create a Tricount for an event (unofficial API, see above); off by default |
| `TRICOUNT_USER_AGENT` | optional: the app version announced to Tricount, when the built-in one is refused |

Deliberately not prefixed with `NEXT_PUBLIC_`: those variables are frozen at
build time, which would tie a built image to a single domain. `SITE_URL` is
read on the server on every request, so the same image serves any host.

## Support

Invitrr is free and stays that way. If it is useful to you, you can buy me a coffee.

<a href="https://buymeacoffee.com/AzRoDoRzA"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="48"></a>

## License

[MIT](LICENSE), nathan71370 and Invitrr contributors.
