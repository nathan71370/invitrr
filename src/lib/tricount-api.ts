/**
 * Tricount, the network half: the four calls Invitrr needs.
 *
 * This is the mobile app's private API, not a public one: bunq can change or
 * block it at any time. Callers must treat every method as able to fail.
 *
 * An "installation" stands for one copy of the app. It registers once; every
 * later login must present the device token that first registration returned,
 * so the token is handed to `onDeviceToken` to be stored.
 */

import { generateKeyPairSync, randomUUID } from "node:crypto";
import { registriesIn, type Registry } from "./tricount.ts";

const BASE_URL = "https://api.tricount.bunq.com";

/** The backend refuses clients reporting an outdated app version (HTTP 422). */
const DEFAULT_USER_AGENT = "com.bunq.tricount.android:RELEASE:14.10.1:500004160:ANDROID:13:C";

const userAgent = (): string => process.env.TRICOUNT_USER_AGENT?.trim() || DEFAULT_USER_AGENT;

export type Installation = {
  appId: string;
  publicKeyPem: string;
  deviceToken: string | null;
};

/** The API only ever asks for the public key, so the private one is not kept. */
export function newInstallation(): Installation {
  const { publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "pkcs1", format: "pem" },
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
  });
  return { appId: randomUUID(), publicKeyPem: publicKey, deviceToken: null };
}

export class TricountError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type Session = { token: string; userId: number };

export class TricountClient {
  private session: Session | null = null;

  private readonly installation: Installation;
  private readonly onDeviceToken: (token: string) => Promise<void>;

  // No parameter properties: the tests run on Node's type stripping.
  constructor(installation: Installation, onDeviceToken: (token: string) => Promise<void>) {
    this.installation = installation;
    this.onDeviceToken = onDeviceToken;
  }

  private async send(
    method: string,
    path: string,
    body: unknown,
    authentication: string | null,
  ): Promise<unknown> {
    const response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        "User-Agent": userAgent(),
        "app-id": this.installation.appId,
        "X-Bunq-Client-Request-Id": randomUUID(),
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(authentication ? { "X-Bunq-Client-Authentication": authentication } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new TricountError(
        `Tricount a répondu ${response.status}${detail ? ` : ${detail.slice(0, 200)}` : ""}`,
        response.status,
      );
    }
    return response.json();
  }

  private async login(): Promise<Session> {
    // The device token identifies the installation; a session token must not
    // be sent here ("Superfluous authentication").
    const answer = (await this.send(
      "POST",
      "/v1/session-registry-installation",
      {
        app_installation_uuid: this.installation.appId,
        client_public_key: this.installation.publicKeyPem,
        device_description: "Android",
      },
      this.installation.deviceToken,
    )) as { Response?: Record<string, { token?: unknown; id?: unknown }>[] };

    let token: string | null = null;
    let deviceToken: string | null = null;
    let userId: number | null = null;
    for (const item of answer.Response ?? []) {
      if (item.Token) token = String(item.Token.token);
      if (item.TokenDevice) deviceToken = String(item.TokenDevice.token);
      if (item.UserPerson) userId = Number(item.UserPerson.id);
    }
    if (!token || userId === null || !Number.isFinite(userId)) {
      throw new Error("Connexion à Tricount impossible : réponse inattendue.");
    }

    if (deviceToken && deviceToken !== this.installation.deviceToken) {
      this.installation.deviceToken = deviceToken;
      await this.onDeviceToken(deviceToken);
    }

    this.session = { token, userId };
    return this.session;
  }

  /** Runs one call, logging in first if needed and once more if the session expired. */
  private async call(
    method: string,
    path: (userId: number) => string,
    body?: unknown,
  ): Promise<unknown> {
    const session = this.session ?? (await this.login());
    try {
      return await this.send(method, path(session.userId), body, session.token);
    } catch (cause) {
      if (!(cause instanceof TricountError) || cause.status !== 401) throw cause;
      const renewed = await this.login();
      return this.send(method, path(renewed.userId), body, renewed.token);
    }
  }

  /** Returns the new tricount's id. */
  async createRegistry(title: string): Promise<number> {
    const answer = (await this.call("POST", (user) => `/v1/user/${user}/registry`, {
      title,
      currency: "EUR",
      description: "",
    })) as { Response?: { Id?: { id?: unknown } }[] };

    const id = Number(answer.Response?.[0]?.Id?.id);
    if (!Number.isInteger(id)) throw new Error("Création du tricount : réponse inattendue.");
    return id;
  }

  /** By sharing token: one tricount, with its expenses. */
  async readRegistry(token: string): Promise<Registry> {
    const answer = await this.call(
      "GET",
      (user) => `/v1/user/${user}/registry?public_identifier_token=${encodeURIComponent(token)}`,
    );
    const [registry] = registriesIn(answer);
    if (!registry) throw new Error("Tricount introuvable.");
    return registry;
  }

  /** By id, among the installation's own: the only way to learn a new tricount's token. */
  async findRegistry(id: number): Promise<Registry> {
    const answer = await this.call("GET", (user) => `/v1/user/${user}/registry`);
    const registry = registriesIn(answer).find((r) => r.id === id);
    if (!registry) throw new Error("Tricount introuvable.");
    return registry;
  }

  async putMembers(id: number, memberships: unknown[]): Promise<void> {
    await this.call("PUT", (user) => `/v1/user/${user}/registry/${id}`, { memberships });
  }
}
