const express = require("express");
const controller = require("../controllers/adminUserController");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const {
  validateListUsers,
  validateChangeRole,
  validateDeleteUser,
} = require("../validators/adminUserValidator");

const router = express.Router();

router.use(protect, restrictTo("admin"));
router.get("/", validate(validateListUsers), controller.listUsers);
router.patch("/:id/role", validate(validateChangeRole), controller.changeRole);
router.delete("/:id", validate(validateDeleteUser), controller.deleteUser);

module.exports = router;
