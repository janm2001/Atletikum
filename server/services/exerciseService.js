const { listExercises, invalidateExercises } = require("../modules/catalog/exerciseCache.ts");
const { Exercise } = require("../models/Exercise");
const { ensureResourceExists } = require("../utils/serviceGuards");

const getAllExercises = async () => {
  return listExercises(async () => Exercise.find().sort({ createdAt: -1 }).lean());
};

const getExerciseById = async (exerciseId) => {
  return ensureResourceExists(
    await Exercise.findById(exerciseId).lean(),
    "Exercise not found",
  );
};

const createExercise = async (payload) => {
  const created = await Exercise.create(payload);
  await invalidateExercises();
  return created;
};

const updateExercise = async (exerciseId, payload) => {
  const updated = ensureResourceExists(
    await Exercise.findByIdAndUpdate(exerciseId, payload, {
      returnDocument: "after",
      runValidators: true,
    }),
    "Exercise not found",
  );
  await invalidateExercises();
  return updated;
};

const deleteExercise = async (exerciseId) => {
  ensureResourceExists(
    await Exercise.findByIdAndDelete(exerciseId),
    "Exercise not found",
  );
  await invalidateExercises();
};

module.exports = {
  getAllExercises,
  getExerciseById,
  createExercise,
  updateExercise,
  deleteExercise,
};
