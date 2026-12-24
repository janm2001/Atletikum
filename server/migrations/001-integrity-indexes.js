const { isDeepStrictEqual } = require("node:util");
const { WorkoutLog } = require("../models/WorkoutLog");
const models = [
  WorkoutLog, require("../models/QuizCompletion").QuizCompletion,
  require("../models/QuizCooldown").QuizCooldown, require("../models/XpLedger").XpLedger,
  require("../models/WeeklyPlan").WeeklyPlan, require("../models/WeeklyChallenge").WeeklyChallenge,
  require("../models/UserChallengeProgress").UserChallengeProgress,
  require("../models/ArticleBookmark").ArticleBookmark,
  require("../models/ExerciseProgression").ExerciseProgression, require("../models/User").User,
];

const legacy = (index) => index.name === "idempotencyKey_1" && index.unique && index.sparse &&
  isDeepStrictEqual(index.key, { idempotencyKey: 1 });

function matches(index, key, options) {
  return JSON.stringify(index.key) === JSON.stringify(key) && index.unique &&
    Boolean(index.sparse) === Boolean(options.sparse) &&
    isDeepStrictEqual(index.partialFilterExpression, options.partialFilterExpression) &&
    index.collation?.locale === options.collation?.locale &&
    index.collation?.strength === options.collation?.strength;
}

async function ensureIndexes({ apply = false } = {}) {
  const missing = [];
  for (const model of models) {
    const required = model.schema.indexes().filter(([, options]) => options.unique);
    if (apply) {
      for (const [key, options] of required) {
        await model.collection.createIndex(key, { ...options });
      }
    }
    const indexes = await model.listIndexes();
    for (const [key, options] of required) {
      if (!indexes.some((index) => matches(index, key, options))) {
        missing.push(model.modelName + " " + JSON.stringify(key));
      }
    }
  }
  if (missing.length) throw new Error("Missing required unique indexes: " + missing.join(", "));

  // Retire only the old global workout key, after verifying the scoped replacement.
  if ((await WorkoutLog.listIndexes()).some(legacy)) {
    if (!apply) throw new Error("Legacy global workout key still present");
    await WorkoutLog.collection.dropIndex("idempotencyKey_1");
  }
}

module.exports = { ensureIndexes };
