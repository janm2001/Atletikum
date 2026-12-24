require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const { app } = require("../index");
const mongoose = require("mongoose");
const { getMongoUri, validateServerEnvironment } = require("../config/env");
let connecting;

app.locals.ensureDatabase = async () => {
  if (mongoose.connection.readyState === 1) return;
  if (!connecting) {
    validateServerEnvironment();
    connecting = mongoose.connect(getMongoUri(), {
      autoIndex: process.env.NODE_ENV !== "production",
      serverSelectionTimeoutMS: 5000,
    }).finally(() => { connecting = undefined; });
  }
  await connecting;
};

module.exports = app;
