// Profile → Visibility: which left-sidebar sections a user hides, kept on their UserDurableObject.
// New accounts start with every hideable section hidden; accounts made before the setting existed
// hide none.

import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { NAV_SECTIONS, withNavSectionVisible, type NavSection } from "@gadgets/workshop-shared/api";
import type { UserStorage } from "../src/storage-schema/user-storage.js";
import type { UserDurableObject } from "../src/user.js";

declare module "cloudflare:workers" {
  interface ProvidedEnv {
    TEST_USER: DurableObjectNamespace<UserDurableObject>;
  }
}

let counter = 0;

function inNewUser<T>(fn: (user: UserDurableObject, storage: UserStorage) => Promise<T>): Promise<T> {
  let stub = env.TEST_USER.getByName(`nav-visibility-${++counter}@example.test`);
  return runInDurableObject(stub, (user: UserDurableObject) =>
      fn(user, (user as unknown as { storage: UserStorage }).storage));
}

describe("withNavSectionVisible", () => {
  it("hides and shows one section, in menu order, without duplicates", () => {
    expect(withNavSectionVisible([], "explore", false)).toEqual(["explore"]);
    expect(withNavSectionVisible(["explore"], "blueprints", false)).toEqual(["blueprints", "explore"]);
    expect(withNavSectionVisible(["explore", "explore"], "explore", false)).toEqual(["explore"]);
    expect(withNavSectionVisible(["blueprints", "outputs"], "outputs", true)).toEqual(["blueprints"]);
  });
});

describe("a user's sidebar visibility", () => {
  it.each([
    ["Cloudflare Access", (u: UserDurableObject) => u.authenticateFromCfAccess("new@example.test", true)],
    ["a password", (u: UserDurableObject) => u.createAccount("new", "New", new Uint8Array(32))],
    ["a gatekeeper", (u: UserDurableObject) => u.loginOrCreateViaGatekeeper("new@example.test", true)],
  ])("starts with every section hidden for an account created through %s", async (_, create) => {
    await inNewUser(async (user) => {
      await create(user);
      expect(await user.getHiddenNavSections()).toEqual([...NAV_SECTIONS]);
    });
  });

  it("hides nothing for an account made before the setting existed", async () => {
    await inNewUser(async (user, storage) => {
      await user.authenticateFromCfAccess("old@example.test", true);
      storage.hiddenNavSections.put(null);
      expect(await user.getHiddenNavSections()).toEqual([]);
      expect(await user.setNavSectionVisible("outputs", false)).toEqual(["outputs"]);
    });
  });

  it("keeps the change, and leaves an existing account's setting alone on its next sign-in",
      async () => {
    await inNewUser(async (user) => {
      await user.authenticateFromCfAccess("kid@example.test", true);
      expect(await user.setNavSectionVisible("explore", true)).toEqual(["blueprints", "outputs"]);
      await user.authenticateFromCfAccess("kid@example.test", true);
      expect(await user.getHiddenNavSections()).toEqual(["blueprints", "outputs"]);
    });
  });

  it("refuses a section that isn't one", async () => {
    await inNewUser(async (user) => {
      await user.authenticateFromCfAccess("kid@example.test", true);
      await expect(user.setNavSectionVisible("settings" as NavSection, false))
          .rejects.toThrow(/No such menu section/);
    });
  });
});
