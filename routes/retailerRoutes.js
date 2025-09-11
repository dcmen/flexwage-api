var express = require('express');
var router = express.Router();
var passport = require('passport');
require('../config/passport')(passport);
var oauthController = require("../controllers/oauthController");
var userController = require("../controllers/userController");

// oauth client
router.post('/login', oauthController.login);
router.post('/code', oauthController.getCode);
router.post('/add/client', userController.checkAuthorization, oauthController.addClient);
router.post('/edit/client', userController.checkAuthorization,  oauthController.editClient);
router.get('/clients',  userController.checkAuthorization, oauthController.getClients);
router.get('/client',  userController.checkAuthorization, oauthController.getClient);
router.post('/delete/client', userController.checkAuthorization, oauthController.deleteClient);
router.post('/oauth/token', oauthController.getAccessoken);
router.post('/oauth/refresh-token', oauthController.refreshToken);
router.get('/resource/company', userController.checkAuthorization, oauthController.getCompanyInfor);
router.get('/resource/staff', userController.checkAuthorization, oauthController.getStaffInfor);
router.get('/me', userController.checkAuthorization, oauthController.getUserInfor);
router.post('/register', oauthController.registerOauth);
router.post('/get-secret', userController.checkAuthorization, oauthController.getSecret);

// // 
// router.get('/test-mail', async (req, res) => {
//   var userController = require("../controllers/userController");
//   let body = "";
//   let a = await userController.sendSmtpEmail('thuanduy73h1@gmail.com', "Test HTML Mail", body);
//   return res.send(a);
// });
module.exports = router;
