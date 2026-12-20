const AppError = require("../utils/AppError");
const { validateObjectId, validateRequiredString } = require("../utils/validationHelpers");

const validateRole = (role) => {
  if (!["user", "admin"].includes(role)) {
    throw new AppError("Uloga nije valjana.", 400);
  }
};

exports.validateListUsers = ({ query }) => {
  const { page, search, role } = query;
  if (page !== undefined && (typeof page !== "string" || !/^[1-9]\d{0,8}$/.test(page))) {
    throw new AppError("Broj stranice nije valjan.", 400);
  }
  if (search !== undefined && (typeof search !== "string" || search.length > 254)) {
    throw new AppError("Pojam za pretragu može imati najviše 254 znaka.", 400);
  }
  if (role !== undefined) validateRole(role);
};

exports.validateChangeRole = ({ params, body }) => {
  validateObjectId(params.id, "ID korisnika");
  validateRole(body?.role);
};

exports.validateDeleteUser = ({ params, body }) => {
  validateObjectId(params.id, "ID korisnika");
  validateRequiredString(body?.username, "Korisničko ime");
};
