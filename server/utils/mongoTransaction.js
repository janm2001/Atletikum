const mongoose = require("mongoose");

const attachSession = (operation, session) => {
  if (!session || !operation || typeof operation.session !== "function") {
    return operation;
  }

  return operation.session(session);
};

const createWithSession = async (Model, document, session) => {
  if (!session) {
    return Model.create(document);
  }

  const [createdDocument] = await Model.create([document], { session });
  return createdDocument;
};

const saveWithSession = async (document, session) => {
  if (!document) {
    return document;
  }

  if (!session) {
    return document.save();
  }

  return document.save({ session });
};

// Mongoose delegates retries to withTransaction. An uncertain commit must
// never cause the application to replay the entire business operation.
const runInTransaction = (work) => mongoose.connection.transaction(work);

module.exports = {
  attachSession,
  createWithSession,
  runInTransaction,
  saveWithSession,
};
