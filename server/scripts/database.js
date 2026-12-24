require("dotenv").config();
const mongoose = require("mongoose");
const { getMongoUri } = require("../config/env");
const { ensureIndexes } = require("../migrations/001-integrity-indexes");
const { auditXp } = require("../modules/progression/xpIntegrity");

async function main(command) {
  await mongoose.connect(getMongoUri(), { autoIndex: false, autoCreate: false });
  if (command === "audit") {
    const result = await auditXp((issue) => console.warn(JSON.stringify(issue)));
    console.log(result);
    if (result.inconsistent) process.exitCode = 1;
    return;
  }
  if (command === "migrate") {
    await ensureIndexes({ apply: true });
    await mongoose.connection.collection("schema_migrations").updateOne(
      { _id: "001-integrity-indexes" }, { $setOnInsert: { appliedAt: new Date() } }, { upsert: true },
    );
  }
  await ensureIndexes();
  console.log("Verified integrity indexes");
}

main(process.argv[2]).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
