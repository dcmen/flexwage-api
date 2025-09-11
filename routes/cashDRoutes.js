var express = require('express');
var router = express.Router();
var passport = require('passport');
require('../config/passport')(passport);

var userController = require("../controllers/userController");
var bookController = require("../controllers/bookController");
var systemController = require("../controllers/systemController");
var companyController = require("../controllers/companyController");
var payPeriodController = require("../controllers/payPeriodController");
var staffController = require("../controllers/staffsController");
var deductionController = require("../controllers/deductionController");
var timesheetController = require("../controllers/timesheetController");
var deputyTimesheetRequestController = require("../controllers/deputyTimesheetRequestController");
var deputyTimesheetWithdrawRequestController = require("../controllers/deputyTimesheetWithdrawRequestController");
var xeroTimesheetController = require("../controllers/xeroTimesheetController");
var astuteTimesheetController = require("../controllers/astuteTimesheetController");
var keyPayTimesheetController = require("../controllers/keyPayTimesheetController");
var reckonTimesheetController = require("../controllers/reckonTimesheetController");
var markWorkingDayController = require("../controllers/workingDayMarkController");
var deductionFileController = require("../controllers/deductionFileController");
var originationPayPeriodController = require("../controllers/originationPayPeriodController");
var commonController = require("../controllers/commonController");
var bankInforController = require("../controllers/bankInforController");
var logsController = require("../controllers/logsController");
const hr3PayrollController = require("../controllers/hr3PayrollController");

router.post('/syncTimesheetAndHistory', systemController.saveSystem, companyController.saveCompany, payPeriodController.savePayPeriod, deductionController.saveDeductions, staffController.saveStaffsInfor)
router.get('/getDashboardData', userController.checkAuthorization, payPeriodController.getDashboardData)
router.get('/getCashdWallet', userController.checkAuthorization, payPeriodController.getCashdWallet)
router.get('/getDeductionsNotSync', deductionController.getDeductionsNotSync)
router.post('/updateDeductionsFromLocal', deductionController.updateDeductionsFromLocal)
router.post('/createDeduction', userController.checkAuthorization, deductionController.createDeduction)
router.get('/getDeductions', userController.checkAuthorization, deductionController.getDeductions)
router.post('/createNewTimesheet', userController.checkAuthorization, timesheetController.createNewTimesheet)
router.post('/deleteTimesheet', userController.checkAuthorization, timesheetController.deleteTimesheet)
router.get('/getTimesheets', userController.checkAuthorization, timesheetController.getTimesheets)

//Get deduction, create aba file... on webadmin
router.get('/getAllDeductions', userController.checkAuthorization, deductionController.getAllDeductions)//, userController.checkAuthorization
router.get('/getDocumentsFromDeduction', userController.checkAuthorization, deductionController.getDocumentsFromDeduction)
router.post('/createABAForDeduction', deductionController.createABAForDeduction);//, userController.checkAuthorization

//For Deputy sestem
router.post('/saveDeputyTimesheetRequest', userController.checkAuthorization, deputyTimesheetRequestController.saveDeputyTimesheetRequest)
router.get('/getDeputyTimesheetRequest', userController.checkAuthorization, deputyTimesheetRequestController.getDeputyTimesheetRequest)
router.post('/approvedTimesheetRequest', userController.checkAuthorization, deputyTimesheetRequestController.approvedTimesheetRequest)
router.post('/rejectTimesheetRequest', userController.checkAuthorization, deputyTimesheetRequestController.rejectTimesheetRequest)
//Deputy New
router.get('/deputy/syncDataOfDeputyService', deputyTimesheetRequestController.syncDataOfDeputyService)
router.get('/deputy/getDeputyTimesheets', userController.checkAuthorization, deputyTimesheetRequestController.getDeputyTimesheets)
router.post('/deputy/sendDeputyMultipleTimesheetRequest', userController.checkAuthorization, deputyTimesheetRequestController.sendDeputyMultipleTimesheetRequest)
router.post('/deputy/acceptDeputyMultipleTimesheetRequest', userController.checkAuthorization, deputyTimesheetRequestController.acceptDeputyMultipleTimesheetRequest)
router.post('/deputy/approveDeputyMultipleTimesheets', userController.checkAuthorization, deputyTimesheetRequestController.approveDeputyMultipleTimesheets)
router.post('/deputy/rejectDeputyTimesheetRequest', userController.checkAuthorization, deputyTimesheetRequestController.rejectDeputyTimesheetRequest)
router.get('/deputy/getDeputyWalletOfEmployees', userController.checkAuthorization, deputyTimesheetRequestController.getDeputyWalletOfEmployees)

//Deputy to withdraw
router.post('/saveDeputyTimesheetWithdrawRequest', userController.checkAuthorization, deputyTimesheetWithdrawRequestController.saveDeputyTimesheetWithdrawRequest)
router.get('/getDeputyTimesheetWithdrawRequest', userController.checkAuthorization, deputyTimesheetWithdrawRequestController.getDeputyTimesheetWithdrawRequest)
router.post('/approvedTimesheetWithdrawRequest', userController.checkAuthorization, deputyTimesheetWithdrawRequestController.approvedTimesheetWithdrawRequest)
router.post('/rejectTimesheetWithdrawRequest', userController.checkAuthorization, deputyTimesheetWithdrawRequestController.rejectTimesheetWithdrawRequest)

router.post('/sendReceiptMail', deductionController.sendReceiptMail)
router.post('/updateTotalDeduction', deductionController.updateTotalDeduction)
router.post('/deputy/addDeductionsDeputyBackToHR3', userController.checkAuthorization, deputyTimesheetRequestController.addDeductionsDeputyBackToHR3)
router.post('/deputy/addDeductionsDeputyBackToHR3OnePayPeriod', userController.checkAuthorization, deputyTimesheetRequestController.addDeductionsDeputyBackToHR3OnePayPeriod)

//Xero 
router.get('/syncDataOfAllSystemsService', xeroTimesheetController.syncDataOfAllSystemsService)
router.get('/syncDataOfSystemsServiceAstuteOrOthers', xeroTimesheetController.syncDataOfSystemsServiceAstuteOrOthers)
router.post('/syncXeroTimesheets', userController.checkAuthorization, xeroTimesheetController.syncXeroTimesheets)
router.post('/sendXeroTimesheetRequest', userController.checkAuthorization, xeroTimesheetController.sendXeroTimesheetRequest)
router.post('/sendXeroMultipleTimesheetRequest', userController.checkAuthorization, xeroTimesheetController.sendXeroMultipleTimesheetRequest)
router.post('/acceptXeroTimesheetRequest', userController.checkAuthorization, xeroTimesheetController.acceptXeroTimesheetRequest)
router.post('/acceptXeroMultipleTimesheetRequest', userController.checkAuthorization, xeroTimesheetController.acceptXeroMultipleTimesheetRequest)
router.post('/rejectXeroTimesheetRequest', userController.checkAuthorization, xeroTimesheetController.rejectXeroTimesheetRequest)
router.post('/approveXeroTimesheet', userController.checkAuthorization, xeroTimesheetController.approveXeroTimesheet)
router.post('/approveXeroMultipleTimesheets', userController.checkAuthorization, xeroTimesheetController.approveXeroMultipleTimesheets)
router.get('/getXeroTimesheets', userController.checkAuthorization, xeroTimesheetController.getXeroTimesheets)
router.post('/syncXeroSalaryPayRunPayslipHistory', userController.checkAuthorization, xeroTimesheetController.syncXeroSalaryPayRunPayslipHistory)
router.post('/addDeductionsBackToXero', userController.checkAuthorization, xeroTimesheetController.addDeductionsBackToXero)
router.post('/addDeductionsBackToXeroOnePayPeriod', userController.checkAuthorization, xeroTimesheetController.addDeductionsBackToXeroOnePayPeriod)
router.get('/getXeroDeductionTypes', userController.checkAuthorization, xeroTimesheetController.getXeroDeductionTypes)
router.post('/changeXeroDeductionType', userController.checkAuthorization, xeroTimesheetController.changeXeroDeductionType)
router.post('/changeXeroRefreshToken', xeroTimesheetController.changeXeroRefreshToken)//, userController.checkAuthorization
router.get('/getXeroWalletOfEmployees', userController.checkAuthorization, xeroTimesheetController.getXeroWalletOfEmployees)//, userController.checkAuthorization
router.get('/addAccountTypeAndTaxOfXero', commonController.addAccountTypeAndTaxOfXero)

//Astute
router.get('/syncDataOfAstuteService', astuteTimesheetController.syncDataOfAstuteService)
router.get('/astute/getAstuteTimesheets', userController.checkAuthorization, astuteTimesheetController.getAstuteTimesheets)
router.post('/astute/sendAstuteMultipleTimesheetRequest', userController.checkAuthorization, astuteTimesheetController.sendAstuteMultipleTimesheetRequest)
router.post('/astute/acceptAstuteMultipleTimesheetRequest', userController.checkAuthorization, astuteTimesheetController.acceptAstuteMultipleTimesheetRequest)
router.post('/astute/approveAstuteMultipleTimesheets', userController.checkAuthorization, astuteTimesheetController.approveAstuteMultipleTimesheets)
router.post('/astute/rejectAstuteTimesheetRequest', userController.checkAuthorization, astuteTimesheetController.rejectAstuteTimesheetRequest)
router.post('/astute/addDeductionsBackToAstute', userController.checkAuthorization, astuteTimesheetController.addDeductionsBackToAstute)
router.get('/astute/getAstuteWalletOfEmployees', userController.checkAuthorization, astuteTimesheetController.getAstuteWalletOfEmployees)
router.post('/astute/getDeductionReport', astuteTimesheetController.getDeductionReport)
router.post('/astute/getWithdrawals', astuteTimesheetController.getWithdrawals)

//KeyPay
router.get('/syncDataOfKeyPayService', keyPayTimesheetController.syncDataOfKeyPayService)
router.get('/keypay/getKeyPayTimesheets', userController.checkAuthorization, keyPayTimesheetController.getKeyPayTimesheets)
router.post('/keypay/sendKeyPayMultipleTimesheetRequest', userController.checkAuthorization, keyPayTimesheetController.sendKeyPayMultipleTimesheetRequest)
router.post('/keypay/acceptKeyPayMultipleTimesheetRequest', userController.checkAuthorization, keyPayTimesheetController.acceptKeyPayMultipleTimesheetRequest)
router.post('/keypay/approveKeyPayMultipleTimesheets', userController.checkAuthorization, keyPayTimesheetController.approveKeyPayMultipleTimesheets)
router.post('/keypay/rejectKeyPayTimesheetRequest', userController.checkAuthorization, keyPayTimesheetController.rejectKeyPayTimesheetRequest)
router.get('/keypay/getKeyPayWalletOfEmployees', userController.checkAuthorization, keyPayTimesheetController.getKeyPayWalletOfEmployees)
router.post('/keypay/addDeductionsBackToKeyPay', userController.checkAuthorization, keyPayTimesheetController.addDeductionsBackToKeyPay)
router.post('/keypay/addDeductionsBackToKeyPayOnePayPeriod', userController.checkAuthorization, keyPayTimesheetController.addDeductionsBackToKeyPayOnePayPeriod)
router.post('/keypay/addDeductionsBackToKeyPayOnePayPeriodByEmployee', userController.checkAuthorization, keyPayTimesheetController.addDeductionsBackToKeyPayOnePayPeriodByEmployee)
router.get('/getKeyPayDeductionCategory', userController.checkAuthorization, keyPayTimesheetController.getKeyPayDeductionCategory)
router.post('/changeKeyPayDeductionCategory', userController.checkAuthorization, keyPayTimesheetController.changeKeyPayDeductionCategory)
router.post('/keypay/addCashdBankAccountToKeyPay', userController.checkAuthorization, keyPayTimesheetController.addCashdBankAccountToKeyPay)
router.post('/keypay/deleteKeyPayBankAccounts', keyPayTimesheetController.deleteKeyPayBankAccounts)

//Reckon
router.get('/syncDataOfReckonService', reckonTimesheetController.syncDataOfReckonService)
router.get('/reckon/getReckonTimesheets', userController.checkAuthorization, reckonTimesheetController.getReckonTimesheets)
router.post('/reckon/sendReckonMultipleTimesheetRequest', userController.checkAuthorization, reckonTimesheetController.sendReckonMultipleTimesheetRequest)
router.post('/reckon/acceptReckonMultipleTimesheetRequest', userController.checkAuthorization, reckonTimesheetController.acceptReckonMultipleTimesheetRequest)
router.post('/reckon/approveReckonMultipleTimesheets', userController.checkAuthorization, reckonTimesheetController.approveReckonMultipleTimesheets)
router.post('/reckon/rejectReckonTimesheetRequest', userController.checkAuthorization, reckonTimesheetController.rejectReckonTimesheetRequest)
router.get('/reckon/getReckonWalletOfEmployees', userController.checkAuthorization, reckonTimesheetController.getReckonWalletOfEmployees)
router.post('/reckon/addDeductionsBackToReckonOnePayPeriod', userController.checkAuthorization, reckonTimesheetController.addDeductionsBackToReckonOnePayPeriod)

//HR3
router.get('/syncDataOfHr3Service', hr3PayrollController.syncDataOfHr3Service)


//Whole systems
router.post('/markWorkingDay', userController.checkAuthorization, markWorkingDayController.markWorkingDay)
router.get('/getMarkedWorkingDays', userController.checkAuthorization, markWorkingDayController.getMarkedWorkingDays)
router.get('/getDeductionFilesAndDetails', userController.checkAuthorization, deductionFileController.getDeductionFilesAndDetails)
router.get('/getDeductionFiles', userController.checkAuthorization, deductionFileController.getDeductionFiles)
router.get('/getDeductionFileDetail', userController.checkAuthorization, deductionFileController.getDeductionFileDetail)
router.get('/getDeductionFilesOfEmployee', userController.checkAuthorization, deductionFileController.getDeductionFilesOfEmployee)
router.get('/getDeductionFileDetailOfEmployee', userController.checkAuthorization, deductionFileController.getDeductionFileDetailOfEmployee)
router.post('/validateBankAccount', userController.checkAuthorization, deductionController.validateBankAccount)
router.post('/submitValidateBankAccount', userController.checkAuthorization, deductionController.submitValidateBankAccount)

//New
router.get('/getPeriodDeductionFiles', userController.checkAuthorization, deductionFileController.getPeriodDeductionFiles)
router.get('/getPeriodDeductionFileById', userController.checkAuthorization, deductionFileController.getPeriodDeductionFileById)
router.get('/getPeriodDeductionFileDetail', userController.checkAuthorization, deductionFileController.getPeriodDeductionFileDetail)
router.get('/getPeriodDeductionFilesOfEmployee', userController.checkAuthorization, deductionFileController.getPeriodDeductionFilesOfEmployee)

router.post('/updateCompanyRefreshToken', userController.checkAuthorization, companyController.updateCompanyRefreshToken)
router.post('/syncPayrollDataByCompanyId', userController.checkAuthorization, companyController.syncPayrollDataByCompanyId)

// Payroll
router.post('/addCycles', userController.checkAuthorization, originationPayPeriodController.addCycles);
router.get('/getCycles', userController.checkAuthorization, originationPayPeriodController.getCycles);
router.post('/addOriginationPayPeriod', userController.checkAuthorization, originationPayPeriodController.addOriginationPayPeriod);
router.get('/getOriginationPayPeriods', userController.checkAuthorization  , originationPayPeriodController.getOriginationPayPeriods);
router.post('/editOriginationPayPeriod', originationPayPeriodController.editOriginationPayPeriod);
router.post('/deleteOriginationPayPeriod', originationPayPeriodController.deleteOriginationPayPeriod);

//Monoova
router.post('/syncMonoovaTransactions', bankInforController.syncMonoovaTransactions);//, userController.checkAuthorization
router.post('/syncMonoovaTransactionsByCompanyId', userController.checkAuthorization, bankInforController.syncMonoovaTransactionsByCompanyId);
router.post('/updateCompanyIdOfPayDeduction', deductionController.updateCompanyIdOfPayDeduction);

//Biller
router.post('/validateBillerCode', userController.checkAuthorization, deductionController.validateBillerCode);
router.get('/getBillers', userController.checkAuthorization, deductionController.getBillers);
router.post('/createBillerDeduction', userController.checkAuthorization, deductionController.createBillerDeduction);

//Logs
router.get('/logs/registration/:page/:pageSize', userController.checkAuthorization, logsController.getLogsRegistration);
router.get('/logs/rates/:page/:pageSize', userController.checkAuthorization, logsController.getLogsRate);
router.post('/logs/rates', userController.checkAuthorization, logsController.addLogsRate);
router.get('/logs/rates/:id', userController.checkAuthorization, logsController.getLogsRateByStaffId);

//Repayment
router.post('/makeDirectDebitRepayment', userController.checkAuthorization, deductionController.makeDirectDebitRepayment);
router.post('/dishonoursDirectDebitCallback', deductionController.dishonoursDirectDebitCallback)
router.post('/requestDDRepaymentByApprove', userController.checkAuthorization, deductionController.requestDDRepaymentByApprove);
router.post('/sendMailRepayment', userController.checkAuthorization, deductionController.sendMailRepayment);

//Cronjob on aws
router.get('/runDeductionFileByScheduler', deductionFileController.runDeductionFileByScheduler);
router.get('/syncAutoMonoovaTransactions', bankInforController.syncAutoMonoovaTransactions);
router.get('/scheduleWriteDeductionReminderEmail', deductionFileController.scheduleWriteDeductionReminderEmail);
router.get('/scheduleDDAutoRepayment', deductionFileController.scheduleDDAutoRepayment);

router.get('/getUnpaidWithdrawals', userController.checkAuthorization, deductionController.getUnpaidWithdrawals);
router.post('/uploadPaidWithdrawals', userController.checkAuthorization, deductionController.uploadPaidWithdrawals);
module.exports = router;
