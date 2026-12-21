jest.mock("../models/WeeklyPlan", () => ({
  WeeklyPlan: { findOneAndUpdate: jest.fn() },
}));
jest.mock("../models/Workout", () => ({ Workout: { find: jest.fn() } }));

const { WeeklyPlan } = require("../models/WeeklyPlan");
const { Workout } = require("../models/Workout");
const { makeLeanQuery } = require("../testUtils/queryMocks");
const { markDayComplete } = require("../services/weeklyPlanService");

describe("workout plan completion", () => {
  const session = { id: "save" };
  const params = {
    userId: "u",
    user: { _id: "u", level: 2, trainingFrequency: 3, focus: "snaga" },
    loggedAt: new Date("2026-03-22T23:59:59Z"),
    day: 7,
    session,
  };
  const filter = { userId: "u", weekStart: new Date("2026-03-16T00:00:00Z") };

  beforeEach(() => jest.clearAllMocks());

  it("adds the day once to the week of the log in the save transaction", async () => {
    WeeklyPlan.findOneAndUpdate.mockReturnValueOnce(makeLeanQuery({ completedDays: [7] }));
    await markDayComplete(params);
    expect(WeeklyPlan.findOneAndUpdate).toHaveBeenCalledWith(
      filter, { $addToSet: { completedDays: 7 } }, expect.objectContaining({ session }),
    );
    expect(Workout.find).not.toHaveBeenCalled();
  });

  it("creates the plan with the logged day on the first direct workout visit", async () => {
    WeeklyPlan.findOneAndUpdate
      .mockReturnValueOnce(makeLeanQuery(null))
      .mockReturnValueOnce(makeLeanQuery({ completedDays: [7] }));
    const query = { select: jest.fn().mockReturnThis(), session: jest.fn().mockReturnThis(),
      ...makeLeanQuery([{ _id: "w", requiredLevel: 1 }]) };
    Workout.find.mockReturnValue(query);

    await expect(markDayComplete(params)).resolves.toEqual({ completedDays: [7] });
    expect(query.session).toHaveBeenCalledWith(session);
    expect(WeeklyPlan.findOneAndUpdate).toHaveBeenLastCalledWith(
      filter,
      {
        $addToSet: { completedDays: 7 },
        $setOnInsert: expect.objectContaining({
          targetSessions: 3,
          suggestedWorkouts: expect.arrayContaining([expect.objectContaining({ workoutId: "w" })]),
        }),
      },
      expect.objectContaining({ session, upsert: true }),
    );
  });
});
