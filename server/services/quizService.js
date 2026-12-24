const { runSubmission } = require("../utils/submission");
const { sanitizeUser } = require("../utils/sanitizeUser");
const { QuizCompletion } = require("../models/QuizCompletion");
const { QuizCooldown } = require("../models/QuizCooldown");
const { Article } = require("../models/Article");
const AppError = require("../utils/AppError");
const {
  buildRevisionEligibilityFilter,
  getQuizCooldownEnd,
  selectRandomEligibleRevisionCompletion,
} = require("../utils/quizTiming");
const {
  attachSession,
  createWithSession,
} = require("../utils/mongoTransaction");
const { scoreQuizSubmission } = require("../utils/quizScoring");
const { requireUserId } = require("../utils/userIdentity");
const { applyUserProgress } = require("../modules/progression/userProgressService");
const { updateChallengeProgress } = require("./weeklyChallengeService");
const QUIZ_SCORING_ERROR_MESSAGES = new Set([
  "Odgovori kviza moraju biti poslani kao polje.",
  "Broj odgovora mora odgovarati broju pitanja.",
  "Svaki odgovor mora biti važeći indeks opcije.",
  "Odgovor sadrži nevažeću opciju.",
]);

const findLastCompletion = ({ userId, articleId, session = null }) =>
  attachSession(
    QuizCompletion.findOne({
      user: userId,
      article: articleId,
    }).sort({ completedAt: -1 }),
    session,
  );

const buildQuizCooldownError = (nextAvailableAt) =>
  new AppError(
    `Kviz možete ponoviti nakon ${nextAvailableAt.toLocaleDateString("hr-HR")}`,
    429,
    { nextAvailableAt, code: "QUIZ_COOLDOWN" },
  );

class QuizReservationConflict extends Error {}

const reserveQuizAttempt = async ({
  userId,
  articleId,
  now,
  session,
  lastCompletion = null,
}) => {
  const nextAvailableAt = getQuizCooldownEnd(now);

  if (lastCompletion) {
    const legacyCooldownEnd = getQuizCooldownEnd(lastCompletion.completedAt);

    if (now < legacyCooldownEnd) {
      throw buildQuizCooldownError(legacyCooldownEnd);
    }
  }

  try {
    await attachSession(
      QuizCooldown.findOneAndUpdate(
        {
          user: userId,
          article: articleId,
          $or: [
            { nextAvailableAt: { $exists: false } },
            { nextAvailableAt: null },
            { nextAvailableAt: { $lte: now } },
          ],
        },
        {
          $set: { nextAvailableAt },
          $setOnInsert: {
            user: userId,
            article: articleId,
          },
        },
        { returnDocument: "after", upsert: true, runValidators: true },
      ),
      session,
    );

    return nextAvailableAt;
  } catch (error) {
    if (error?.code !== 11000) {
      throw error;
    }

    // A duplicate key aborts the transaction. Resolve the winning reservation
    // only after the driver has finished aborting this session.
    throw new QuizReservationConflict("Quiz already reserved", { cause: error });
  }
};

const buildQuizStatus = (lastCompletion) => {
  if (!lastCompletion) {
    return {
      canTakeQuiz: true,
      lastCompletion: null,
      nextAvailableAt: null,
    };
  }

  const cooldownEnd = getQuizCooldownEnd(lastCompletion.completedAt);
  const canTakeQuiz = new Date() >= cooldownEnd;

  return {
    canTakeQuiz,
    lastCompletion: {
      score: lastCompletion.score,
      totalQuestions: lastCompletion.totalQuestions,
      xpGained: lastCompletion.xpGained,
      completedAt: lastCompletion.completedAt,
      passed:
        lastCompletion.passed ??
        lastCompletion.score / lastCompletion.totalQuestions >= 0.5,
    },
    nextAvailableAt: canTakeQuiz ? null : cooldownEnd,
  };
};

const getQuizStatus = async ({ userId, articleId }) => {
  const normalizedUserId = requireUserId({ userId });
  const lastCompletion = await findLastCompletion({
    userId: normalizedUserId,
    articleId,
  });
  return buildQuizStatus(lastCompletion);
};

const buildInvalidQuizSubmissionError = (message) =>
  new AppError(message, 400);

const scoreSubmission = ({ quiz, submittedAnswers }) => {
  try {
    return scoreQuizSubmission(quiz, submittedAnswers);
  } catch (error) {
    if (QUIZ_SCORING_ERROR_MESSAGES.has(error?.message)) {
      throw buildInvalidQuizSubmissionError(error.message);
    }

    throw error;
  }
};

const submitQuiz = async ({ userId, user, articleId, submittedAnswers, idempotencyKey }) => {
  const normalizedUserId = requireUserId({ userId });

  const now = new Date();
  const replay = ({ score, totalQuestions, xpGained, completedAt, passed }, currentUser = user) => ({
    completion: { score, totalQuestions, xpGained, completedAt, passed },
    user: sanitizeUser(currentUser),
    newAchievements: [],
    nextAvailableAt: getQuizCooldownEnd(completedAt),
  });
  return runSubmission({
    Model: QuizCompletion, userId: normalizedUserId, key: idempotencyKey,
    payload: { articleId, submittedAnswers }, replay,
  }, async (session, receipt) => {
    const article = await attachSession(Article.findById(articleId).lean(), session);

    if (!article || !Array.isArray(article.quiz) || article.quiz.length === 0) {
      throw new AppError("Kviz nije dostupan za ovaj članak.", 404);
    }

    const lastCompletion = await findLastCompletion({
      userId: normalizedUserId,
      articleId,
      session,
    });

    const nextAvailableAt = await reserveQuizAttempt({
      userId: normalizedUserId,
      articleId,
      now,
      session,
      lastCompletion,
    });

    const quizResult = scoreSubmission({
      quiz: article.quiz,
      submittedAnswers,
    });
    const completion = await createWithSession(
      QuizCompletion,
      {
        user: normalizedUserId,
        article: articleId,
        ...receipt,
        completedAt: now,
        score: quizResult.score,
        totalQuestions: quizResult.totalQuestions,
        xpGained: quizResult.xpGained,
        passed: quizResult.passed,
        submittedAnswers: quizResult.submittedAnswers,
      },
      session,
    );

    const progress = await applyUserProgress({
      now,
      userId: normalizedUserId,
      brainXp: quizResult.xpGained,
      shouldUpdateStreak: quizResult.passed,
      shouldUnlockAchievements: quizResult.passed,
      session,
      source: "quiz",
      sourceEntityId: completion._id,
      description: `Quiz ${quizResult.passed ? "passed" : "failed"}: ${quizResult.score}/${quizResult.totalQuestions}`,
    });

    await updateChallengeProgress({ userId: normalizedUserId, type: "quiz", session, now });

    return {
      completion: {
        score: completion.score,
        totalQuestions: completion.totalQuestions,
        xpGained: completion.xpGained,
        completedAt: completion.completedAt,
        passed: completion.passed,
      },
      user: progress.user,
      newAchievements: progress.newAchievements,
      nextAvailableAt,
    };
  }).catch(async (error) => {
    if (!(error instanceof QuizReservationConflict)) throw error;
    const cooldown = await QuizCooldown.findOne({ user: normalizedUserId, article: articleId }).lean();
    if (cooldown?.nextAvailableAt > new Date()) {
      throw buildQuizCooldownError(cooldown.nextAvailableAt);
    }
    throw new AppError("Predaja kviza je u tijeku. Pokušajte ponovno.", 409);
  });
};

const getMyCompletions = async ({ userId }) => {
  const normalizedUserId = requireUserId({ userId });
  const completions = await QuizCompletion.find({ user: normalizedUserId })
    .sort({ completedAt: -1 })
    .lean();

  const completedArticleIds = [
    ...new Set(completions.map((completion) => completion.article.toString())),
  ];

  return {
    completedArticleIds,
    completions,
  };
};

const getRevisionQuiz = async ({ userId }) => {
  const normalizedUserId = requireUserId({ userId });
  const oldCompletions = await QuizCompletion.find(
    buildRevisionEligibilityFilter({ userId: normalizedUserId }),
  ).lean();

  if (oldCompletions.length === 0) {
    return null;
  }

  const random = selectRandomEligibleRevisionCompletion(oldCompletions);

  return {
    articleId: random.article,
    lastScore: random.score,
    totalQuestions: random.totalQuestions,
    completedAt: random.completedAt,
  };
};

module.exports = {
  getQuizStatus,
  submitQuiz,
  getMyCompletions,
  getRevisionQuiz,
};
