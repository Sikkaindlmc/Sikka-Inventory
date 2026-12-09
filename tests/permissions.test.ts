import test from "node:test";
import assert from "node:assert/strict";
import { getDefaultRouteForUser } from "../src/lib/permissions";
import type { SessionUser } from "../src/lib/session";

function user(accessPages: string[], role: SessionUser["role"] = "sub-user", categoryPermissions: string[] = []): SessionUser {
  return {
    id: "user-id",
    fullName: "Test User",
    username: "test",
    role,
    accessPages,
    accessPlants: [],
    categoryPermissions
  };
}

test("default route follows page permission priority", () => {
  assert.equal(getDefaultRouteForUser(user(["inventory"])), "/inventory");
  assert.equal(getDefaultRouteForUser(user(["reports"])), "/report");
  assert.equal(getDefaultRouteForUser(user(["inventory", "reports"])), "/inventory");
  assert.equal(getDefaultRouteForUser(user(["dashboard", "inventory"])), "/dashboard");
  assert.equal(getDefaultRouteForUser(user([], "admin")), "/dashboard");
  assert.equal(getDefaultRouteForUser(user([])), null);
});

test("category-master permissions grant Data Master as the default page", () => {
  assert.equal(getDefaultRouteForUser(user([], "sub-user", ["view"])), "/data-master");
});
