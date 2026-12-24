import { track } from "@/telemetry/analytics";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  addArticleToQuizCompletions,
  syncQuizStatusAfterSubmission,
} from "@/lib/query-cache";
import { invalidateQueryKeys } from "@/lib/query-invalidation";
import {
  getMyQuizCompletions,
  getQuizStatus,
  getRevisionQuiz,
  submitQuiz,
} from "@/api/quiz";
import { keys } from "../lib/query-keys";
import type { NewAchievement } from "../types/Achievement/achievement";
import type { QuizStatus, QuizSubmitResult } from "@/types/Article/quiz";

export type { NewAchievement };
export type { QuizStatus, QuizSubmitResult } from "@/types/Article/quiz";

export const useQuizStatus = (articleId: string) => {
  return useQuery<QuizStatus>({
    queryKey: keys.quiz.status(articleId),
    queryFn: () => getQuizStatus(articleId),
    enabled: !!articleId,
    staleTime: 0,
  });
};

export const useSubmitQuiz = () => {
  const queryClient = useQueryClient();

  return useMutation<
    QuizSubmitResult,
    Error,
    { articleId: string; submittedAnswers: number[]; idempotencyKey: string }
  >({
    mutationFn: submitQuiz,
    onSuccess: async (result, variables) => {
      track("quiz_completed");
      if (result.data.newAchievements?.length) track("achievement_unlocked");
      queryClient.setQueryData<QuizStatus | undefined>(
        keys.quiz.status(variables.articleId),
        () => syncQuizStatusAfterSubmission(result.data),
      );

      queryClient.setQueryData<string[] | undefined>(
        keys.quiz.completions(),
        (completedArticleIds) =>
          addArticleToQuizCompletions(
            completedArticleIds,
            variables.articleId,
          ),
      );

      await invalidateQueryKeys(queryClient, [
        { queryKey: keys.quiz.status(variables.articleId) },
        { queryKey: keys.quiz.completions() },
        { queryKey: keys.challenges.weekly() },
        { queryKey: keys.gamification.status() },
        { queryKey: keys.leaderboard.all },
      ]);
    },
  });
};

export const useMyQuizCompletions = () => {
  return useQuery<string[]>({
    queryKey: keys.quiz.completions(),
    queryFn: getMyQuizCompletions,
  });
};

export const useRevisionQuiz = () => {
  return useQuery({
    queryKey: keys.quiz.revision(),
    queryFn: getRevisionQuiz,
  });
};
