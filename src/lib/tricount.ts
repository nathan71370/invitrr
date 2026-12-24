/**
 * Tricount, the pure half: reading what its API answers and working out who
 * owes whom. Nothing here touches the network or the database.
 *
 * Tricount has no official API. The shapes below are those of the mobile
 * app's private one (api.tricount.bunq.com), as documented by the MIT-licensed
 * `elrandar/tricount-api` client. Money is integer cents throughout.
 */

export type Member = { uuid: string; name: string; status: string };

export type Entry = {
  status: string;
  kind: "NORMAL" | "INCOME" | "BALANCE";
  cents: number;
  /** Member UUID of whoever paid (or, for an income, received). */
  owner: string;
  shares: { member: string; cents: number }[];
};

export type Registry = {
  id: number;
  token: string;
  title: string;
  members: Member[];
  entries: Entry[];
};

/** A payment that settles part of the debts; `from` and `to` are member UUIDs. */
export type Payment = { from: string; to: string; cents: number };

/** What is kept between two readings: enough to draw the block without Tricount. */
export type Dues = { members: Record<string, string>; payments: Payment[] };

export const tricountEnabled = (): boolean => process.env.TRICOUNT_ENABLED === "1";

export const shareLink = (token: string): string => `https://tricount.com/${token}`;

const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

export const formatEuros = (cents: number): string => euros.format(cents / 100);

/** Tricount writes expenses as negative amounts; only the size matters here. */
export function toCents(value: string): number {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`Montant Tricount illisible : ${value}`);
  return Math.round(Math.abs(number) * 100);
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A member comes wrapped under a key naming its kind
 * (`RegistryMembershipNonUser` for a name typed in, another for someone who
 * joined with the app). The kind is irrelevant, so the wrapper is not assumed.
 */
function unwrap(value: unknown): Json | null {
  if (!isObject(value)) return null;
  const inner = Object.values(value)[0];
  return isObject(inner) ? inner : null;
}

function memberFrom(value: unknown): Member | null {
  const data = unwrap(value);
  if (!data || typeof data.uuid !== "string") return null;
  const alias = isObject(data.alias) ? data.alias : {};
  return {
    uuid: data.uuid,
    name: typeof alias.display_name === "string" ? alias.display_name : "?",
    status: typeof data.status === "string" ? data.status : "ACTIVE",
  };
}

function amountOf(value: unknown): number {
  if (!isObject(value) || typeof value.value !== "string") return 0;
  return toCents(value.value);
}

function entryFrom(value: unknown): Entry | null {
  if (!isObject(value) || !isObject(value.RegistryEntry)) return null;
  const data = value.RegistryEntry;
  const owner = unwrap(data.membership_owned);
  const kind = data.type_transaction;
  const shares = (Array.isArray(data.allocations) ? data.allocations : []).flatMap((a) => {
    if (!isObject(a)) return [];
    const member = unwrap(a.membership);
    return member && typeof member.uuid === "string"
      ? [{ member: member.uuid, cents: amountOf(a.amount) }]
      : [];
  });

  return {
    status: typeof data.status === "string" ? data.status : "ACTIVE",
    kind: kind === "INCOME" || kind === "BALANCE" ? kind : "NORMAL",
    cents: amountOf(data.amount),
    owner: owner && typeof owner.uuid === "string" ? owner.uuid : "",
    shares,
  };
}

/** Takes the `Registry` object of an answer. Throws when it is not one. */
export function parseRegistry(json: unknown): Registry {
  if (
    !isObject(json) ||
    typeof json.id !== "number" ||
    typeof json.public_identifier_token !== "string" ||
    !Array.isArray(json.memberships)
  ) {
    throw new Error("Réponse Tricount inattendue.");
  }

  return {
    id: json.id,
    token: json.public_identifier_token,
    title: typeof json.title === "string" ? json.title : "",
    members: json.memberships.flatMap((m) => memberFrom(m) ?? []),
    entries: (Array.isArray(json.all_registry_entry) ? json.all_registry_entry : []).flatMap(
      (e) => entryFrom(e) ?? [],
    ),
  };
}

/** Every `Registry` found in a full API answer (`{ Response: [{ Registry }] }`). */
export function registriesIn(answer: unknown): Registry[] {
  if (!isObject(answer) || !Array.isArray(answer.Response)) {
    throw new Error("Réponse Tricount inattendue.");
  }
  return answer.Response.flatMap((item) =>
    isObject(item) && "Registry" in item ? [parseRegistry(item.Registry)] : [],
  );
}

/**
 * Member UUID → balance. Positive: is owed money. Negative: owes money.
 *
 * Whoever paid is credited the whole amount and everyone is debited their
 * share. An income is the mirror image: its receiver holds money that belongs
 * to the others. A reimbursement is an expense whose only share is the
 * receiver's, so the same rule covers it.
 */
export function balances(registry: Registry): Map<string, number> {
  const result = new Map(registry.members.map((m) => [m.uuid, 0]));
  const add = (uuid: string, cents: number) => result.set(uuid, (result.get(uuid) ?? 0) + cents);

  for (const entry of registry.entries) {
    if (entry.status !== "ACTIVE" || !entry.owner) continue;
    const sign = entry.kind === "INCOME" ? -1 : 1;
    add(entry.owner, sign * entry.cents);
    for (const share of entry.shares) add(share.member, -sign * share.cents);
  }
  return result;
}

/** Few payments that clear every debt: the largest debtor pays the largest creditor. */
export function settle(values: Map<string, number>): Payment[] {
  const byAmount = (a: [string, number], b: [string, number]) =>
    b[1] - a[1] || a[0].localeCompare(b[0]);
  const owes = [...values].filter(([, v]) => v < 0).map(([u, v]): [string, number] => [u, -v]);
  const owed = [...values].filter(([, v]) => v > 0);
  const payments: Payment[] = [];

  while (owes.length > 0 && owed.length > 0) {
    owes.sort(byAmount);
    owed.sort(byAmount);
    const debtor = owes[0];
    const creditor = owed[0];
    const cents = Math.min(debtor[1], creditor[1]);
    payments.push({ from: debtor[0], to: creditor[0], cents });
    debtor[1] -= cents;
    creditor[1] -= cents;
    if (debtor[1] === 0) owes.shift();
    if (creditor[1] === 0) owed.shift();
  }
  return payments;
}

export function dues(registry: Registry): Dues {
  return {
    members: Object.fromEntries(registry.members.map((m) => [m.uuid, m.name])),
    payments: settle(balances(registry)),
  };
}

export function parseDues(text: string | null): Dues | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (isObject(value) && isObject(value.members) && Array.isArray(value.payments)) {
      return value as Dues;
    }
  } catch {
    // An unreadable snapshot is the same as none: the next reading replaces it.
  }
  return null;
}

/**
 * The member list Tricount expects on an update: always the whole list. A
 * member left out would be removed, and one sent without its name would be
 * renamed "tricount participant" for everyone.
 */
export function membershipPayload(
  members: Member[],
  added: { uuid: string; name: string }[],
  rename?: { uuid: string; name: string },
): unknown[] {
  const one = (uuid: string, name: string, status: string) => ({
    uuid,
    status,
    auto_add_card_transaction: "",
    setting: null,
    alias: { type: "UUID", value: uuid, name },
  });

  return [
    ...members.map((m) => one(m.uuid, rename?.uuid === m.uuid ? rename.name : m.name, m.status)),
    ...added.map((m) => one(m.uuid, m.name, "ACTIVE")),
  ];
}

export type Addition = { userId: string; uuid: string; name: string };

/**
 * Who must be added to the Tricount: everyone who said yes and is not in it.
 *
 * `known` maps a user to the member UUID Invitrr gave them. Someone mapped but
 * absent from the registry is sent again under the same UUID: a second reading
 * running at the same moment then adds the same member, not a twin.
 */
export function plan(
  registry: Registry,
  yes: { userId: string; name: string }[],
  known: Map<string, string>,
  newUuid: () => string = () => crypto.randomUUID(),
): Addition[] {
  const present = new Set(registry.members.map((m) => m.uuid));
  return yes.flatMap(({ userId, name }) => {
    const uuid = known.get(userId);
    if (uuid && present.has(uuid)) return [];
    return [{ userId, uuid: uuid ?? newUuid(), name }];
  });
}

export const STALE_AFTER_MS = 60_000;

export const isStale = (syncedAt: number | null, now: number): boolean =>
  syncedAt === null || now - syncedAt > STALE_AFTER_MS;

/** What the guest list writes under one person. */
export type PersonDues = {
  owes: { to: string; toMe: boolean; cents: number }[];
  /** Total others owe this person. */
  owed: number;
};

export type DuesSplit = {
  byUser: Record<string, PersonDues>;
  /** Debts of tricount members the guest list does not show (added by hand
   * in the app, or a host who never answered): spelled out in full. */
  others: { from: string; to: string; cents: number }[];
};

/**
 * Hangs each payment on the person who owes it. `userOf` maps a member UUID to
 * an Invitrr user; names are Tricount's, so a rename there shows here.
 */
export function duesByUser(
  snapshot: Dues,
  userOf: Map<string, string>,
  shown: Set<string>,
  myUserId: string | null,
): DuesSplit {
  const name = (uuid: string) => snapshot.members[uuid] ?? "Quelqu'un";
  const result: DuesSplit = { byUser: {}, others: [] };
  const person = (userId: string) => (result.byUser[userId] ??= { owes: [], owed: 0 });

  for (const payment of snapshot.payments) {
    const debtor = userOf.get(payment.from);
    const creditor = userOf.get(payment.to);
    if (debtor && shown.has(debtor)) {
      person(debtor).owes.push({
        to: name(payment.to),
        toMe: creditor !== undefined && creditor === myUserId,
        cents: payment.cents,
      });
    } else {
      result.others.push({ from: name(payment.from), to: name(payment.to), cents: payment.cents });
    }
    if (creditor && shown.has(creditor)) person(creditor).owed += payment.cents;
  }
  return result;
}

/** "il y a 3 min": how long ago the accounts were read. */
export function readAgo(then: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - then) / 60_000));
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  return `il y a ${days} jour${days > 1 ? "s" : ""}`;
}
