const mongoose = require("mongoose");
const { runInTransaction } = require("../utils/mongoTransaction");

afterEach(() => jest.restoreAllMocks());

it("does not start a second transaction if the driver cannot confirm the commit", async () => {
  const error = Object.assign(new Error("Commit status unknown"), {
    errorLabels: ["UnknownTransactionCommitResult"],
  });
  const session = {
    withTransaction: jest.fn(async (callback) => {
      await callback(session);
      throw error;
    }),
    endSession: jest.fn().mockResolvedValue(undefined),
  };
  jest.spyOn(mongoose.connection, "startSession").mockResolvedValue(session);
  const work = jest.fn().mockResolvedValue("done");
  await expect(runInTransaction(work)).rejects.toBe(error);
  expect(work).toHaveBeenCalledTimes(1);
  expect(work).toHaveBeenCalledWith(session);
  expect(session.endSession).toHaveBeenCalledTimes(1);
});
