jest.mock("../services/weeklyPlanService", () => ({
  markDayComplete: jest.fn().mockResolvedValue({}),
}));

jest.mock("../models/WorkoutLog", () => ({
  WorkoutLog: {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    exists: jest.fn(),
  },
}));

jest.mock("../models/Workout", () => ({
  Workout: {
    findById: jest.fn(),
  },
}));

jest.mock("../modules/progression/userProgressService", () => ({
  applyUserProgress: jest.fn(),
}));

jest.mock("../services/progressionService", () => ({
  syncWorkoutProgressions: jest.fn(),
}));

jest.mock("../services/weeklyChallengeService", () => ({
  updateChallengeProgress: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../utils/mongoTransaction", () => ({
  attachSession: jest.fn((operation) => operation),
  createWithSession: jest.fn(async (Model, document) => Model.create(document)),
  runInTransaction: jest.fn(async (work) => work({ id: "session-1" })),
}));

jest.mock("../modules/workouts/workoutMetrics.ts", () => ({
  normalizeCompletedExercise: jest.fn(),
  calculateWorkoutXp: jest.fn(),
  flagPersonalBests: jest.fn(),
}));

jest.mock("../modules/workouts/dailyLimitService", () => ({
  checkDailyLimitReached: jest.fn().mockResolvedValue(false),
  getNextAvailableDaySlot: jest.fn().mockResolvedValue(1),
}));

const { WorkoutLog } = require("../models/WorkoutLog");
const { Workout } = require("../models/Workout");
const { applyUserProgress } = require("../modules/progression/userProgressService");
const { syncWorkoutProgressions } = require("../services/progressionService");
const {
  normalizeCompletedExercise,
  calculateWorkoutXp,
  flagPersonalBests,
} = require("../modules/workouts/workoutMetrics.ts");
const {
  createWithSession,
  runInTransaction,
} = require("../utils/mongoTransaction");
const {
  makeLeanQuery,
  makeSelectLeanQuery,
  makeSortLeanQuery,
} = require("../testUtils/queryMocks");
const workoutLogService = require("../modules/workouts/workoutLogService");

describe("workoutLogService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("creates a workout log and applies body XP progress", async () => {
    Workout.findById.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        _id: "workout-1",
        title: "Power Session",
        requiredLevel: 2,
        exercises: [
          { exerciseId: "exercise-1", reps: "6", sets: 2, baseXp: 40 },
        ],
      }),
    });
    WorkoutLog.exists.mockResolvedValue(null);
    normalizeCompletedExercise.mockReturnValue({
      exerciseId: "exercise-1",
      resultValue: 6,
      loadKg: 100,
      rpe: 7,
      isPersonalBest: false,
    });
    WorkoutLog.find.mockReturnValue(makeSelectLeanQuery([]));
    flagPersonalBests.mockReturnValue([
      {
        exerciseId: "exercise-1",
        resultValue: 6,
        loadKg: 100,
        rpe: 7,
        isPersonalBest: true,
      },
    ]);
    calculateWorkoutXp.mockReturnValue(40);
    WorkoutLog.create.mockResolvedValue({ _id: "log-1" });
    applyUserProgress.mockResolvedValue({
      user: { _id: "user-1", bodyXp: 140 },
      newAchievements: [{ key: "first-log" }],
    });

    const result = await workoutLogService.createWorkoutLog({
      user: { _id: "user-1", level: 3 },
      payload: {
        workoutId: "workout-1",
        completedExercises: [
          { exerciseId: "exercise-1", resultValue: 6, rpe: 7 },
        ],
      },
    });

    expect(runInTransaction).toHaveBeenCalled();
    expect(createWithSession).toHaveBeenCalledWith(
      WorkoutLog,
      expect.objectContaining({
        user: "user-1",
        workoutId: "workout-1",
        totalXpGained: 40,
      }),
      expect.objectContaining({ id: "session-1" }),
    );
    expect(syncWorkoutProgressions).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        session: expect.objectContaining({ id: "session-1" }),
      }),
    );
    expect(applyUserProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        bodyXp: 40,
        shouldUpdateStreak: true,
        shouldUnlockAchievements: true,
        session: expect.objectContaining({ id: "session-1" }),
      }),
    );
    expect(result.personalBests).toEqual([
      expect.objectContaining({
        exerciseId: "exercise-1",
        isPersonalBest: true,
      }),
    ]);
  });

  it("rejects a private workout owned by another user", async () => {
    Workout.findById.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        _id: "workout-1",
        title: "Private Session",
        requiredLevel: 1,
        createdBy: "owner-1",
        exercises: [
          { exerciseId: "exercise-1", reps: "5", sets: 3, baseXp: 30 },
        ],
      }),
    });
    WorkoutLog.exists.mockResolvedValue(null);

    await expect(
      workoutLogService.createWorkoutLog({
        user: { _id: "user-1", role: "user", level: 2 },
        payload: {
          workoutId: "workout-1",
          completedExercises: [
            { exerciseId: "exercise-1", resultValue: 5, rpe: 7 },
          ],
        },
      }),
    ).rejects.toThrow("Workout nije pronađen.");
  });

  it("rejects duplicate workout submissions within the deduplication window", async () => {
    Workout.findById.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        _id: "workout-1",
        title: "Power Session",
        requiredLevel: 1,
        exercises: [
          { exerciseId: "exercise-1", reps: "6", sets: 2, baseXp: 40 },
        ],
      }),
    });
    WorkoutLog.exists.mockResolvedValue({ _id: "existing-log" });

    await expect(
      workoutLogService.createWorkoutLog({
        user: { _id: "user-1", role: "user", level: 3 },
        payload: {
          workoutId: "workout-1",
          completedExercises: [
            { exerciseId: "exercise-1", resultValue: 6, rpe: 7 },
          ],
        },
      }),
    ).rejects.toThrow(
      "Trening je već spremljen. Pričekajte prije ponovnog spremanja.",
    );
    expect(WorkoutLog.create).not.toHaveBeenCalled();
  });

  it("returns latest workout log by workout id for user", async () => {
    const latestLog = { _id: "log-2", workoutId: "workout-1" };
    WorkoutLog.findOne.mockReturnValue(makeSortLeanQuery(latestLog));

    const result = await workoutLogService.getLatestWorkoutLog({
      userId: "user-1",
      workoutId: "workout-1",
    });

    expect(WorkoutLog.findOne).toHaveBeenCalledWith({
      user: "user-1",
      workoutId: "workout-1",
    });
    expect(result).toEqual(latestLog);
  });

  it("returns existing log for same idempotency key", async () => {
    const existingLog = {
      _id: "existing-log",
      workoutId: "workout-1",
      totalXpGained: 35,
      completedExercises: [{ exerciseId: "exercise-1", isPersonalBest: true }],
    };
    Workout.findById.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        _id: "workout-1",
        title: "Power Session",
        requiredLevel: 2,
        exercises: [
          { exerciseId: "exercise-1", reps: "6", sets: 2, baseXp: 40 },
        ],
      }),
    });
    WorkoutLog.findOne.mockReturnValue(makeLeanQuery(existingLog));

    const result = await workoutLogService.createWorkoutLog({
      user: { _id: "user-1", level: 3, role: "user" },
      payload: {
        workoutId: "workout-1",
        completedExercises: [
          { exerciseId: "exercise-1", resultValue: 6, rpe: 7 },
        ],
      },
      idempotencyKey: "same-key",
    });

    expect(result).toEqual({
      workoutLog: existingLog,
      user: expect.objectContaining({ _id: "user-1", level: 3 }),
      newAchievements: [],
      totalXpGained: 35,
      personalBests: [{ exerciseId: "exercise-1", isPersonalBest: true }],
    });
    expect(WorkoutLog.create).not.toHaveBeenCalled();
    expect(WorkoutLog.exists).not.toHaveBeenCalled();
  });
});
