var express = require('express');
var router = express.Router();
var passport = require('passport');
require('../config/passport')(passport);
var userController = require("../controllers/userController");

router.post('/request', userController.request)
router.post('/requestRawForm', userController.requestRawForm)
router.post('/requestFormData', userController.requestFormData)

module.exports = router;
