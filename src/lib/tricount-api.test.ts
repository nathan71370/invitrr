import assert from "node:assert/strict";
import test, { describe } from "node:test";
import { TricountClient, newInstallation } from "./tricount-api.ts";

type Seen = { method: string; path: string; body: unknown; auth: string | null; headers: Headers };

function stubFetch(handler: (seen: Seen, all: Seen[]) => Response) {
  const original = globalThis.fetch;
  const all: Seen[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const seen: Seen = {
      method: init?.method ?? "GET",
      path: String(input).replace("https://api.tricount.bunq.com", ""),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      auth: headers.get("X-Bunq-Client-Authentication"),
      headers,
    };
    all.push(seen);
    return handler(seen, all);
  }) as typeof fetch;
  return {
    all,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const loginAnswer = (token: string, device?: string) =>
  json({
    Response: [
      { Token: { token } },
      ...(device ? [{ TokenDevice: { token: device } }] : []),
      { UserPerson: { id: 42 } },
    ],
  });

const isLogin = (seen: Seen) => seen.path === "/v1/session-registry-installation";

describe("newInstallation", () => {
  test("fabrique un identifiant et une clé publique PKCS#1", () => {
    const installation = newInstallation();
    assert.match(installation.appId, /^[0-9a-f-]{36}$/);
    assert.match(installation.publicKeyPem, /^-----BEGIN RSA PUBLIC KEY-----/);
    assert.equal(installation.deviceToken, null);
  });
});

describe("TricountClient", () => {
  const installation = () => ({ appId: "app", publicKeyPem: "pem", deviceToken: null as string | null });

  test("se connecte puis crée, et rend le jeton d'appareil à garder", async () => {
    const kept: string[] = [];
    const stub = stubFetch((seen) =>
      isLogin(seen) ? loginAnswer("session", "device") : json({ Response: [{ Id: { id: 7 } }] }),
    );
    try {
      const client = new TricountClient(installation(), async (token) => void kept.push(token));
      assert.equal(await client.createRegistry("Raclette"), 7);
    } finally {
      stub.restore();
    }

    const [login, create] = stub.all;
    assert.equal(login.auth, null);
    assert.deepEqual(login.body, {
      app_installation_uuid: "app",
      client_public_key: "pem",
      device_description: "Android",
    });
    assert.equal(create.method, "POST");
    assert.equal(create.path, "/v1/user/42/registry");
    assert.equal(create.auth, "session");
    assert.deepEqual(create.body, { title: "Raclette", currency: "EUR", description: "" });
    assert.equal(create.headers.get("app-id"), "app");
    assert.match(create.headers.get("X-Bunq-Client-Request-Id") ?? "", /^[0-9a-f-]{36}$/);
    assert.match(create.headers.get("User-Agent") ?? "", /^com\.bunq\.tricount\.android:/);
    assert.deepEqual(kept, ["device"]);
  });

  test("présente le jeton d'appareil aux connexions suivantes", async () => {
    const stub = stubFetch((seen) => (isLogin(seen) ? loginAnswer("s") : json({ Response: [] })));
    try {
      const client = new TricountClient({ ...installation(), deviceToken: "device" }, async () => {
        assert.fail("rien de neuf à garder");
      });
      await client.putMembers(7, []);
    } finally {
      stub.restore();
    }
    assert.equal(stub.all[0].auth, "device");
    assert.equal(stub.all[1].method, "PUT");
    assert.equal(stub.all[1].path, "/v1/user/42/registry/7");
  });

  test("une session expirée déclenche une seule reconnexion", async () => {
    let logins = 0;
    const stub = stubFetch((seen) => {
      if (isLogin(seen)) return loginAnswer(`session-${++logins}`);
      return seen.auth === "session-1" ? json({ Error: [] }, 401) : json({ Response: [] });
    });
    try {
      const client = new TricountClient(installation(), async () => {});
      await client.putMembers(7, []);
    } finally {
      stub.restore();
    }
    assert.equal(logins, 2);
    assert.deepEqual(
      stub.all.map((s) => s.auth),
      [null, "session-1", null, "session-2"],
    );
  });

  test("une autre erreur remonte avec son statut", async () => {
    const stub = stubFetch((seen) =>
      isLogin(seen) ? loginAnswer("s") : json({ Error: [{ error_description: "Please update your app" }] }, 422),
    );
    try {
      const client = new TricountClient(installation(), async () => {});
      await assert.rejects(client.readRegistry("tok"), /422.*Please update your app/);
    } finally {
      stub.restore();
    }
    assert.equal(stub.all.length, 2);
  });

  test("lit un tricount par son jeton de partage", async () => {
    const stub = stubFetch((seen) =>
      isLogin(seen)
        ? loginAnswer("s")
        : json({ Response: [{ Registry: { id: 7, public_identifier_token: "t k", memberships: [] } }] }),
    );
    try {
      const client = new TricountClient(installation(), async () => {});
      assert.equal((await client.readRegistry("t k")).id, 7);
    } finally {
      stub.restore();
    }
    assert.equal(stub.all[1].path, "/v1/user/42/registry?public_identifier_token=t%20k");
  });
});
