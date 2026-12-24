const cors = require("cors");
const { getClientUrl } = require("../config/env");

module.exports = cors({
  origin: getClientUrl(),
  credentials: true,
  exposedHeaders: ["X-Request-Id"],
});
