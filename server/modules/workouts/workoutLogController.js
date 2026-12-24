const AppError = require("../../utils/AppError");
const asyncHandler = require("../../middleware/asyncHandler");
const workoutLogService = require("./workoutLogService");
const dailyLimitService = require("./dailyLimitService");

exports.getDailyProgress = asyncHandler(async (req, res) => {
  const progress = await dailyLimitService.getDailyProgress({
    userId: req.userId,
  });

  res.status(200).json({
    status: "success",
    data: progress,
  });
});

exports.getMyWorkoutLogs = asyncHandler(async (req, res) => {
  const result = await workoutLogService.getMyWorkoutLogs({
    userId: req.userId,
    page: req.validatedQuery.page,
    limit: req.validatedQuery.limit,
  });

  res.status(200).json({
    status: "success",
    data: result,
  });
});

exports.getLatestWorkoutLog = asyncHandler(async (req, res) => {
  const workoutLog = await workoutLogService.getLatestWorkoutLog({
    userId: req.userId,
    workoutId: req.params.workoutId,
  });

  if (!workoutLog) {
    return res.status(204).send();
  }

  return res.status(200).json({
    status: "success",
    data: { workoutLog },
  });
});

exports.createWorkoutLog = asyncHandler(async (req, res) => {
  // A queued request may cross a logout or an account switch in another tab.
  const owner = req.get("X-Workout-Owner");
  if (owner && owner !== req.userId) {
    throw new AppError("Trening pripada drugom korisniku.", 409, {
      code: "WORKOUT_OWNER_MISMATCH",
    });
  }
  const result = await workoutLogService.createWorkoutLog({
    user: req.user,
    userId: req.userId,
    payload: req.body,
    idempotencyKey: req.headers["x-idempotency-key"],
  });

  res.status(201).json({
    status: "success",
    data: result,
  });
});
