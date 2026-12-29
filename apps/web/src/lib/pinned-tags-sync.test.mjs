import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { getPinnedTagsSyncState, readPinnedTags, writePinnedTags } from "./pinned-tags.ts";
import { syncPinnedTags } from "./pinned-tags-sync.ts";

const originalWindow = globalThis.window;
const SCOPE = "scope";

const createDevice = () => {
  const values = new Map();
  return {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
    dispatchEvent: () => true,
  };
};

const on = (device) => {
  globalThis.window = device;
};

let account;
let online;
let calls;
const api = {
  getPinnedTags: async () => {
    calls.push("get");
    if (!online) throw new Error("offline");
    return { tags: account };
  },
  updatePinnedTags: async (tags) => {
    calls.push("put");
    if (!online) throw new Error("offline");
    account = tags;
    return { tags };
  },
};

beforeEach(() => {
  account = null;
  online = true;
  calls = [];
  on(createDevice());
});

afterEach(() => {
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
});

describe("pinned tag sync", () => {
  test("uploads existing pins the first time and does not write an empty list", async () => {
    await syncPinnedTags(SCOPE, api);
    expect(account).toBeNull();

    on(createDevice());
    writePinnedTags(SCOPE, ["css"]);
    await syncPinnedTags(SCOPE, api);
    expect(account).toEqual(["css"]);
  });

  test("combines pins from two devices that both had some", async () => {
    account = ["css"];
    writePinnedTags(SCOPE, ["snippet", "css"]);
    await syncPinnedTags(SCOPE, api);
    expect(account).toEqual(["css", "snippet"]);
    expect(readPinnedTags(SCOPE)).toEqual(["css", "snippet"]);
  });

  test("restores the account copy when the server has lost it", async () => {
    writePinnedTags(SCOPE, ["css"]);
    await syncPinnedTags(SCOPE, api);
    account = null;
    await syncPinnedTags(SCOPE, api);
    expect(account).toEqual(["css"]);
    expect(readPinnedTags(SCOPE)).toEqual(["css"]);
  });

  test("carries order changes and unpinning to another device", async () => {
    const laptop = createDevice();
    const desktop = createDevice();
    on(laptop);
    writePinnedTags(SCOPE, ["a", "b", "c"]);
    await syncPinnedTags(SCOPE, api);
    on(desktop);
    await syncPinnedTags(SCOPE, api);
    writePinnedTags(SCOPE, ["c", "a"]);
    await syncPinnedTags(SCOPE, api);
    on(laptop);
    await syncPinnedTags(SCOPE, api);
    expect(readPinnedTags(SCOPE)).toEqual(["c", "a"]);

    writePinnedTags(SCOPE, []);
    await syncPinnedTags(SCOPE, api);
    on(desktop);
    await syncPinnedTags(SCOPE, api);
    expect(readPinnedTags(SCOPE)).toEqual([]);
  });

  test("keeps offline changes and sends them later", async () => {
    account = ["a"];
    await syncPinnedTags(SCOPE, api);
    online = false;
    writePinnedTags(SCOPE, ["a", "b"]);
    await expect(syncPinnedTags(SCOPE, api)).rejects.toThrow("offline");
    expect(getPinnedTagsSyncState(SCOPE)).toBe("dirty");
    online = true;
    await syncPinnedTags(SCOPE, api);
    expect(account).toEqual(["a", "b"]);
    expect(getPinnedTagsSyncState(SCOPE)).toBe("clean");
  });

  test("does not undo a pin made while a request is running", async () => {
    account = ["a"];
    await syncPinnedTags(SCOPE, api);
    await syncPinnedTags(SCOPE, {
      ...api,
      getPinnedTags: async () => {
        writePinnedTags(SCOPE, ["a", "during-get"]);
        return { tags: ["a"] };
      },
    });
    expect(account).toEqual(["a", "during-get"]);

    let edited = false;
    writePinnedTags(SCOPE, ["x"]);
    await syncPinnedTags(SCOPE, {
      ...api,
      updatePinnedTags: async (tags) => {
        if (!edited) writePinnedTags(SCOPE, ["x", "during-put"]);
        edited = true;
        return api.updatePinnedTags(tags);
      },
    });
    expect(account).toEqual(["x", "during-put"]);
  });

  test("only reads when nothing changed", async () => {
    account = ["a"];
    await syncPinnedTags(SCOPE, api);
    calls = [];
    await syncPinnedTags(SCOPE, api);
    expect(calls).toEqual(["get"]);
  });
});
