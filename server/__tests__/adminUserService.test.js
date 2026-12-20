const mongoose = require("mongoose");
const { User } = require("../models/User");
const { listUsers, changeRole, deleteUser } = require("../services/adminUserService");
const {
  validateListUsers,
  validateChangeRole,
  validateDeleteUser,
} = require("../validators/adminUserValidator");

const actorId = String(new mongoose.Types.ObjectId());
const target = { _id: new mongoose.Types.ObjectId(), username: "Marko" };
const id = String(target._id);
const session = {};
const personal = {
  Workout: { createdBy: target._id },
  WorkoutLog: { user: id },
  ExerciseProgression: { userId: target._id },
  WeeklyPlan: { userId: target._id },
  UserChallengeProgress: { userId: id },
  XpLedger: { user: id },
  QuizCompletion: { user: id },
  QuizCooldown: { user: id },
  ArticleBookmark: { user: id },
  AnalyticsEvent: { userId: target._id },
};

afterEach(() => jest.restoreAllMocks());

it("filters by role and literal search, paginates and includes only account fields", async () => {
  jest.spyOn(User, "countDocuments").mockResolvedValueOnce(45).mockResolvedValueOnce(21);
  const query = User.find();
  jest.spyOn(query, "lean").mockResolvedValue([target]);
  jest.spyOn(User, "find").mockImplementation((filter) => query.find(filter));
  const result = await listUsers({ role: "user", search: "X+.", page: 2 });
  expect(result).toEqual({ users: [target], page: 2, pages: 2, matched: 21, total: 45 });
  expect(query.getFilter()).toEqual({
    role: "user", $or: [{ username: /X\+\./i }, { email: /X\+\./i }],
  });
  expect(query.projection()).toEqual({
    _id: 1, username: 1, email: 1, role: 1, level: 1, createdAt: 1,
  });
  expect(query.getOptions()).toMatchObject({ skip: 20, limit: 20, sort: { createdAt: -1, _id: -1 } });
});

describe("admin account changes", () => {
  beforeEach(() => {
    jest.spyOn(mongoose.connection, "transaction").mockImplementation((fn) => fn(session));
    jest.spyOn(User, "updateOne").mockResolvedValue({ matchedCount: 1 });
    jest.spyOn(User, "deleteOne").mockResolvedValue({ deletedCount: 1 });
    const query = User.findById(id);
    jest.spyOn(query, "lean").mockResolvedValue(target);
    jest.spyOn(User, "findById").mockReturnValue(query);
    for (const name of Object.keys(personal)) {
      jest.spyOn(mongoose.model(name), "deleteMany").mockResolvedValue({});
    }
  });

  it("prevents self-deletion and self-demotion for alternative ID casing", async () => {
    await expect(deleteUser(id, id.toUpperCase(), "Marko")).rejects.toMatchObject({ statusCode: 403 });
    await expect(changeRole(id, id.toUpperCase(), "user")).rejects.toMatchObject({ statusCode: 403 });
    expect(User.updateOne).not.toHaveBeenCalled();
    expect(User.deleteOne).not.toHaveBeenCalled();
  });

  it("rechecks the acting admin with a write on every transaction attempt", async () => {
    User.updateOne.mockResolvedValueOnce({ matchedCount: 0 });
    await expect(changeRole(actorId, id, "user")).rejects.toMatchObject({ statusCode: 403 });
    expect(User.updateOne).toHaveBeenCalledWith(
      { _id: actorId, role: "admin" }, { $inc: { __v: 1 } }, expect.objectContaining({ session }),
    );
    expect(User.findById).not.toHaveBeenCalled();
  });

  it.each(["user", "admin"])("sets the role to %s in the same transaction", async (role) => {
    await changeRole(actorId, id, role);
    expect(User.updateOne).toHaveBeenLastCalledWith(
      { _id: target._id }, { $set: { role } }, expect.objectContaining({ session }),
    );
  });

  it.each(["marko", "Marko "])("requires an exact confirmation instead of %j", async (name) => {
    await expect(deleteUser(actorId, id, name)).rejects.toMatchObject({ statusCode: 400 });
    expect(User.deleteOne).not.toHaveBeenCalled();
  });

  it("uses the same session and owner filters for all personal records", async () => {
    await deleteUser(actorId, id, "Marko");
    expect(User.deleteOne).toHaveBeenCalledWith({ _id: target._id }, { session });
    for (const [model, filter] of Object.entries(personal)) {
      expect(mongoose.model(model).deleteMany).toHaveBeenCalledWith(filter, { session });
    }
  });

  it("propagates a cascade failure to abort the transaction", async () => {
    mongoose.model("WorkoutLog").deleteMany.mockRejectedValue(new Error("write failed"));
    await expect(deleteUser(actorId, id, "Marko")).rejects.toThrow("write failed");
    expect(mongoose.model("AnalyticsEvent").deleteMany).not.toHaveBeenCalled();
  });
});

it("rejects malformed queries, roles, IDs and confirmations", () => {
  for (const query of [{ page: "0" }, { page: "1.5" }, { search: {} }, { role: "owner" }]) {
    expect(() => validateListUsers({ query })).toThrow();
  }
  expect(() => validateChangeRole({ params: { id }, body: { role: "owner" } })).toThrow();
  expect(() => validateChangeRole({ params: { id: "x" }, body: { role: "user" } })).toThrow();
  expect(() => validateDeleteUser({ params: { id }, body: { username: {} } })).toThrow();
});
