const mongoose = require("mongoose");
const multer = require("multer");

const isCastError = (error) => error instanceof mongoose.Error.CastError;
const isValidationError = (error) =>
  error instanceof mongoose.Error.ValidationError;
const isDuplicateKeyError = (error) => error?.code === 11000;
const isMulterError = (error) => error instanceof multer.MulterError;

const getMulterMessage = (error) => {
  switch (error.code) {
    case "LIMIT_FILE_SIZE":
      return "Datoteka može imati najviše 5 MB.";
    case "LIMIT_FILE_COUNT":
      return "Moguće je poslati samo jednu datoteku.";
    case "LIMIT_FIELD_COUNT":
      return "Poslano je previše polja u obrascu.";
    case "LIMIT_FIELD_KEY":
      return "Naziv jednog od polja u obrascu je predugačak.";
    case "LIMIT_FIELD_VALUE":
      return "Jedno od polja u obrascu je preveliko.";
    case "LIMIT_UNEXPECTED_FILE":
      return "Neočekivano polje za upload datoteke.";
    default:
      return error.message || "Upload datoteke nije valjan.";
  }
};

const codes = {
  400: "INVALID_REQUEST", 401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND",
  409: "CONFLICT", 413: "PAYLOAD_TOO_LARGE", 422: "VALIDATION_FAILED",
  429: "LIMIT_REACHED", 503: "SERVICE_UNAVAILABLE",
};

const errorHandler = (error, request, response, next) => {
  if (response.headersSent) return next(error);

  const send = (status, message, code, details = {}) => response.status(status).json({
    ...details,
    status: status >= 500 ? "error" : "fail",
    code: code ?? codes[status] ?? (status >= 500 ? "SERVER_ERROR" : "INVALID_REQUEST"),
    message,
    retryable: status >= 500 || status === 408 || code === "RATE_LIMITED",
    requestId: request.requestId,
  });

  if (isMulterError(error)) return send(400, getMulterMessage(error), "INVALID_UPLOAD");
  if (isCastError(error)) return send(400, "Kriva vrijednost " + error.path, "INVALID_FIELD");
  if (isValidationError(error)) {
    const message = Object.values(error.errors).map((field) => field.message).join(", ");
    return send(400, message, "VALIDATION_FAILED");
  }
  if (isDuplicateKeyError(error)) {
    return send(409, "Podatak već postoji.", "DUPLICATE_KEY");
  }
  if (error.type === "entity.parse.failed") return send(400, "Neispravan JSON.", "INVALID_JSON");
  if (error.type === "entity.too.large") return send(413, "Zahtjev je prevelik.");
  if (!error.isOperational) return send(500, "Greška na serveru");
  return send(error.statusCode, error.message, error.details?.code, error.details);
};

module.exports = errorHandler;
