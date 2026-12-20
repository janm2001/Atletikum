const asyncHandler = require("../middleware/asyncHandler");
const service = require("../services/adminUserService");

exports.listUsers = asyncHandler(async (req, res) => {
  const { search, role, page = "1" } = req.query;
  const data = await service.listUsers({ search, role, page: Number(page) });
  res.set("Cache-Control", "no-store").json({ status: "success", data });
});

exports.changeRole = asyncHandler(async (req, res) => {
  await service.changeRole(req.userId, req.params.id, req.body.role);
  res.status(204).end();
});

exports.deleteUser = asyncHandler(async (req, res) => {
  await service.deleteUser(req.userId, req.params.id, req.body.username);
  res.status(204).end();
});
