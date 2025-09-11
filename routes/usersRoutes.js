var express = require('express');
var router = express.Router();
var passport = require('passport');
require('../config/passport')(passport);
const path = require('path');
const { PRIVATE_SHARED_FILES_URL } = require('../config/config')

var multer = require('multer');
var storage = multer.diskStorage({
    destination: `${path.resolve("./", PRIVATE_SHARED_FILES_URL)}/images/uploads`,
    filename: (req, file, cb) => {
      let extArray = file.mimetype.split("/");
      let extension = extArray[extArray.length - 1];
      cb(null, file.fieldname + '-' + Date.now() + "." + extension)
    },
    fileFilter: (req, file, callback) => {
      let ext = path.extname(file.originalname)
      if (ext !== '.png' && ext !== '.jpg' && ext !== '.jpeg') {
        return callback(null, false)
      }
      callback(null, true)
    }
});
var upload = multer({storage: storage, limits: { fileSize: '4MB' }});

var storageCSV = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, `${path.resolve("./", PRIVATE_SHARED_FILES_URL)}/files/csv`)
  },
  filename: (req, file, cb) => {
    let extArray = file.mimetype.split("/");
    let extension = extArray[extArray.length - 1];
    cb(null, file.fieldname + '-' + Date.now() + "." + extension)
    // req.csv_path = file.path;
    // next();
  }
});
var uploadCSV = multer({storage: storageCSV});

var userController = require("../controllers/userController");
var staffController = require("../controllers/staffsController");
var activationCodeController = require("../controllers/activationCodeController");
var notificationCompanySettingController = require("../controllers/notificationCompanySettingController");
var bankInforController = require("../controllers/bankInforController");
var deviceController = require("../controllers/deviceController");
var feedbackController = require("../controllers/feedbackController");
var companyController = require("../controllers/companyController");
var mumbaController = require("../controllers/mumba/mumbaController");
const validate = require('../middlewares/validate');
const userMumbaValidation = require('../validations/user.mumba.validation');
const astuteTimesheetController = require("../controllers/astuteTimesheetController");

var utils = require('../utils');

router.get('/generateCodeForCompany', userController.generateCodeForCompany)
router.get('/generateCodeForStaff', userController.generateCodeForStaff)
router.post('/checkUserByPhoneOrEmail', userController.checkUserByPhoneOrEmail)
router.get('/searchCompanyFromAbnName', userController.searchCompanyFromAbnName)
router.get('/searchEmployeesFromCompany', userController.searchEmployeesFromCompany)
router.get('/getSystemsList', userController.getSystems)
router.get('/getCodeForgotPassword', userController.getCodeForgotPassword)
router.post('/enterCodeForgotPassword', userController.enterCodeForgotPassword)
router.post('/createNewPassword', userController.createNewPassword)
router.post('/addSystemForCompany', userController.addSystemForCompany)

router.post('/token', userController.checkLoginAuthorization, userController.getAccessoken);
router.post('/refreshToken', userController.refreshToken);
router.post('/signup', userController.signup);//upload.array('images', 10)//upload.single('image'), 
router.post('/signin', userController.signin);
router.get('/', userController.checkAuthorization, userController.getProfile);
router.post('/', userController.checkAuthorization, upload.single('avatar'), userController.updateProfile);
router.post('/create', userController.checkAuthorization, upload.single('avatar'), userController.postCreateUser);
router.post('/updateManager', userController.checkAuthorization, upload.single('avatar'), userController.updateProfileManager);
router.post('/changePassword', userController.checkAuthorization, userController.changePassword);
router.post('/checkRegistrationAdmin', userController.checkRegistrationAdmin);
router.post('/registrationAdmin', userController.registrationAdmin);
router.post('/createAdminPassword', userController.createAdminPassword);

router.get('/check2fa', userController.check2fa);
router.post('/getOTPLogin',  userController.getOTPLogin);
router.post('/postOTPLogin',userController.postOTPLogin);

router.post('/getOTPCodeToRegister', userController.getOTPCodeToRegister);
router.post('/enterOTPCodeToRegister', userController.enterOTPCodeToRegister);
router.post('/checkOTPCodeToRegister', userController.checkOTPCodeToRegister);
router.get('/activeOTPCode', userController.activeOTPCodeToRegister);
router.get('/encryptPassword', userController.encryptPassword);
router.post('/saveEmployeeActiveStatus', userController.checkAuthorization, staffController.saveEmployeeActiveStatus);
router.post('/changeSalaryWageType', userController.checkAuthorization, staffController.changeSalaryWageType);
router.post('/changeSettingForEmployee', userController.checkAuthorization, staffController.changeSettingForEmployee);
router.post('/updateDeviceToken', userController.checkAuthorization, deviceController.updateDeviceToken);
router.post('/removeDeviceToken', userController.checkAuthorization, deviceController.removeDeviceToken);
router.post('/logout', userController.checkAuthorization, userController.logout);

//register employee automatically
router.post('/checkRegistrationAutoEmployee', userController.checkRegistrationAutoEmployee);
router.post('/registerAutoEmployee', userController.registerAutoEmployee);

// router.post('/syncDeputyUserInfor', userController.checkAuthorization, staffController.syncDeputyUserInfor)
router.post('/checkCashDLinkedSystem', userController.checkAuthorization, staffController.checkCashDLinkedSystem)
router.post('/saveBankDetailsToStaff', userController.checkAuthorization, staffController.saveBankDetailsToStaff)
router.get('/getStaffsOfCompany', userController.checkAuthorization, userController.getStaffsOfCompany)
router.get('/getAllStaffsOfCompany', userController.checkAuthorization, userController.getAllStaffsOfCompany)
router.get('/getAllEmployersOfUser', userController.checkAuthorization, userController.getAllEmployersOfUser)
router.post('/keypay/searchStaffsOfCompanyKeyPay', userController.checkAuthorization, userController.searchStaffsOfCompanyKeyPay)

// router.post('/addMoreEmployeesFromDeputy', userController.checkAuthorization, userController.addMoreEmployeesFromDeputy)
router.post('/addMoreEmployeesFromDeputyV2', userController.checkAuthorization, activationCodeController.addMoreEmployeesFromDeputyV2)
router.post('/sendInvitationsToEmployee', userController.checkAuthorization, activationCodeController.sendInvitationsToEmployee)
router.post('/enterActivationCode', userController.enterActivationCode)
router.post('/resendActivationCode', activationCodeController.resendActivationCode)
router.post('/xeroEmployerLinkStaff', userController.checkAuthorization, userController.xeroEmployerLinkStaff)
router.get('/getPaymentVerficationCode', userController.checkAuthorization, userController.getPaymentVerficationCode)
router.post('/verifyPaymentCode', userController.checkAuthorization, userController.verifyPaymentCode)
//Setting
router.get('/getMasterData', userController.checkAuthorization, userController.getMasterData)

//Notificaitons setting
router.get('/getNotificationCompanySettings', userController.checkAuthorization, notificationCompanySettingController.getNotificationCompanySettings)
router.post('/setNotificationCompanySettings', userController.checkAuthorization, notificationCompanySettingController.setNotificationCompanySettings)

router.post('/generateABAFromCSV', uploadCSV.single('csv'), userController.generateABAFromCSV);
router.post('/generateABA', userController.generateABA);

//Save bank info
router.get('/getBankInforCashDAdmin', bankInforController.getBankInforCashDAdmin);
router.post('/saveBankInforCashDAdmin', bankInforController.saveBankInforCashDAdmin);
router.get('/getBankAccounts', userController.checkAuthorization, bankInforController.getBankAccounts)
router.post('/changeBankAccount', userController.checkAuthorization, bankInforController.changeBankAccount)

//Whole app
router.get('/getFeedbacks', userController.checkAuthorization, feedbackController.getFeedbacks)
router.post('/addFeedback', userController.checkAuthorization, feedbackController.addFeedback)
router.get('/generateEncryptKeyAllStaffs', staffController.generateEncryptKeyAllStaffs)
router.get('/getPayrollAccessToken', userController.checkAuthorization, userController.getPayrollAccessToken)
router.get('/getWithdrawalConditions', userController.checkAuthorization, userController.getWithdrawalConditions)
router.post('/deleteCompanies', userController.deleteCompanies)

//Manager new group
router.get('/getGroups', userController.checkAuthorization, userController.getGroups)
router.get('/getGroupDetail', userController.checkAuthorization, userController.getGroupDetail)
router.post('/activeGroup', userController.checkAuthorization, userController.activeGroup)
router.post('/createOrUpdateGroup', userController.checkAuthorization, upload.single('logo'), userController.createOrUpdateGroup)
router.get('/getCompaniesToAddGroup', userController.checkAuthorization, userController.getCompaniesToAddGroup)
router.get('/getUsers', userController.checkAuthorization, userController.getUsers)
router.get('/getCompanies', userController.checkAuthorization, userController.getCompanies)

//Change Support
router.post('/changeInternalSupport', userController.checkAuthorization, userController.changeInternalSupport)
router.post('/changeGlobalSupportRole', userController.checkAuthorization, userController.changeGlobalSupportRole)

router.get('/sendPush', userController.sendPush);
router.get('/updateBankAccountForAllCompanies', userController.updateBankAccountForAllCompanies);

router.get('/signout', passport.authenticate('jwt', { session: false}), function(req, res) {
    req.logout();
    res.json({success: true, msg: 'Sign out successfully.'});
});

router.get('/', function(req, res, next) {
  res.send('respond with a resource');
});

router.post('/sendmail', userController.sendmail);

router.post('/user-log', userController.checkAuthorization, userController.saveLog);
router.get('/user-log', userController.checkAuthorization, userController.getLogs);

router.post('/getNotifications', userController.checkAuthorization, userController.getNotifications);
router.post('/notifications', userController.checkAuthorization, userController.sendNotificationToAllUsers);

router.get('/getNotificationList', userController.checkAuthorization, userController.getNotificationList);
router.post('/markNotifications', userController.checkAuthorization, userController.markNotification);
router.post('/deleteNotifications', userController.checkAuthorization, userController.deleteNotification);
router.get('/countNewNotifications', userController.checkAuthorization, userController.countNewNotification);

//Setting company
router.post('/changeDeductionRepaymentMethod', userController.checkAuthorization, companyController.changeDeductionRepaymentMethod);
router.post('/deductionRepaymentTypeSystemXeroAndKeypay', userController.checkAuthorization, companyController.deductionRepaymentTypeSystemXeroAndKeypay);
router.get('/getFormDirectDebit/:company_id', userController.checkAuthorization, companyController.getFormDirectDebit);
router.get('/getFormDirectDebitHistories/:company_id', userController.checkAuthorization, companyController.getFormDirectDebitHistory);
router.post('/addFormDirectDebit', userController.checkAuthorization, companyController.addFormDirectDebit);
router.post('/formDirectDebitAction', userController.checkAuthorization, companyController.formDirectDebitAction);

router.post('/getEmployerSupervisors', userController.checkAuthorization, staffController.getEmployerSupervisors);
router.post('/sendDirectDebitFormInvitation', userController.checkAuthorization, companyController.sendDirectDebitFormInvitation);
router.post('/addFormDirectDebitFromInvitation', companyController.addFormDirectDebitFromInvitation);

router.post('/reckon-cashd-trial', userController.postReckonTrial)
router.get('/reckon-cashd-trial/:id', userController.getReckonUserTrial);
router.post('/register-reckon-trial-company', userController.registerReckonTrialCompany)

//mumba
router.post('/loginOrRegisterMumbaEmployee', validate(userMumbaValidation.user), mumbaController.loginOrRegisterMumbaEmployee);
router.post('/createAndSendOTC', validate(userMumbaValidation.createAndSendOtc), userController.checkAuthorization, userController.createAndSendOTC);
router.post('/validateOTC', validate(userMumbaValidation.verifyOtc), userController.checkAuthorization, userController.validateOTC);

router.post('/consentTermConditions', astuteTimesheetController.consentTC)
router.post('/deleteEmployeeAccount', userController.checkAuthorization, userController.deleteEmployeeAccount)

router.get('/getCodeLogin', userController.getCodeLogin)
module.exports = router;
