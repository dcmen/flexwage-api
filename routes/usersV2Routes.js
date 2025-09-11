var express = require('express');
var router = express.Router();
var passport = require('passport');
require('../config/passport')(passport);

var userController = require("../controllers/userV2Controller");

router.post('/signup', userController.signup);
router.post('/verifyOTP', userController.verifyOTPAuthentication);
router.post('/signin', userController.signin);
router.post('/resendOTP', userController.resendVerificationOTP);

// router.get('/check2fa', userController.check2fa);
// router.post('/getOTPLogin',  userController.getOTPLogin);
// router.post('/postOTPLogin',userController.postOTPLogin);

// router.post('/getOTPCodeToRegister', userController.getOTPCodeToRegister);
// router.post('/enterOTPCodeToRegister', userController.enterOTPCodeToRegister);
// router.post('/checkOTPCodeToRegister', userController.checkOTPCodeToRegister);
// router.post('/logout', userController.checkAuthorization, userController.logout);
module.exports = router;
