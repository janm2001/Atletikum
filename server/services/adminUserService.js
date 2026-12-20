const mongoose = require("mongoose");
const { User } = require("../models/User");
const { Workout } = require("../models/Workout");
const { WorkoutLog } = require("../models/WorkoutLog");
const { ExerciseProgression } = require("../models/ExerciseProgression");
const { WeeklyPlan } = require("../models/WeeklyPlan");
const { UserChallengeProgress } = require("../models/UserChallengeProgress");
const { XpLedger } = require("../models/XpLedger");
const { QuizCompletion } = require("../models/QuizCompletion");
const { QuizCooldown } = require("../models/QuizCooldown");
const { ArticleBookmark } = require("../models/ArticleBookmark");
const { AnalyticsEvent } = require("../models/AnalyticsEvent");
const AppError = require("../utils/AppError");
const { AUTH_MESSAGES } = require("../utils/authMessages");

const PAGE_SIZE = 20;

exports.listUsers = async ({ search = "", role, page = 1 }) => {
  const filter = {};
  if (role) filter.role = role;
  if (search.trim()) {
    const pattern = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ username: pattern }, { email: pattern }];
  }

  const [total, filtered] = await Promise.all([
    User.countDocuments({}),
    Object.keys(filter).length ? User.countDocuments(filter) : null,
  ]);
  const matched = filtered ?? total;
  const pages = Math.max(1, Math.ceil(matched / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const users = await User.find(filter)
    .select("_id username email role level createdAt")
    .sort({ createdAt: -1, _id: -1 })
    .skip((currentPage - 1) * PAGE_SIZE)
    .limit(PAGE_SIZE)
    .lean();

  return { users, total, matched, page: currentPage, pages };
};

const manageOtherUser = async (actorId, targetId, operation) => {
  const id = new mongoose.Types.ObjectId(targetId);
  if (id.equals(actorId)) {
    throw new AppError("Ne možete mijenjati vlastitu ulogu ili obrisati svoj račun.", 403);
  }

  return mongoose.connection.transaction(async (session) => {
    // A real write keeps this distinct admin in place until commit. A competing
    // demotion/deletion conflicts and a transaction retry rechecks the role.
    const actor = await User.updateOne(
      { _id: actorId, role: "admin" },
      { $inc: { __v: 1 } },
      { session, timestamps: false },
    );
    if (!actor.matchedCount) throw new AppError(AUTH_MESSAGES.unauthorizedRole, 403);

    const target = await User.findById(id).select("username").session(session).lean();
    if (!target) throw new AppError("Korisnik nije pronađen.", 404);
    await operation(target, session);
  });
};

exports.changeRole = (actorId, targetId, role) =>
  manageOtherUser(actorId, targetId, async (target, session) => {
    await User.updateOne({ _id: target._id }, { $set: { role } }, { session, runValidators: true });
  });

exports.deleteUser = (actorId, targetId, username) =>
  manageOtherUser(actorId, targetId, async (target, session) => {
    if (username !== target.username) {
      throw new AppError("Korisničko ime se ne podudara.", 400);
    }

    const id = target._id;
    await User.deleteOne({ _id: id }, { session });
    await Workout.deleteMany({ createdBy: id }, { session });
    for (const model of [WorkoutLog, XpLedger, QuizCompletion, QuizCooldown, ArticleBookmark]) {
      await model.deleteMany({ user: String(id) }, { session });
    }
    await UserChallengeProgress.deleteMany({ userId: String(id) }, { session });
    for (const model of [ExerciseProgression, WeeklyPlan, AnalyticsEvent]) {
      await model.deleteMany({ userId: id }, { session });
    }
  });
