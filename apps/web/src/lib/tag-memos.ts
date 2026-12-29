import { normalizeTags, type MemoDetail } from "@edgeever/shared";
import type { EdgeEverRepository } from "@/lib/repository";

type TagMemosRepository = Pick<EdgeEverRepository, "getMemo" | "updateMemo">;

type TagMemosInput = {
  repository: TagMemosRepository;
  memoIds: string[];
  tag: string;
  hasUnsavedDraft: (memo: MemoDetail) => Promise<boolean>;
};

const memoHasTag = (memo: MemoDetail, tag: string) =>
  memo.tags.some((name) => name.toLocaleLowerCase() === tag.toLocaleLowerCase());

const tagMemo = async ({ repository, tag, hasUnsavedDraft }: TagMemosInput, memoId: string): Promise<"tagged" | "unchanged" | "skipped"> => {
  const { memo } = await repository.getMemo(memoId);
  if (memoHasTag(memo, tag)) return "unchanged";
  const tags = normalizeTags([...memo.tags, tag]);
  // normalizeTags drops tags past the per-note limit.
  if (!tags.includes(tag) || await hasUnsavedDraft(memo)) return "skipped";
  await repository.updateMemo(memo, {
    expectedRevision: memo.revision,
    expectedContentHash: memo.contentHash,
    editSessionId: `local-edit:${memo.id}`,
    title: memo.title ?? "",
    contentJson: memo.contentJson,
    contentMarkdown: memo.contentMarkdown,
    tags,
  }, { guardLocalSnapshot: true });
  return "tagged";
};

/** Adds a tag to each note, leaving alone any note whose newer edits it could overwrite. */
export const addTagToMemos = async (input: TagMemosInput) => {
  const result = { tagged: 0, skipped: 0 };
  for (const memoId of new Set(input.memoIds)) {
    let outcome: Awaited<ReturnType<typeof tagMemo>>;
    try {
      // The note can change between the read and the guarded write, so read it once more.
      outcome = await tagMemo(input, memoId).catch(() => tagMemo(input, memoId));
    } catch (error) {
      console.error("Could not tag note", error);
      outcome = "skipped";
    }
    if (outcome !== "unchanged") result[outcome] += 1;
  }
  return result;
};
