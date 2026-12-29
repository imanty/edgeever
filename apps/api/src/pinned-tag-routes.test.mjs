import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { globSync, readFileSync } from "node:fs";
import { Hono } from "hono";
import { registerPinnedTagRoutes } from "./pinned-tag-routes.ts";

let sqlite;

const request = (init, { actorId = "usr_a", kind = "user", demo } = {}) => {
  const app = new Hono();
  app.use("*", async (c, next) => {
    c.set("auth", { kind, actorType: kind, actorId, scopes: [], workspaceId: "ws", role: "member" });
    await next();
  });
  registerPinnedTagRoutes(app);
  const statement = (sql, bindings = []) => ({
    bind: (...values) => statement(sql, values),
    first: async () => sqlite.query(sql).get(...bindings) ?? null,
    run: async () => sqlite.query(sql).run(...bindings),
  });
  return app.request("/api/v1/me/pinned-tags", init, {
    storage: { db: { prepare: (sql) => statement(sql) } },
    EDGE_EVER_DEMO_MODE: demo,
  });
};

const put = (tags) => ({ method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ tags }) });

beforeEach(() => {
  sqlite = new Database(":memory:");
  for (const migration of globSync("migrations/*.sql").sort()) sqlite.exec(readFileSync(migration, "utf8"));
  for (const id of ["usr_a", "usr_b"]) {
    sqlite.query("INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?)").run(id, id, "hash");
  }
});

afterEach(() => sqlite.close());

describe("pinned tag routes", () => {
  test("keeps an ordered list per user and tells never-synced apart from empty", async () => {
    expect(await (await request()).json()).toEqual({ tags: null });
    expect((await request(put(["snippet", " css ", "snippet"]))).status).toBe(200);
    expect(await (await request()).json()).toEqual({ tags: ["snippet", "css"] });
    expect(await (await request(undefined, { actorId: "usr_b" })).json()).toEqual({ tags: null });
    await request(put([]));
    expect(await (await request()).json()).toEqual({ tags: [] });
  });

  test("rejects invalid lists without changing the saved one", async () => {
    await request(put(["css"]));
    expect((await request(put(["x".repeat(81)]))).status).toBe(400);
    expect((await request(put(Array.from({ length: 201 }, (_, index) => `t${index}`)))).status).toBe(400);
    expect(await (await request()).json()).toEqual({ tags: ["css"] });
  });

  test("refuses API tokens and demo writes", async () => {
    expect((await request(undefined, { kind: "agent" })).status).toBe(403);
    expect((await request(put(["css"]), { kind: "agent" })).status).toBe(403);
    expect((await request(put(["css"]), { demo: "true" })).status).toBe(403);
    expect(await (await request()).json()).toEqual({ tags: null });
  });
});
