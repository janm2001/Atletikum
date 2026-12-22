const { Achievement } = require("../models/Achievement");
const { User } = require("../models/User");
const { WorkoutLog } = require("../models/WorkoutLog");
const { QuizCompletion } = require("../models/QuizCompletion");
const { addUtcDays, startOfUtcDay } = require("./dateUtils");
const { attachSession, saveWithSession } = require("./mongoTransaction");
const { requireUserId } = require("./userIdentity");
const {
  applyAchievementReward,
  buildUnlockedAchievement,
  didEarnAchievement,
  filterPendingAchievements,
  getAchievementRequirements,
  getUnlockedAchievementIds,
  hasPerfectQuizCompletion,
} = require("./achievementEvaluation");
const { recordXpEvent } = require("../services/xpLedgerService");

const MAX_ACHIEVEMENT_XP_PER_BATCH = 500;

const getTodayRange = (now = new Date()) => {
  const today = startOfUtcDay(now);

  return {
    today,
    tomorrow: addUtcDays(today, 1),
  };
};

const checkSameDayActivity = async (userId, session) => {
  const { today, tomorrow } = getTodayRange();

  const range = { $gte: today, $lt: tomorrow };
  const workout = await attachSession(WorkoutLog.exists({ user: userId, date: range }), session);
  if (!workout) return false;
  return Boolean(await attachSession(
    QuizCompletion.exists({ user: userId, completedAt: range }),
    session,
  ));
};

const getAchievementContext = async ({ userId, pendingAchievements, session }) => {
  const requirements = getAchievementRequirements(pendingAchievements);

  // A transaction session supports one in-flight operation at a time.
  const workoutCount = requirements.needsWorkoutCount
    ? await attachSession(WorkoutLog.countDocuments({ user: userId }), session)
    : 0;
  const quizCount = requirements.needsQuizCount
    ? await attachSession(QuizCompletion.countDocuments({ user: userId }), session)
    : 0;
  const quizCompletions = requirements.needsPerfectQuiz
    ? await attachSession(
        QuizCompletion.find({ user: userId }).sort({ completedAt: -1 }).limit(50).lean(),
        session,
      )
    : [];
  const sameDayBoth = requirements.needsSameDayBoth
    ? await checkSameDayActivity(userId, session)
    : false;

  return {
    workoutCount,
    quizCount,
    hasPerfectQuiz: hasPerfectQuizCompletion(quizCompletions),
    sameDayBoth,
  };
};

const checkAndUnlockAchievements = async (
  userId,
  { session = null, user: existingUser = null } = {},
) => {
  const normalizedUserId = requireUserId({ userId });
  const user =
    existingUser ??
    (await attachSession(User.findById(normalizedUserId), session));
  if (!user) return [];

  const allAchievements = await attachSession(Achievement.find().lean(), session);
  const unlockedIds = getUnlockedAchievementIds(user.achievements);
  const pendingAchievements = filterPendingAchievements(allAchievements, unlockedIds);

  if (pendingAchievements.length === 0) {
    return [];
  }

  const achievementContext = await getAchievementContext({
    userId: normalizedUserId,
    pendingAchievements,
    session,
  });

  const newlyUnlocked = [];
  let remainingXpBudget = MAX_ACHIEVEMENT_XP_PER_BATCH;

  for (const achievement of pendingAchievements) {
    if (
      !didEarnAchievement(achievement, {
        user,
        ...achievementContext,
      })
    ) {
      continue;
    }

    const cappedXp = Math.min(achievement.xpReward, remainingXpBudget);
    const { brainXp, bodyXp } = user;
    applyAchievementReward(user, achievement, cappedXp);
    remainingXpBudget -= cappedXp;
    newlyUnlocked.push(buildUnlockedAchievement(achievement));

    const gains = { brain: user.brainXp - brainXp, body: user.bodyXp - bodyXp };
    for (const [category, amount] of Object.entries(gains)) {
      if (amount <= 0) continue;
      await recordXpEvent({
        userId: normalizedUserId,
        source: "achievement",
        amount,
        category,
        sourceEntityId: achievement._id.toString(),
        description: `Achievement: ${achievement.title}`,
        session,
      });
    }
  }

  if (newlyUnlocked.length > 0) {
    await saveWithSession(user, session);
  }

  return newlyUnlocked;
};

module.exports = { MAX_ACHIEVEMENT_XP_PER_BATCH, checkAndUnlockAchievements };
