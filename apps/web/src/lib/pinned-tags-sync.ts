import { getPinnedTagsSyncState, readPinnedTags, savePinnedTags, setPinnedTagsSyncState } from "@/lib/pinned-tags";

type PinnedTagsApi = {
  getPinnedTags: () => Promise<{ tags: string[] | null }>;
  updatePinnedTags: (tags: string[]) => Promise<{ tags: string[] }>;
};

const sameTags = (left: string[], right: string[]) => JSON.stringify(left) === JSON.stringify(right);

const push = async (scope: string, api: PinnedTagsApi) => {
  let sent: string[];
  do {
    sent = readPinnedTags(scope);
    await api.updatePinnedTags(sent);
  } while (!sameTags(sent, readPinnedTags(scope)));
  setPinnedTagsSyncState(scope, "clean");
};

/**
 * Local edits win over the account copy. When either side has never synced, the
 * two lists are combined so no pins are lost.
 */
export const syncPinnedTags = async (scope: string, api: PinnedTagsApi) => {
  if (getPinnedTagsSyncState(scope) === "dirty") return push(scope, api);

  const { tags: remote } = await api.getPinnedTags();
  const state = getPinnedTagsSyncState(scope);
  if (state === "dirty") return push(scope, api);

  const local = readPinnedTags(scope);
  const next = state === "clean" && remote ? remote : [...new Set([...(remote ?? []), ...local])];
  if (!sameTags(next, local)) savePinnedTags(scope, next);
  if (!sameTags(next, remote ?? [])) return push(scope, api);
  setPinnedTagsSyncState(scope, "clean");
};
