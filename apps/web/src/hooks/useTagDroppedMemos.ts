import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { MemoDetail } from "@edgeever/shared";
import { isLocalDraftEquivalentToMemo } from "@/components/editor/editor-draft-state";
import type { AppNoticeDialogState, MemoView } from "@/lib/app-helpers";
import { localDb } from "@/lib/local-db";
import type { EdgeEverRepository } from "@/lib/repository";
import { addTagToMemos } from "@/lib/tag-memos";

const hasUnsavedDraft = async (memo: MemoDetail) => {
  const draft = await localDb.drafts.get(memo.id);
  return Boolean(draft && !isLocalDraftEquivalentToMemo(memo, draft));
};

export const useTagDroppedMemos = ({
  repository,
  memoView,
  clearMemoSelection,
  onNotice,
}: {
  repository: EdgeEverRepository;
  memoView: MemoView;
  clearMemoSelection: () => void;
  onNotice: (notice: AppNoticeDialogState) => void;
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ memoIds, tag }: { memoIds: string[]; tag: string }) =>
      addTagToMemos({ repository, memoIds, tag, hasUnsavedDraft }),
    onSuccess: async ({ tagged, skipped }, { tag }) => {
      // Sync now, as a move between notebooks does, instead of after the longer typing delay.
      if (tagged > 0) window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
      clearMemoSelection();
      if (skipped > 0) {
        onNotice({
          title: t("workspaceDialogs.tagNotesSkippedTitle"),
          description: t("workspaceDialogs.tagNotesSkippedDescription", { count: skipped, name: tag }),
        });
      }
      await Promise.all(["memos", "memo", "tags"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
    },
  });

  return (memoIds: string[], tag: string) => {
    if (memoView !== "notebook" || memoIds.length === 0 || mutation.isPending) return;
    mutation.mutate({ memoIds, tag });
  };
};
