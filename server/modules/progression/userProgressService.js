const { User } = require("../../models/User");
const { awardXp } = require("./awardXp.ts");
const { sanitizeUser } = require("../../utils/sanitizeUser");
const { checkAndUnlockAchievements } = require("./achievementChecker");
const { updateDailyStreak } = require("./updateDailyStreak");
const { attachSession, saveWithSession } = require("../../utils/mongoTransaction");
const { requireUserId } = require("../../utils/userIdentity");

const loadUser = (userId, session) =>
  attachSession(User.findById(userId), session);

const applyUserProgress = async ({
  userId,
  now,
  brainXp = 0,
  bodyXp = 0,
  shouldUpdateStreak = false,
  shouldUnlockAchievements = false,
  session = null,
  source = null,
  sourceEntityId = null,
  description = "",
}) => {
  const normalizedUserId = requireUserId({ userId });
  let user = await loadUser(normalizedUserId, session);

  if (user && (brainXp > 0 || bodyXp > 0)) {
    await awardXp({
      user, userId: normalizedUserId, brainXp, bodyXp, source, sourceEntityId, description, session,
    });
    await saveWithSession(user, session);
  }

  if (shouldUpdateStreak) {
    user =
      (await updateDailyStreak(normalizedUserId, { session, now })) ??
      user;
  }

  const newAchievements = shouldUnlockAchievements
    ? await checkAndUnlockAchievements(normalizedUserId, { session, user, now })
    : [];

  return {
    user: sanitizeUser(user),
    newAchievements,
  };
};

module.exports = {
  applyUserProgress,
};
