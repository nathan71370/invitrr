import assert from "node:assert/strict";
import { test } from "node:test";
import { homeHref } from "./home.ts";

test("the home button leads to HOME_URL", () => {
  assert.equal(homeHref({ HOME_URL: " https://start.example.com " }), "https://start.example.com");
  assert.equal(homeHref({ HOME_URL: "http://start.example.com/apps" }), "http://start.example.com/apps");
});

test("no home button without HOME_URL", () => {
  assert.equal(homeHref({}), null);
  assert.equal(homeHref({ HOME_URL: "  " }), null);
});

test("a HOME_URL that is not an http(s) address is ignored", () => {
  assert.equal(homeHref({ HOME_URL: "javascript:alert(1)" }), null);
  assert.equal(homeHref({ HOME_URL: "start.example.com" }), null);
  assert.equal(homeHref({ HOME_URL: "/start" }), null);
});
