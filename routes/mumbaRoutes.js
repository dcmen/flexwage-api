const express = require('express');
const router = express.Router();
const passport = require('passport');
require('../config/passport')(passport);
const userController = require("../controllers/userController");
const mumbaController = require("../controllers/mumba/mumbaController.js");
const validate = require('../middlewares/validate');
const userMumbaValidation = require('../validations/user.mumba.validation');

router.get('/getMumbaEmployeeFinancialInfo', validate(userMumbaValidation.balance), userController.checkAuthorization, mumbaController.getMumbaEmployeeFinancialInfo)
router.post('/createMumbaDeduction', validate(userMumbaValidation.withdrawal), userController.checkAuthorization, mumbaController.createMumbaDeduction)
router.get('/getMumbaDeductions', validate(userMumbaValidation.getDeduction), userController.checkAuthorization, mumbaController.getMumbaDeductions)

module.exports = router;
