const { stripTypeScriptTypes } = require("node:module");

// Keep Jest's CommonJS loader consistent with Node's native .ts loader.
exports.process = (source) => ({ code: stripTypeScriptTypes(source) });
