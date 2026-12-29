import { PinnedTagsUpdateSchema } from "@edgeever/shared";
import { zValidator } from "@hono/zod-validator";
import type { Hono } from "hono";
import type { AppContext, AppEnv } from "./api-context";
import { isDemoModeEnabled } from "./demo-mode";
import { apiError, notFound } from "./http-errors";
import { requireUser } from "./request-auth";

const parsePinnedTags = (stored: string | null): string[] | null => {
  if (stored === null) return null;
  try {
    const parsed = PinnedTagsUpdateSchema.safeParse({ tags: JSON.parse(stored) });
    return parsed.success ? parsed.data.tags : null;
  } catch {
    return null;
  }
};

const unavailable = (c: AppContext) =>
  apiError(c, "pinned_tags_unavailable", "This session cannot sync pinned tags", 403);

export const registerPinnedTagRoutes = (app: Hono<AppEnv>) => {
  app.get("/api/v1/me/pinned-tags", async (c) => {
    const denied = requireUser(c);
    if (denied) return denied;
    const actorId = c.get("auth").actorId;
    if (!actorId) return unavailable(c);
    const row = await c.env.storage.db.prepare("SELECT pinned_tags FROM users WHERE id = ?")
      .bind(actorId).first<{ pinned_tags: string | null }>();
    if (!row) return notFound(c, "User not found");
    return c.json({ tags: parsePinnedTags(row.pinned_tags) });
  });

  app.put("/api/v1/me/pinned-tags", zValidator("json", PinnedTagsUpdateSchema), async (c) => {
    const denied = requireUser(c);
    if (denied) return denied;
    if (isDemoModeEnabled(c.env.EDGE_EVER_DEMO_MODE)) {
      return apiError(c, "demo_mode_restricted", "Pinned tags are local-only in demo mode", 403);
    }
    const actorId = c.get("auth").actorId;
    if (!actorId) return unavailable(c);
    const { tags } = c.req.valid("json");
    await c.env.storage.db.prepare("UPDATE users SET pinned_tags = ? WHERE id = ?")
      .bind(JSON.stringify(tags), actorId).run();
    return c.json({ tags });
  });
};
