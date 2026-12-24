const express = require("express");
const workoutLogController = require("./workoutLogController");
const { protect } = require("../../middleware/authMiddleware");
const { workoutLogCreationLimiter } = require("../../middleware/rateLimiters");
const validate = require("../../middleware/validate");
const {
  validateCreateWorkoutLogRequest,
  validateGetLatestWorkoutLogRequest,
  validateGetWorkoutLogsRequest,
} = require("./workoutLogValidator");

const router = express.Router();

router.use(protect);

router.get("/daily-progress", workoutLogController.getDailyProgress);

router.get(
  "/latest/:workoutId",
  validate(validateGetLatestWorkoutLogRequest),
  workoutLogController.getLatestWorkoutLog,
);

router
  .route("/")
  .get(validate(validateGetWorkoutLogsRequest), workoutLogController.getMyWorkoutLogs)
  .post(
    workoutLogCreationLimiter,
    validate(validateCreateWorkoutLogRequest),
    workoutLogController.createWorkoutLog,
  );

module.exports = router;
