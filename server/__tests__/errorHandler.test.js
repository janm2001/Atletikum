const multer = require("multer");
const errorHandler = require("../middleware/errorHandler");

describe("errorHandler", () => {
  it("keeps internal details out of retryable errors", () => {
    const response = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    errorHandler(new Error("Database internals"), { requestId: "trace" }, response, jest.fn());
    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      code: "SERVER_ERROR", message: "Greška na serveru", status: "error",
      requestId: "trace", retryable: true,
    });
  });

  it("maps multer file-size errors to a 400 response", () => {
    const error = new multer.MulterError("LIMIT_FILE_SIZE");
    const response = {
      headersSent: false,
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    errorHandler(error, {}, response, jest.fn());

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({
      status: "fail",
      code: "INVALID_UPLOAD",
      retryable: false,
      message: "Datoteka može imati najviše 5 MB.",
    });
  });
});
