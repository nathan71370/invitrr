import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

/**
 * Miroir local des comptes du SSO.
 *
 * Il n'existe que pour donner aux réponses, aux messages et aux événements une
 * clé étrangère stable. L'identité — pseudo et photo — appartient à
 * limperiam-auth ; `pseudo` et `avatarPath` n'en sont qu'un cache, rafraîchi
 * à chaque visite et par `syncMembers`. Les garder permet d'afficher
 * quelqu'un qui a quitté l'application plutôt que de le faire disparaître
 * d'une liste d'invités.
 */
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  /** Always stored lowercased. Sert à rattacher les comptes d'avant le SSO. */
  email: text("email").notNull().unique(),
  /** Identifiant du compte dans limperiam-auth : la clé qui fait foi. */
  authUserId: integer("auth_user_id").unique(),
  pseudo: text("pseudo"),
  /** Chemin relatif servi par le SSO, jamais une image stockée ici. */
  avatarPath: text("avatar_path"),
  createdAt: integer("created_at")
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  lastSeenAt: integer("last_seen_at"),
});

export const events = sqliteTable("events", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  hostUserId: text("host_user_id").references(() => users.id),
  immichAlbumId: text("immich_album_id"),
  immichShareUrl: text("immich_share_url"),
  tricountId: integer("tricount_id"),
  /** The sharing token: what the link is built from, and what readings use. */
  tricountToken: text("tricount_token"),
  /** Last settlement plan read from Tricount, as JSON: shown when it is down. */
  tricountDues: text("tricount_dues"),
  tricountSyncedAt: integer("tricount_synced_at"),
  title: text("title").notNull(),
  description: text("description"),
  location: text("location"),
  startsAt: integer("starts_at").notNull(),
  endsAt: integer("ends_at"),
  allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
  timezone: text("timezone").notNull(),
  rsvpDeadline: integer("rsvp_deadline"),
  createdAt: integer("created_at")
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const guests = sqliteTable(
  "guests",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    guestKey: text("guest_key").notNull(),
    name: text("name").notNull(),
    photo: text("photo"),
    status: text("status", { enum: ["yes", "no", "maybe"] }).notNull(),
    plusOnes: integer("plus_ones").notNull().default(0),
    message: text("message"),
    createdAt: integer("created_at")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    email: text("email"),
    migratedAt: integer("migrated_at"),
  },
  (table) => [
    unique("guests_event_guest_key").on(table.eventId, table.guestKey),
    index("guests_event_idx").on(table.eventId),
  ],
);

export const rsvps = sqliteTable(
  "rsvps",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["yes", "no", "maybe"] }).notNull(),
    plusOnes: integer("plus_ones").notNull().default(0),
    message: text("message"),
    /** Set when the host answered on someone's behalf; cleared the moment that
     * person edits their own answer again. */
    hostEditedAt: integer("host_edited_at"),
    createdAt: integer("created_at")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    unique("rsvps_event_user").on(table.eventId, table.userId),
    index("rsvps_event_idx").on(table.eventId),
    index("rsvps_user_idx").on(table.userId),
  ],
);

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: integer("created_at")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [index("messages_event_idx").on(table.eventId, table.createdAt)],
);

export const messageReactions = sqliteTable(
  "message_reactions",
  {
    id: text("id").primaryKey(),
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull(),
    createdAt: integer("created_at")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    // What makes toggling idempotent: reacting twice cannot create two rows.
    unique("message_reactions_unique").on(table.messageId, table.userId, table.emoji),
    index("message_reactions_message_idx").on(table.messageId),
  ],
);

export type MessageRow = typeof messages.$inferSelect;
export type EventRow = typeof events.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type RsvpRow = typeof rsvps.$inferSelect;
export type RsvpStatus = RsvpRow["status"];

/** Legacy cookie-identified answers. Kept as an archive; never read by the app
 * after the promotion pass in lib/migrate.ts. */
export type GuestRow = typeof guests.$inferSelect;

/**
 * Invitrr's identity at Tricount: one "installation" of the app per server.
 * The device token comes back from the first login only and every later one
 * needs it, so losing this row means losing write access to every tricount
 * created so far.
 */
export const tricountInstallation = sqliteTable("tricount_installation", {
  id: integer("id").primaryKey(),
  appId: text("app_id").notNull(),
  publicKeyPem: text("public_key_pem").notNull(),
  deviceToken: text("device_token"),
});

/** Which member of an event's tricount a person is. Invitrr picks the UUID. */
export const tricountMembers = sqliteTable(
  "tricount_members",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    memberUuid: text("member_uuid").notNull(),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.userId] })],
);
