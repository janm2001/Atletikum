const { runSubmission, submissionConflict } = require("../utils/submission");
const { WorkoutLog } = require("../models/WorkoutLog");
const { Workout } = require("../models/Workout");
const AppError = require("../utils/AppError");
const {
  normalizeCompletedExercise,
  calculateWorkoutXp,
  flagPersonalBests,
} = require("../utils/workoutMetrics");
const {
  attachSession,
  createWithSession,
} = require("../utils/mongoTransaction");
const { requireUserId } = require("../utils/userIdentity");
const { sanitizeUser } = require("../utils/sanitizeUser");
const { applyUserProgress } = require("./userProgressService");
const { syncWorkoutProgressions } = require("./progressionService");
const { updateChallengeProgress } = require("./weeklyChallengeService");
const { markDayComplete } = require("./weeklyPlanService");
const {
  checkDailyLimitReached,
  getNextAvailableDaySlot,
} = require("./dailyLimitService");
const { getIsoWeekDay } = require("../utils/dateUtils");
const {
  ensureAdminOrOwner,
  ensureResourceExists,
} = require("../utils/serviceGuards");

const DUPLICATE_WINDOW_MS = 60 * 1000;

const getMyWorkoutLogs = async ({ userId, user, page = 1, limit = 30 }) => {
  const normalizedUserId = requireUserId({ userId, user });

  const skip = (page - 1) * limit;

  const [logs, total] = await Promise.all([
    WorkoutLog.find({ user: normalizedUserId })
      .sort({ date: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    WorkoutLog.countDocuments({ user: normalizedUserId }),
  ]);

  return {
    logs,
    total,
    page,
    totalPages: Math.ceil(total / limit) || 1,
  };
};

const getLatestWorkoutLog = async ({ userId, user, workoutId }) => {
  const normalizedUserId = requireUserId({ userId, user });

  return WorkoutLog.findOne({
    user: normalizedUserId,
    workoutId,
  })
    .sort({ date: -1 })
    .lean();
};

const createWorkoutLog = async ({ user, userId, payload, idempotencyKey }) => {
  const normalizedUserId = requireUserId({ userId, user });
  const { workoutId, completedExercises } = payload;
  const now = new Date();

  const replay = (log, currentUser = user) => {
    // Logs from before request hashing can only be checked by workout ID.
    if (String(log.workoutId) !== String(workoutId)) throw submissionConflict();
    return {
      workoutLog: log,
      user: sanitizeUser(currentUser),
      newAchievements: [],
      totalXpGained: log.totalXpGained ?? 0,
      personalBests: (log.completedExercises ?? []).filter((exercise) => exercise.isPersonalBest),
    };
  };

  return runSubmission({
    Model: WorkoutLog, userId: normalizedUserId, key: idempotencyKey, payload, replay,
  }, async (session, receipt) => {
    const workoutDoc = await attachSession(
      Workout.findById(workoutId).lean(),
      session,
    );
    ensureResourceExists(workoutDoc, "Workout nije pronađen.");

    const duplicateLog = await attachSession(
      WorkoutLog.exists({
        user: normalizedUserId,
        workoutId: workoutDoc._id,
        date: { $gte: new Date(now.getTime() - DUPLICATE_WINDOW_MS) },
      }),
      session,
    );
    if (duplicateLog) {
      throw new AppError(
        "Trening je već spremljen. Pričekajte prije ponovnog spremanja.",
        409,
      );
    }

    const dailyLimitReached = await checkDailyLimitReached({
      now,
      userId: normalizedUserId,
      session,
    });
    if (dailyLimitReached) {
      throw new AppError(
        "Dosegnuli ste dnevni limit treninga. Nastavite sutra!",
        429,
        { code: "DAILY_WORKOUT_LIMIT_REACHED" },
      );
    }

    const daySlot = await getNextAvailableDaySlot({
      now,
      userId: normalizedUserId,
      session,
    });

    const createdBy = workoutDoc.createdBy
      ? String(workoutDoc.createdBy)
      : null;
    const isGlobal = createdBy === null;
    if (!isGlobal) {
      ensureAdminOrOwner({
        ownerId: createdBy,
        userId: normalizedUserId,
        userRole: user.role,
        message: "Workout nije pronađen.",
      });
    }

    if (isGlobal && (user.level ?? 1) < (workoutDoc.requiredLevel ?? 1)) {
      throw new AppError("Ovaj workout još nije otključan.", 403);
    }

    const workoutExercisesById = new Map(
      workoutDoc.exercises.map((exercise) => [
        String(exercise.exerciseId),
        exercise,
      ]),
    );

    const normalizedExercises = completedExercises.map((exercise) => {
      const workoutExercise = workoutExercisesById.get(
        String(exercise.exerciseId),
      );
      if (!workoutExercise) {
        throw new AppError("Workout sadrži nevažeću vježbu u logu.", 400);
      }

      return normalizeCompletedExercise(exercise, workoutExercise);
    });

    const previousLogs = await attachSession(
      WorkoutLog.find({
        user: normalizedUserId,
        "completedExercises.exerciseId": {
          $in: normalizedExercises.map((exercise) => exercise.exerciseId),
        },
      })
        .select("completedExercises")
        .lean(),
      session,
    );

    const previousExercises = previousLogs.flatMap(
      (workoutLog) => workoutLog.completedExercises ?? [],
    );
    const completedWithPersonalBests = flagPersonalBests(
      normalizedExercises,
      previousExercises,
    );

    const xpGain = calculateWorkoutXp(workoutDoc, completedWithPersonalBests);

    const workoutLog = await createWithSession(
      WorkoutLog,
      {
        user: normalizedUserId,
        workoutId: workoutDoc._id,
        workout: workoutDoc.title,
        requiredLevel: workoutDoc.requiredLevel,
        completedExercises: completedWithPersonalBests,
        totalXpGained: xpGain,
        date: now,
        daySlot,
        ...receipt,
      },
      session,
    );

    await syncWorkoutProgressions({
      userId: normalizedUserId,
      workout: workoutDoc,
      completedExercises: completedWithPersonalBests,
      session,
    });

    const progress = await applyUserProgress({
      now,
      userId: normalizedUserId,
      bodyXp: xpGain,
      shouldUpdateStreak: true,
      shouldUnlockAchievements: true,
      session,
      source: "workout",
      sourceEntityId: workoutLog._id,
      description: `Workout: ${workoutDoc.title}`,
    });

    await updateChallengeProgress({
      now,
      userId: normalizedUserId,
      type: "workout",
      session,
    });

    const loggedAt = workoutLog.date ?? now;
    await markDayComplete({
      userId: normalizedUserId,
      user,
      day: getIsoWeekDay(loggedAt),
      loggedAt,
      session,
    });

    return {
      workoutLog,
      user: progress.user,
      newAchievements: progress.newAchievements,
      totalXpGained: xpGain,
      personalBests: completedWithPersonalBests.filter(
        (exercise) => exercise.isPersonalBest,
      ),
    };
  });
};

module.exports = {
  getMyWorkoutLogs,
  getLatestWorkoutLog,
  createWorkoutLog,
};
