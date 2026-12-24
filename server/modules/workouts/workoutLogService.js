const { WorkoutLog } = require("../../models/WorkoutLog");
const { requireUserId } = require("../../utils/userIdentity");
const { createWorkoutLog } = require("./completeWorkout");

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

module.exports = {
  getMyWorkoutLogs,
  getLatestWorkoutLog,
  createWorkoutLog,
};
