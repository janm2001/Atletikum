const { User } = require("../models/User");
const { createHash } = require("node:crypto");
const { attachSession, runInTransaction } = require("./mongoTransaction");
const AppError = require("./AppError");

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
}

function submissionConflict() {
  return new AppError("Ključ spremanja već je iskorišten za druge podatke.", 409, {
    code: "SUBMISSION_CONFLICT",
  });
}

// Keep the receipt on the completion itself. Older clients may omit the header.
async function runSubmission({ Model, userId, key, payload, replay }, work) {
  if (key === undefined) return runInTransaction((session) => work(session, {}));
  if (typeof key !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(key)) {
    throw new AppError("Neispravan ključ spremanja.", 400, { code: "INVALID_SUBMISSION_KEY" });
  }
  const requestHash = createHash("sha256").update(JSON.stringify(canonicalize(payload))).digest("hex");
  const find = (session) => attachSession(Model.findOne({ user: userId, idempotencyKey: key }).lean(), session);
  const recover = (row, currentUser) => {
    if (row.requestHash && row.requestHash !== requestHash) throw submissionConflict();
    return replay(row, currentUser);
  };

  try {
    return await runInTransaction(async (session) => {
      const row = await find(session);
      return row ? recover(row) : work(session, { idempotencyKey: key, requestHash });
    });
  } catch (error) {
    // A concurrent winner may only become visible after this transaction aborts.
    if (error.code === 11000 || error.cause?.code === 11000 ||
        error.hasErrorLabel?.("UnknownTransactionCommitResult")) {
      const committed = await find(null);
      if (committed) return recover(committed, await User.findById(userId).lean());
    }
    throw error;
  }
}

module.exports = { runSubmission, submissionConflict };
