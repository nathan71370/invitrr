import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";
import {
  balances,
  dues,
  duesByUser,
  formatEuros,
  isStale,
  membershipPayload,
  parseDues,
  parseRegistry,
  plan,
  registriesIn,
  settle,
  shareLink,
  toCents,
  type Registry,
} from "./tricount.ts";

// A real answer, captured from a throwaway tricount: four members, an expense
// of 30.00 split in four, one of 10.01 split in three, a reimbursement of 5.00
// and an income of 4.00.
const answer: unknown = JSON.parse(
  readFileSync(new URL("./fixtures/tricount-registry.json", import.meta.url), "utf8"),
);
const fixture = (): Registry => structuredClone(registriesIn(answer)[0]);
const uuidOf = (registry: Registry, name: string) =>
  registry.members.find((m) => m.name === name)!.uuid;

describe("toCents", () => {
  test("ignore le signe et arrondit au centime", () => {
    assert.equal(toCents("-10.01"), 1001);
    assert.equal(toCents("4.00"), 400);
    assert.equal(toCents("0.1"), 10);
  });

  test("refuse ce qui n'est pas un nombre", () => {
    assert.throws(() => toCents("abc"));
  });
});

describe("parseRegistry", () => {
  test("lit le tricount capturé", () => {
    const registry = fixture();
    assert.equal(registry.title, "Test");
    assert.equal(registry.token.length > 0, true);
    assert.deepEqual(registry.members.map((m) => m.name).sort(), [
      "A",
      "B",
      "C",
      "tricount participant",
    ]);
    assert.equal(registry.entries.length, 4);
  });

  test("ne suppose pas le nom de l'enveloppe d'un membre", () => {
    const registry = parseRegistry({
      id: 1,
      public_identifier_token: "t",
      memberships: [{ AutreSorte: { uuid: "u", alias: { display_name: "Léo" }, status: "ACTIVE" } }],
    });
    assert.deepEqual(registry.members, [{ uuid: "u", name: "Léo", status: "ACTIVE" }]);
  });

  test("refuse une réponse qui n'est pas un tricount", () => {
    assert.throws(() => parseRegistry({}));
    assert.throws(() => registriesIn({ Error: [] }));
  });
});

describe("balances", () => {
  test("retrouve les soldes de l'app Tricount", () => {
    const registry = fixture();
    const result = balances(registry);
    assert.equal(result.get(uuidOf(registry, "tricount participant")), 1850);
    assert.equal(result.get(uuidOf(registry, "A")), 18);
    assert.equal(result.get(uuidOf(registry, "B")), -484);
    assert.equal(result.get(uuidOf(registry, "C")), -1384);
    assert.equal([...result.values()].reduce((a, b) => a + b, 0), 0);
  });

  test("ignore une dépense supprimée", () => {
    const registry = fixture();
    for (const entry of registry.entries) entry.status = "INACTIVE";
    assert.deepEqual([...balances(registry).values()], [0, 0, 0, 0]);
  });
});

describe("settle", () => {
  test("solde tout le monde en peu de paiements", () => {
    const registry = fixture();
    const result = balances(registry);
    const payments = settle(result);
    assert.equal(payments.length <= registry.members.length - 1, true);
    for (const p of payments) {
      assert.equal(p.cents > 0, true);
      result.set(p.from, result.get(p.from)! + p.cents);
      result.set(p.to, result.get(p.to)! - p.cents);
    }
    assert.deepEqual([...result.values()], [0, 0, 0, 0]);
  });

  test("ne rend rien quand tout le monde est quitte", () => {
    assert.deepEqual(settle(new Map([["a", 0], ["b", 0]])), []);
  });
});

describe("dues", () => {
  test("garde le nom de chaque membre, même ajouté à la main dans Tricount", () => {
    const registry = fixture();
    registry.members.push({ uuid: "manual", name: "Ajouté à la main", status: "ACTIVE" });
    registry.entries.push({
      status: "ACTIVE",
      kind: "NORMAL",
      cents: 1000,
      owner: "manual",
      shares: [{ member: uuidOf(registry, "A"), cents: 1000 }],
    });
    const snapshot = dues(registry);
    assert.equal(snapshot.members.manual, "Ajouté à la main");
    assert.equal(snapshot.payments.some((p) => p.to === "manual"), true);
  });

  test("survit à un aller-retour par la base", () => {
    const snapshot = dues(fixture());
    assert.deepEqual(parseDues(JSON.stringify(snapshot)), snapshot);
    assert.equal(parseDues(null), null);
    assert.equal(parseDues("{pas du json"), null);
    assert.equal(parseDues("[]"), null);
  });
});

describe("duesByUser", () => {
  const snapshot = {
    members: { a: "Léo", b: "Nathan", c: "Mia", d: "Ajouté à la main" },
    payments: [
      { from: "a", to: "b", cents: 1240 },
      { from: "c", to: "b", cents: 750 },
      { from: "d", to: "a", cents: 300 },
    ],
  };
  const userOf = new Map([
    ["a", "u-leo"],
    ["b", "u-nathan"],
    ["c", "u-mia"],
  ]);
  const everyone = new Set(["u-leo", "u-nathan", "u-mia"]);

  test("accroche chaque dette à la personne qui la doit", () => {
    const split = duesByUser(snapshot, userOf, everyone, "u-nathan");
    assert.deepEqual(split.byUser["u-leo"], {
      owes: [{ to: "Nathan", toMe: true, cents: 1240 }],
      owed: 300,
    });
    assert.deepEqual(split.byUser["u-mia"].owes, [{ to: "Nathan", toMe: true, cents: 750 }]);
    assert.deepEqual(split.byUser["u-nathan"], { owes: [], owed: 1990 });
  });

  test("écrit en entier la dette d'un membre absent de la liste", () => {
    const split = duesByUser(snapshot, userOf, everyone, null);
    assert.deepEqual(split.others, [{ from: "Ajouté à la main", to: "Léo", cents: 300 }]);
    assert.equal(split.byUser["u-leo"].owes[0].toMe, false);
  });

  test("un organisateur sans réponse reste nommé comme créancier", () => {
    const split = duesByUser(snapshot, userOf, new Set(["u-leo", "u-mia"]), "u-nathan");
    assert.equal(split.byUser["u-nathan"], undefined);
    assert.equal(split.byUser["u-leo"].owes[0].to, "Nathan");
    assert.equal(split.others.length, 1);
  });
});

describe("membershipPayload", () => {
  test("renvoie toute la liste, statuts et noms intacts, et renomme", () => {
    const payload = membershipPayload(
      [
        { uuid: "1", name: "tricount participant", status: "ACTIVE" },
        { uuid: "2", name: "Léo", status: "INACTIVE" },
      ],
      [{ uuid: "3", name: "Mia" }],
      { uuid: "1", name: "Nathan" },
    ) as { uuid: string; status: string; alias: { name: string; value: string } }[];

    assert.deepEqual(
      payload.map((m) => [m.uuid, m.alias.name, m.status, m.alias.value]),
      [
        ["1", "Nathan", "ACTIVE", "1"],
        ["2", "Léo", "INACTIVE", "2"],
        ["3", "Mia", "ACTIVE", "3"],
      ],
    );
  });
});

describe("plan", () => {
  const registry = { ...fixture(), members: [{ uuid: "m1", name: "Nathan", status: "ACTIVE" }] };

  test("n'ajoute personne quand tout le monde y est", () => {
    assert.deepEqual(plan(registry, [{ userId: "u1", name: "Nathan" }], new Map([["u1", "m1"]])), []);
  });

  test("donne un identifiant neuf à un nouveau oui", () => {
    assert.deepEqual(
      plan(registry, [{ userId: "u2", name: "Léo" }], new Map([["u1", "m1"]]), () => "fresh"),
      [{ userId: "u2", uuid: "fresh", name: "Léo" }],
    );
  });

  test("réutilise l'identifiant d'un membre connu mais absent, sans doublon", () => {
    assert.deepEqual(
      plan(registry, [{ userId: "u2", name: "Léo" }], new Map([["u2", "m2"]]), () => "fresh"),
      [{ userId: "u2", uuid: "m2", name: "Léo" }],
    );
  });
});

describe("isStale", () => {
  test("passé une minute, ou jamais lu", () => {
    assert.equal(isStale(null, 0), true);
    assert.equal(isStale(1000, 1000 + 60_000), false);
    assert.equal(isStale(1000, 1001 + 60_000), true);
  });
});

test("formatEuros et shareLink", () => {
  assert.equal(formatEuros(1240).replace(/\s/g, " "), "12,40 €");
  assert.equal(shareLink("tAbC"), "https://tricount.com/tAbC");
});
