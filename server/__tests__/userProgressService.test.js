jest.mock("../modules/progression/xpLedgerService", () => ({ recordXpEvent: jest.fn() }));
const { recordXpEvent } = require("../modules/progression/xpLedgerService");

jest.mock("../models/User", () => ({
  User: {
    findById: jest.fn(),
  },
}));

jest.mock("../utils/leveling", () => ({
  getLevelFromTotalXp: jest.fn(),
}));

jest.mock("../utils/sanitizeUser", () => ({
  sanitizeUser: jest.fn(),
}));

jest.mock("../modules/progression/achievementChecker", () => ({
  checkAndUnlockAchievements: jest.fn(),
}));

jest.mock("../modules/progression/updateDailyStreak", () => ({
  updateDailyStreak: jest.fn(),
}));

jest.mock("../utils/mongoTransaction", () => ({
  attachSession: jest.fn((operation) => operation),
  saveWithSession: jest.fn().mockResolvedValue(undefined),
}));

const { User } = require("../models/User");
const { getLevelFromTotalXp } = require("../utils/leveling");
const { sanitizeUser } = require("../utils/sanitizeUser");
const { checkAndUnlockAchievements } = require("../modules/progression/achievementChecker");
const { updateDailyStreak } = require("../modules/progression/updateDailyStreak");
const { saveWithSession } = require("../utils/mongoTransaction");
const { applyUserProgress } = require("../modules/progression/userProgressService");

const createUser = (overrides = {}) => ({
  _id: "user-1",
  username: "Ada",
  email: "ada@example.com",
  trainingFrequency: 3,
  focus: "snaga",
  level: 1,
  totalXp: 25,
  brainXp: 10,
  bodyXp: 15,
  dailyStreak: 2,
  role: "user",
  profilePicture: "",
  achievements: [],
  ...overrides,
});

describe("userProgressService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("applies XP, preserves session-aware orchestration, and sanitizes the updated user", async () => {
    const user = createUser();
    const streakUpdatedUser = createUser({
      level: 3,
      totalXp: 40,
      brainXp: 15,
      bodyXp: 25,
      dailyStreak: 3,
    });

    User.findById.mockReturnValue(user);
    getLevelFromTotalXp.mockReturnValue(3);
    updateDailyStreak.mockResolvedValue(streakUpdatedUser);
    checkAndUnlockAchievements.mockResolvedValue([{ key: "streak-3" }]);
    sanitizeUser.mockImplementation((currentUser) => ({
      _id: currentUser._id,
      totalXp: currentUser.totalXp,
      dailyStreak: currentUser.dailyStreak,
    }));

    const result = await applyUserProgress({
      userId: "user-1",
      brainXp: 5,
      source: "quiz",
      sourceEntityId: "attempt",
      bodyXp: 10,
      shouldUpdateStreak: true,
      shouldUnlockAchievements: true,
      session: { id: "session-1" },
    });

    expect(User.findById).toHaveBeenCalledWith("user-1");
    expect(getLevelFromTotalXp).toHaveBeenCalledWith(40);
    expect(saveWithSession).toHaveBeenCalledWith(user, {
      id: "session-1",
    });
    expect(updateDailyStreak).toHaveBeenCalledWith("user-1", {
      session: { id: "session-1" },
    });
    expect(checkAndUnlockAchievements).toHaveBeenCalledWith("user-1", {
      session: { id: "session-1" },
      user: streakUpdatedUser,
    });
    expect(sanitizeUser).toHaveBeenCalledWith(streakUpdatedUser);
    expect(result).toEqual({
      user: {
        _id: "user-1",
        totalXp: 40,
        dailyStreak: 3,
      },
      newAchievements: [{ key: "streak-3" }],
    });
  });

  it("waits for the first ledger entry before starting the second on the same session", async () => {
    User.findById.mockReturnValue(createUser());
    const session = { id: "split" };
    const events = [];
    recordXpEvent.mockImplementation(async ({ category }) => {
      events.push("start " + category);
      await Promise.resolve();
      events.push("finish " + category);
    });
    await applyUserProgress({
      userId: "user-1", brainXp: 25, bodyXp: 25, source: "weekly_challenge", sourceEntityId: "reward", session,
    });
    expect(events).toEqual(["start brain", "finish brain", "start body", "finish body"]);
    for (const [entry] of recordXpEvent.mock.calls) expect(entry.session).toBe(session);
  });

  it("refuses XP without a reward identity before saving any balance", async () => {
    User.findById.mockReturnValue(createUser());
    await expect(applyUserProgress({ userId: "user-1", brainXp: 10, session: {} }))
      .rejects.toThrow("reward identity");
    expect(saveWithSession).not.toHaveBeenCalled();
    expect(recordXpEvent).not.toHaveBeenCalled();
  });

  it("avoids unnecessary work when no XP, streak, or achievement updates are requested", async () => {
    const user = createUser();
    User.findById.mockReturnValue(user);
    sanitizeUser.mockReturnValue({ _id: "user-1" });

    const result = await applyUserProgress({ userId: "user-1" });

    expect(saveWithSession).not.toHaveBeenCalled();
    expect(updateDailyStreak).not.toHaveBeenCalled();
    expect(checkAndUnlockAchievements).not.toHaveBeenCalled();
    expect(sanitizeUser).toHaveBeenCalledWith(user);
    expect(result).toEqual({
      user: { _id: "user-1" },
      newAchievements: [],
    });
  });

  it("falls back to the loaded user when streak update returns null", async () => {
    const user = createUser();
    User.findById.mockReturnValue(user);
    getLevelFromTotalXp.mockReturnValue(2);
    updateDailyStreak.mockResolvedValue(null);
    sanitizeUser.mockImplementation((currentUser) => ({
      _id: currentUser._id,
      totalXp: currentUser.totalXp,
      level: currentUser.level,
      dailyStreak: currentUser.dailyStreak,
    }));

    const result = await applyUserProgress({
      userId: "user-1",
      brainXp: 5,
      source: "quiz",
      sourceEntityId: "attempt",
      shouldUpdateStreak: true,
      session: { id: "session-1" },
    });

    expect(saveWithSession).toHaveBeenCalledWith(user, {
      id: "session-1",
    });
    expect(updateDailyStreak).toHaveBeenCalledWith("user-1", {
      session: { id: "session-1" },
    });
    expect(sanitizeUser).toHaveBeenCalledWith(user);
    expect(result).toEqual({
      user: {
        _id: "user-1",
        totalXp: 30,
        level: 2,
        dailyStreak: 2,
      },
      newAchievements: [],
    });
  });
});
