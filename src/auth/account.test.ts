import assert from "node:assert/strict";
import { test } from "node:test";
import { accountHrefFrom } from "./account.ts";

const accountPath = (next?: string) =>
  next && next !== "/" ? `/auth/account?next=${encodeURIComponent(next)}` : "/auth/account";

test("the account link goes through /auth/account and comes back to the page", () => {
  assert.equal(accountHrefFrom(false, accountPath, "/profil"), "/auth/account?next=%2Fprofil");
  assert.equal(accountHrefFrom(false, accountPath), "/auth/account");
});

test("no account link without sign-in (AUTH_MODE=none): there is no provider", () => {
  assert.equal(accountHrefFrom(true, accountPath, "/profil"), null);
});
