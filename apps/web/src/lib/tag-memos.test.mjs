import { describe, expect, test } from "bun:test";
import { addTagToMemos } from "./tag-memos.ts";

const memo = (id, tags, extra = {}) => ({
  id,
  tags,
  title: `Title ${id}`,
  revision: 3,
  contentHash: `hash-${id}`,
  contentJson: { type: "doc", content: [] },
  contentMarkdown: `body ${id}`,
  ...extra,
});

const createRepository = (memos, { failures = {} } = {}) => {
  const store = new Map(memos.map((item) => [item.id, item]));
  const writes = [];
  return {
    writes,
    getMemo: async (id) => ({ memo: store.get(id) }),
    updateMemo: async (current, input, options) => {
      if (failures[current.id]-- > 0) throw new Error("NOTE_CONFLICT");
      writes.push({ id: current.id, input, options });
      return { memo: { ...current, ...input }, queued: true };
    },
  };
};

const noDraft = async () => false;

describe("adding a tag to dropped notes", () => {
  test("adds the tag and keeps the note's own content and tags", async () => {
    const repository = createRepository([memo("a", ["css"])]);
    expect(await addTagToMemos({ repository, memoIds: ["a", "a"], tag: "snippet", hasUnsavedDraft: noDraft }))
      .toEqual({ tagged: 1, skipped: 0 });
    expect(repository.writes).toHaveLength(1);
    expect(repository.writes[0].input).toMatchObject({
      tags: ["css", "snippet"], title: "Title a", contentMarkdown: "body a", expectedRevision: 3, expectedContentHash: "hash-a",
    });
    expect(repository.writes[0].options).toEqual({ guardLocalSnapshot: true });
  });

  test("does not rewrite notes that already have the tag in any case", async () => {
    const repository = createRepository([memo("a", ["Snippet"])]);
    expect(await addTagToMemos({ repository, memoIds: ["a"], tag: "snippet", hasUnsavedDraft: noDraft }))
      .toEqual({ tagged: 0, skipped: 0 });
    expect(repository.writes).toEqual([]);
  });

  test("skips notes with unsaved edits or no room for another tag, and still tags the rest", async () => {
    const full = Array.from({ length: 24 }, (_, index) => `tag-${index}`);
    const repository = createRepository([memo("draft", []), memo("full", full), memo("ok", [])]);
    expect(await addTagToMemos({
      repository, memoIds: ["draft", "full", "ok"], tag: "snippet", hasUnsavedDraft: async (item) => item.id === "draft",
    })).toEqual({ tagged: 1, skipped: 2 });
    expect(repository.writes.map((write) => write.id)).toEqual(["ok"]);
  });

  test("retries a note that changed underneath once, then skips it", async () => {
    const repository = createRepository([memo("once", []), memo("always", [])], { failures: { once: 1, always: 9 } });
    const originalError = console.error;
    console.error = () => {};
    try {
      expect(await addTagToMemos({ repository, memoIds: ["once", "always"], tag: "snippet", hasUnsavedDraft: noDraft }))
        .toEqual({ tagged: 1, skipped: 1 });
    } finally {
      console.error = originalError;
    }
  });
});
