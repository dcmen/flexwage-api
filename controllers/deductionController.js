require('dotenv').config();
var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var Deduction = require("../models/deduction");
var PayDeduction = require("../models/pay_deduction");
var Staff = require("../models/staff");
var User = require("../models/user");
var PayPeriod = require("../models/pay_period");
var PayCalculates = require("../models/pay_calculate");
var StaffModel = require("../models/staff");
var CompanyModel = require("../models/company");
var configModel = require('../config/config');
var userController = require('./userController');
var PaymentVerificationCodeMode = require('../models/payment_verification_code')
var bankInforModel = require('../models/bank_infor');
var SystemModel = require('../models/system');
var SettingModel = require('../models/setting');
var LenderModel = require('../models/lender');
var LenderLinkCompanyModel = require('../models/lender_link_company');
var LenderFinancialModel = require('../models/lender_financial');
var SettingsModel = require('../models/setting');
var BillerModel = require('../models/biller');
var fs = require('fs');
var dateFormat = require('dateformat');
var abaConverter = require('../aba/abaConverter')
var AlertNotificationModel = require("../models/alert_notification");
const {sendMailchimpTransactionalEmail} = require("../service/mailChimpTransactionalEmailService");
const {MUMBA_EMAIL_SENDER, CASHD_ALERT_EMAIL_SENDER, MUMBA_EMAIL_FLOAT_THRESHOLD_SUBJECT, CASHD_EMAIL_FLOAT_THRESHOLD_SUBJECT, MUMBA_FLOAT_THRESHOLD_TEMPLATE_PATH, CASHD_FLOAT_THRESHOLD_TEMPLATE_PATH} = require("../email/parametersCompanyEmailTemplates/constants");
const { convertToTemplateFromFile } = require("../utilities/fileUtils.js");
const GroupModel = require("../models/group");
var ReckonTimesheetController = require("../controllers/reckonTimesheetController");
var XeroTimesheetController = require("../controllers/xeroTimesheetController");
var DeputyTimesheetController = require("../controllers/deputyTimesheetRequestController");
var KeyPayTimesheetController = require("../controllers/keyPayTimesheetController");
var AstuteTimesheetController = require("../controllers/astuteTimesheetController");
var DeductionFileController = require("../controllers/deductionFileController")
var MonoovaTransactionModel = require('../models/monoova_transaction');
const DirectDebitModel = require('../models/direct_debit_form')
const path = require('path');
const MonoovaService = require("../service/monoovaService.js")
const {toFixedNoRounding} = require('../utilities/utils.js')
const astuteService = require('../service/astuteService')
const { delay } = require('../utilities/utils');
const { WithdrawalStatus } = require('../utilities/constants')
const PaymentSystemModel = require("../models/payment_system");

const moment = require('moment')
const {
  promisify
} = require("util");
var CommonController = require('./commonController');
const lender = require('../models/lender');

const port = configModel.PORT
let portWeb = 3001;
let host = "https://web.cashd.com.au";
if (process.env.TYPE.toLowerCase() == "dev") {
  host = "https://dev.web.cashd.com.au";
  portWeb = 4001;
} else if (process.env.TYPE.toLowerCase() == "test") {
  host = "https://test.web.cashd.com.au";
  portWeb = 5001;
} else if (process.env.TYPE.toLowerCase() == "prod") {
  host = "https://web.cashd.com.au";
  portWeb = 3001;
}

var socket = require("socket.io-client")(`http://localhost:${portWeb}`, {
  transports: ["websocket", "polling", "flashsocket"]
});
socket.on("connect", function () {
  console.log("Socket connected " +portWeb);
});

var socketHttps = require("socket.io-client")(`https://localhost:${portWeb + 2}`, {
  transports: ["websocket", "polling", "flashsocket"],
  secure: true,
  reconnect: true,
  rejectUnauthorized: false,
});
socketHttps.on("connect", function () {
  console.log("Socket connected " +portWeb + 2);
});

socketHttps.emit('repayment', "DCMM");

exports.updateTotalDeduction = async function (req, res, next) {
  var queryDeductions = Deduction.find({percent_fee: {$ne: null}});
  var queryCompanies = CompanyModel.find({transaction_fee: {$ne: null}});
  var querySettings = SettingModel.find({transaction_fee: {$ne: null}});

  const [deductions, companies, settings] = await Promise.all([queryDeductions, queryCompanies, querySettings]);

  for (i = 0; i < deductions.length; i++) {
    var percent = 1.5;
    if (deductions[i].percent_fee != null) {
      percent = deductions[i].percent_fee;
    }
    var feeAmount = parseFloat(deductions[i].amount) * parseFloat(percent) / 100
    var total = parseFloat(deductions[i].amount) + feeAmount;
    await Deduction.findOneAndUpdate({
      "_id": deductions[i]._id
    }, {
      $set: {
        transaction_fee_type: 'PERCENT',
        transaction_fee_value: percent,
        total_deduction: total, 
        fee_amount: feeAmount
      }
    })
  }

  //Update company
  for (i = 0; i < companies.length; i++) {
    console.log("A: " + companies[i].transaction_fee)
    await CompanyModel.findOneAndUpdate({
      "_id": companies[i]._id
    }, {
      $set: {
        transaction_fee_type: 'PERCENT',
        transaction_fee_value: companies[i].transaction_fee,
        min_withdrawal: 50
      }
    })
  }
  //Update setting
  for (i = 0; i < settings.length; i++) {
    await SettingModel.findOneAndUpdate({
      "_id": settings[i]._id
    }, { 
      $set: {
        transaction_fee_type: 'PERCENT',
        transaction_fee_value: settings[i].transaction_fee
      }
    })
  }

  return res.json({
    success: true,
    result: null,
    message: 'Update successfully.',
    code: 200
  })
}

exports.saveDeductions = async function (req, res, next) {
  var deductions = req.body.deductions;
  for (var key in deductions) {
    if (deductions.hasOwnProperty(key)) {
      var deduction = deductions[key];
      var conditionDeduction = {
        "company_id": req.local_company_id,
        "decode": deduction.decode,
        "code": deduction.code
      }
      let deductionDb = await Deduction.findOne(conditionDeduction);
      if (deductionDb === null) {
        var newDeduction = new Deduction({
          company_id: req.local_company_id,
          decode: deduction.decode,
          code: deduction.code,
          name: deduction.name.trim(),
          type: deduction.type,
          amount: deduction.amount,
          transaction_fee_type: "PERCENT",
          transaction_fee_value: 0,
          fee_amount: 0,
          total_deduction: deduction.amount,
          resource_from: deduction.resource_from
        });
        await newDeduction.save();
      } else {
        await Deduction.findOneAndUpdate({
          "_id": deductionDb._id
        }, {
          $set: {
            name: deduction.name,
            type: deduction.type,
            amount: deduction.amount,
            total_deduction: deduction.amount
          }
        })
      }
    }
  }

  next();
};

exports.getDeductionsNotSync = async function (req, res, next) {
  if (!req.query.abn) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "abn" is required.',
      code: 400,
      errorCode: "REQUIRE_COMPANY_ABN"
    });
  }

  var staffs = await Staff.aggregate([{
      $lookup: {
        from: "companies",
        localField: 'company_id',
        foreignField: '_id',
        as: 'companies'
      }
    },
    {
      $unwind: "$companies"
    },
    {
      $match: {
        "companies.abn": req.query.abn
      }
    },
    {
      $project: {
        companies: 0
      }
    }
  ]);

  var now = new Date();

  now.setHours(0);
  now.setMinutes(0);
  now.setSeconds(0);
  now.setMilliseconds(0);
  var today = new Date(now.getTime() - (now.getTimezoneOffset() * 60000));

  for (var i = 0; i < staffs.length; i++) {
    var currentPeriods = await PayPeriod.aggregate([{
        $match: {
          "start_date": {
            $lte: today
          },
          "end_date": {
            $gte: today
          }
        }
      },
      {
        $lookup: {
          from: "pay_calculates",
          localField: '_id',
          foreignField: 'pay_period_id',
          as: 'pay_calculates'
        }
      },
      {
        $unwind: "$pay_calculates"
      },
      {
        $match: {
          "pay_calculates.staff_id": staffs[i]._id
        }
      },
      {
        $project: {
          companies: 0
        }
      },
      {
        $sort: {
          type_period: 1
        }
      }
    ]);
    if (currentPeriods.length > 0) {
      var currentPeriod = currentPeriods[0];
      var deductions = await Deduction.aggregate([{
          $match: {
            "resource_from": 'SERVER',
            "code": 0
          }
        },
        {
          $lookup: {
            from: "pay_deductions",
            localField: '_id',
            foreignField: 'deduction_id',
            as: 'pay_deductions'
          }
        },
        {
          $unwind: "$pay_deductions"
        },
        {
          $match: {
            "pay_deductions.pay_period_id": currentPeriod._id,
            "pay_deductions.staff_id": staffs[i]._id
          }
        }
      ]);
      if (deductions.length > 0) {
        for (var k = 0; k < deductions.length; k++) {
          deductions[k].pay_deduction_id = deductions[k].pay_deductions._id;
          deductions[k].pay_period_ppaynum = currentPeriod.ppaynum;
          deductions[k].date = deductions[k].pay_deductions.date;
        }
        staffs[i].deductions = deductions;
      } else {
        staffs.splice(i, 1);
        i--;
      }
    } else {
      staffs.splice(i, 1);
      i--;
    }
  }
  // Intl.DateTimeFormat().resolvedOptions().timeZone
  // var date = DateTime.fromISO("2017-05-15T09:10:23", { zone: "Europe/Paris" });
  return res.json({
    success: true,
    result: staffs,
    message: 'Successfully.',
    code: 200,
    errorCode: "REQUEST_OK"
  });
}

exports.updateDeductionsFromLocal = async function (req, res, next) {
  var deductionsLocal = req.body;
  if (deductionsLocal.length > 0) {
    for (var i = 0; i < deductionsLocal.length; i++) {
      var item = deductionsLocal[i];
      if (item.code != 0) {
        const queryUpdateDeduction = Deduction.findOneAndUpdate({
          "_id": item._id
        }, {
          $set: {
            code: item.code,
            decode: item.decode
          }
        });
        const queryUpdatePayDeduction = PayDeduction.findOneAndUpdate({
          "_id": item.pay_deduction_id
        }, {
          $set: {
            pdid: item.pdid
          }
        });
        await Promise.all([queryUpdateDeduction, queryUpdatePayDeduction])
      }
    }
  }
  return res.json({
    success: true,
    result: deductionsLocal,
    message: 'Successfully.',
    code: 200,
    errorCode: "REQUEST_OK"
  });
}

exports.createDeduction = async function (req, res, next) {
  if (!req.body.pay_period_id) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "pay_period_id" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_PAY_PERIOD_ID"
    });
  }
  if (!req.body.staff_id) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "staff_id" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_STAFF_ID"
    });
  }
  if (!req.body.company_id) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "company_id" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_COMPANY_ID"
    });
  }
  if (!req.body.name) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "name" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_NAME"
    });
  }
  if (req.body.name.trim().length == 0) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "name" length > 0.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_LENGTH_NAME_INVALID"
    });
  }
  if (!req.body.amount) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "amount" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_AMOUNT"
    });
  }
  if (parseFloat(req.body.amount) <= 0) {
    return res.status(400).json({
      success: false,
      result: null,
      message: '"amount" must be greater than 0.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_AMOUNT_GREATER_0"
    });
  }
  if (!req.body.type) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "type" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_TYPE"
    });
  }
  if (!req.body.resource_from) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "resource_from" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_RESOURCE_FROM"
    });
  }
  if(!req.body.transaction_fee_type && !req.body.transaction_fee_value){
      //For Old version
      req.body.transaction_fee_type = "PERCENT"
      req.body.transaction_fee_value = req.body.percent_fee
  } else {
      if (!req.body.transaction_fee_type) {
        return res.status(400).json({
          success: false,
          result: null,
          message: 'The field "transaction_fee_type" is required.',
          code: 400,
          errorCode: "DEDUCTION_REQUIRE_TRANSACTION_FEE_TYPE"
        });
      }
      if(!(req.body.transaction_fee_type == "PERCENT" || req.body.transaction_fee_type == "DOLLAR")){
        return res.status(400).json({
          success: false,
          result: null,
          message: 'The field "transaction_fee_type" must be PERCENT/DOLLAR.',
          code: 400,
          errorCode: "DEDUCTION_REQUIRE_TRANSACTION_FEE_TYPE_INCORRECT"
        });
      }
      if (req.body.transaction_fee_value == null) {
        return res.status(400).json({
          success: false,
          result: null,
          message: 'The field "transaction_fee_value" is required.',
          code: 400,
          errorCode: "DEDUCTION_REQUIRE_TRANSACTION_FEE_VALUE"
        });
      }
  }

  var timeOffset = 36000000 //tineout of Sydney, Australia
  if (req.body.time_offset != null) {
    timeOffset = parseInt(req.body.time_offset)
  }
  
  var staffId = new mongoose.Types.ObjectId(req.body.staff_id)
  var staff = await StaffModel.findOne({_id: staffId});
  var user = await User.findOne({_id: mongoose.Types.ObjectId(req.user_id)})
  
  var company = await CompanyModel.findOne({_id: new mongoose.Types.ObjectId(req.body.company_id)});

  let paymentSystem = null; 
  if(company.payment_system_id != null){
      paymentSystem = await PaymentSystemModel.findOne({_id: company.payment_system_id})
  }

  var systemObj = await SystemModel.findOne({_id: company.system_id})

  //Check fee type and value
  if(astuteService.isHudsonCompany(company._id)){
      company.transaction_fee_value = await astuteService.getLatestWithdrawalFeeOfHudson(company, staff.business_unit_id)
  }
  if(req.body.transaction_fee_type != company.transaction_fee_type || req.body.transaction_fee_value != company.transaction_fee_value){
    return res.status(400).json({
      success: false,
      result: { new_transaction_fee_type: company.transaction_fee_type, new_transaction_fee_value: company.transaction_fee_value },
      message: 'The transaction fee has been updated. ',
      code: 400,
      errorCode: "DEDUCTION_TRANSACTION_FEE_IS_UPDATED"
    });
  }

  //Check the payment verification code
  if(company.is_verify_code_by_sms == null || (company.is_verify_code_by_sms != null && company.is_verify_code_by_sms)) {
        if(!req.body.payment_verification_code){
            return res.status(400).json({success: false, result: null, message: 'The field "payment_verification_code" is required.', code: 400, errorCode: "REQUIRE_PAYMENT_VERIFICATION_CODE"});
        }
        var verificationCode = await PaymentVerificationCodeMode.find({
          payment_verification_code: req.body.payment_verification_code,
          user_id: req.user_id,
          staff_id: staff._id
        }).sort({'created_date':-1}).limit(1)
        if(verificationCode.length > 0){
            var createdDate = new Date(verificationCode[0].created_date);
            var now = new Date();
            var diffTime = now.getTime() - createdDate.getTime();
            if(diffTime > 60 * 1000){
                return res.status(400).json({success: false, result: null, message: 'payment_verification_code is expired', code: 400, errorCode: "PAYMENT_VERIFICATION_CODE_EXPIRED"}); 
            } 
        } else {
            return res.status(400).json({success: false, result: null, message: 'The field "payment_verification_code" is invalid.', code: 400, errorCode: "PAYMENT_VERIFICATION_CODE_INVALID"});
        }  
  }  

  //Check min withdrawal
  if (req.body.amount < staff.min_withdrawal) {
      return res.status(400).json({
        success: false,
        result: { new_min_withdrawal: staff.min_withdrawal},
        message: 'Minimum $ withdrawal must be ' + staff.min_withdrawal + '$.',
        code: 400,
        errorCode: "MIN_WITHDRAWAL_WRONG"
      });
  }

  var bsbNumber = "";
  var accountNumber = "";
  var accountName = "";
  if (systemObj != null && (systemObj.code == "KEYPAY" || systemObj.code == "XERO" || systemObj.code == "RECKON" || systemObj.code == "ASTUTE")) {
    if (staff.bank_account_id != null) {
      var bankAccount = await bankInforModel.findOne({
        _id: staff.bank_account_id
      })
      if (bankAccount != null) {
        accountName = bankAccount.bank_account_name
        if (staff.is_bank_account_encrypted != null && staff.is_bank_account_encrypted) {
          bsbNumber = await CommonController.decryption(staff.encryption_key, bankAccount.bank_bsb_number_encryption)
          accountNumber = await CommonController.decryption(staff.encryption_key, bankAccount.bank_account_number_encryption)
        } else {
          bsbNumber = bankAccount.bank_bsb_number
          accountNumber = bankAccount.bank_account_number
        }
      }
    }
  } else {
    accountName = staff.bank_account_name
    if (staff.is_bank_account_encrypted != null && staff.is_bank_account_encrypted) {
      bsbNumber = await CommonController.decryption(staff.encryption_key, staff.bank_bsb_number_encryption)
      accountNumber = await CommonController.decryption(staff.encryption_key, staff.bank_account_number_encryption)
    } else {
      bsbNumber = staff.bank_bsb_number
      accountNumber = staff.bank_account_number
    }
  }

  var payPeriod = await PayPeriod.findOne({_id: new mongoose.Types.ObjectId(req.body.pay_period_id)});

  if (payPeriod != null && payPeriod.is_prevent_withdrawals) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'This pay cycle is now closed for further withdrawals. Please refer to our terms of use for more on this.',
      code: 400,
      errorCode: "DEDUCTION_PREVENT_WITHDRAWALS"
    });
  }

  var feeAmount = 0;
  var totalDeduction = 0;
  if(req.body.transaction_fee_type == "PERCENT"){
      feeAmount = parseFloat(req.body.amount) * req.body.transaction_fee_value/100
  } else if(req.body.transaction_fee_type == "DOLLAR"){
      feeAmount = req.body.transaction_fee_value
  }
  feeAmount = toFixedNoRounding(feeAmount, 2);
  let withdrawAmount = parseFloat(req.body.amount)
  totalDeduction = withdrawAmount + feeAmount

  //Check money need to withdraw
  var deductions = await Deduction.aggregate([{

    $lookup: {
        from: "pay_deductions",
        localField: '_id',
        foreignField: 'deduction_id',
        as: 'pay_deductions'
      }
    },
    {
      $unwind: "$pay_deductions"
    },
    {
      $match: {
        "pay_deductions.is_monoova_live_mode": company.is_monoova_live_mode,
        "pay_deductions.staff_id": staff._id,
        "pay_deductions.pay_period_id": new mongoose.Types.ObjectId(req.body.pay_period_id)
      }
    }
  ]);
  var totalDeductionsFromDb = 0
  for (var i = 0; i < deductions.length; i++) {
    totalDeductionsFromDb += deductions[i].total_deduction
  }
  var totalWithdrawInPayPeriod = totalDeductionsFromDb + parseFloat(totalDeduction)
  var wallet = null
  if(systemObj.code === "KEYPAY"){
    wallet = await KeyPayTimesheetController.getKeyPayWalletOfEmployee(staff.company_id, staff._id, timeOffset)
  } else if(systemObj.code === "DEPUTY"){
    wallet = await DeputyTimesheetController.getDeputyWalletOfEmployee(staff.company_id, staff._id, timeOffset)
  } else if(systemObj.code === "XERO"){
    wallet = await XeroTimesheetController.getXeroWalletOfEmployee(staff.company_id, staff._id, timeOffset)
  } else if(systemObj.code === "RECKON"){
    wallet = await ReckonTimesheetController.getReckonWalletOfEmployee(staff.company_id, staff._id, timeOffset)
  } else if(systemObj.code === "ASTUTE"){
    wallet = await AstuteTimesheetController.getAstuteWalletOfEmployeeByPeriodId(payPeriod._id, staff.company_id, staff._id, timeOffset)
  } 
  if(staff.is_limit_money_max_wallet != null && staff.is_limit_money_max_wallet){
      //Max limit = Wallet
      if (wallet == null || (wallet != null && withdrawAmount > wallet.pay_calculates.amount_available)) {
          return res.status(400).json({
            success: false,
            result: {
              limit_money: wallet != null ? wallet.pay_calculates.amount_available : 0,
              current_withdrawals: totalDeduction
            },
            message: 'Total withdrawals is larger than current limit.',
            code: 400,
            errorCode: "WITHDRAWS_LARGER_LIMIT"
          });
      }
  } else {
      //Max limit = Fixed amount
      if (totalWithdrawInPayPeriod > staff.limit_money || (wallet != null && withdrawAmount > wallet.pay_calculates.amount_available)) {
          return res.status(400).json({
            success: false,
            result: {
              limit_money: staff.limit_money,
              current_withdrawals: totalDeductionsFromDb
            },
            message: 'Total withdrawals is larger than current limit.',
            code: 400,
            errorCode: "WITHDRAWS_LARGER_LIMIT"
          });
      }
  }

  let lender = null;

  if(!(paymentSystem != null && paymentSystem.code == "MANUAL")){
      //Check Lender
      var lendeLinks = await LenderLinkCompanyModel.aggregate([
                        {
                            $match: {
                                "company_id": company._id,
                                "is_active": true
                            }
                        },
                        {
                            $lookup: {
                                from: "lenders",
                                localField: 'lender_id',
                                foreignField: '_id',
                                as: 'lender'
                            }
                        },
                        {
                            $unwind: "$lender"
                        }
                  ]);

      if(lendeLinks.length == 0){
          return res.status(400).json({success: false, result: null, message: 'Lender haven\'t added yet.', code: 112, errorCode: "DEDUCTION_REQUIRE_LENDER"});
      }
      lender = lendeLinks[0].lender
      let isThresholdAlert = false
      let balance = 0
      let isAllowedWithdrawal = false
      const monoovaService = new MonoovaService()
      if(lender.monoova_account_type == "SUPPER_LENDER"){
          if(lender.funding_type == "SELF_FINANCED" || lender.funding_type == "EXTERNAL_FINANCED"){
              let {amountLender, amountDeduction} = await getTotalAmountAndDeduction(false, company, lender)
              /** Check float amount for all systems*/
              balance = amountLender - amountDeduction
              isAllowedWithdrawal = balance >= totalDeduction      
          } else if(lender.funding_type == "CASHD_FINANCED" || lender.funding_type == "SELF_CASHD_FINANCED"){
              let parentLender = await LenderModel.findOne({_id: lender.parent_id})
              if(parentLender != null){
                  await monoovaService.initializeProperties(company.is_monoova_live_mode, parentLender.live_api_key, parentLender.test_api_key)
                  let companyLenderAmount = await getTotalAmountAndDeduction(false, company, lender)
                  let parentBalance = await monoovaService.getBalanceMAccount(company.is_monoova_live_mode ? parentLender.live_account_number : parentLender.test_account_number)
                  let companyBalance = companyLenderAmount.amountLender - companyLenderAmount.amountDeduction
                  isAllowedWithdrawal = companyBalance >= totalDeduction || parentBalance >= totalDeduction
              }  
          }
      } else if(lender.monoova_account_type == "NEW_ACCOUNT") {
          try {
                await monoovaService.initializeProperties(company.is_monoova_live_mode, lender.live_api_key, lender.test_api_key)
                balance = await monoovaService.getBalanceMAccount(company.is_monoova_live_mode ? lender.live_account_number : lender.test_account_number)
                isAllowedWithdrawal = balance >= totalDeduction
                if(isAllowedWithdrawal){
                    balance = balance - totalDeduction
                }
                isThresholdAlert = balance < company.threshold_amount
            } catch (error) {
                return res.status(400).json({success: false, result: null, message: error.message, code: error.code, errorCode: error.errorCode})
            }
      } else {
          return res.status(400).json({success: false, result: null, message: 'The field "lender.monoova_account_type" is required.', code: 112, errorCode: "DEDUCTION_REQUIRE_LENDER_ACCOUNT_TYPE"});
      }

      if(company.recipients_float_alert?.length > 0 && isThresholdAlert){
        await sendEmailFloatAmountAlert(company)
      }   
      if(!isAllowedWithdrawal){
          return res.status(400).json({success: false, result: null, message: 'Bank account does not have enough money to make payment.', code: 113, errorCode: "DEDUCTION_NOT_ENOUGH_MONEY"});
      }

      if(lender.status != 1){
          return res.status(400).json({success: false, result: null, message: 'The lender has been removed/deactivated', code: 112, errorCode: "DEDUCTION_REQUIRE_LENDER"});
      }
  }

  await delay(200 * Math.floor(Math.random() * 10))
  let staffObj = await StaffModel.findOne({_id: staff._id})
  if(staffObj && staffObj.last_withdrawal_time){
      if((new Date()).getTime() - (new Date(staffObj.last_withdrawal_time)).getTime() < 10*1000){
        return res.status(400).json({success: false, result: null, message: 'Timesheet unavailable due to a recent transaction, try again after a few seconds', code: 140, errorCode: "DEDUCTION_IN_PROGRESS"});
      }
  }
  await StaffModel.findOneAndUpdate({"_id": staff._id}, { $set: { last_withdrawal_time: new Date() } })

  //Create pay deduction without deduction_id
  var newPayDeduction = new PayDeduction({
      pay_period_id: new mongoose.Types.ObjectId(req.body.pay_period_id),
      staff_id: staff._id,
      company_id: company._id,
      pdid: 0,
      is_monoova_live_mode: company.is_monoova_live_mode,
      lender_id: lender?._id ?? null,
      date: new Date()
  });
  var payDeduction = await newPayDeduction.save();

  if(!(paymentSystem != null && paymentSystem.code == "MANUAL")){
      var monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_TEST
      var params = {}
      var lenderPay = lender
      if(lender.parent_id != null){
          lenderPay = await LenderModel.findOne({_id: lender.parent_id})
      }
      var setting = await SettingsModel.findOne({}) 
      let monoovaApiKey = null
      if (company.is_monoova_live_mode != null && company.is_monoova_live_mode) {
        if(lenderPay!= null && lenderPay.live_api_key != null){
            //Live mode with NPP
            monoovaApiKey =  await CommonController.decryption(setting.encryption_key, lenderPay.live_api_key)
            monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_LIVE

            params = {
              "totalAmount": req.body.amount,
              "uniqueReference": company.id + "@@@" + staff.id + "###" + payPeriod.id + "***" + payDeduction.id,
              "disbursements": [{
                  "disbursementMethod": "NppCreditBankAccount",
                  "description": "CashD - " + company.company_name.replace(/[^a-zA-Z0-9]/g, ' ') + " company, " + staff.fullname.replace(/[^a-zA-Z0-9]/g, ' ') + " withdrew $" + req.body.amount + " on " + dateFormat(new Date(), "mm-dd-yyyy"),
                  "toNppCreditBankAccountDetails": {
                      "bsbNumber": bsbNumber,
                      "accountNumber": accountNumber,
                      "accountName": accountName
                  },
                  "amount": req.body.amount
              }]
            }
        } else {
            await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
            await StaffModel.findOneAndUpdate({"_id": staff._id}, { $set: { last_withdrawal_time: null } });
            return res.status(400).json({success: false, result: null, message: 'Lender is missing API key.', code: 114, errorCode: "DEDUCTION_LENDER_MISS_API_KEY"});
        }
      } else {
        // Test Direct Mode
        if(lenderPay!= null && lenderPay.test_api_key != null){
            monoovaApiKey = await CommonController.decryption(setting.encryption_key, lenderPay.test_api_key)
            params = {
              "totalAmount": req.body.amount,
              "uniqueReference": company.id + "@@@" + staff.id + "###" + payPeriod.id + "***" + payDeduction.id,
              "disbursements": [{
                  "disbursementMethod": "directCredit",
                  "description": "CashD - " + company.company_name.replace(/[^a-zA-Z0-9]/g, ' ') + " company, " + staff.fullname.replace(/[^a-zA-Z0-9]/g, ' ') + " withdrew $" + req.body.amount + " on " + dateFormat(new Date(), "mm-dd-yyyy"),
                  "toDirectCreditDetails": {
                      "bsbNumber": bsbNumber,
                      "accountNumber": accountNumber,
                      "accountName": accountName
                  },
                  "amount": req.body.amount
              }]
            }
        } else {
            await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
            await StaffModel.findOneAndUpdate({"_id": staff._id}, { $set: { last_withdrawal_time: null } });
            return res.status(400).json({success: false, result: null, message: 'Lender is missing API key.', code: 114, errorCode: "DEDUCTION_LENDER_MISS_API_KEY"});
        }
      }

      //Make transaction from bank via Monoova 
      var url = "https://" + monoovaApiDomain + "/financial/v2/transaction/execute"
      var headers = {
        "Content-Type": "application/json",
        "Authorization": monoovaApiKey
      }

      var response = await userController.requestMonoovaApi(url, headers, params)

      if (response != null && response.status != null && response.status == "FinancialValidateDisbursementDirectCreditDetailsAreInvalid") {
          await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
          await StaffModel.findOneAndUpdate({"_id": staff._id}, { $set: { last_withdrawal_time: null } });
          if (response.statusDescription.indexOf("Field Name:'bsb'  Error Description") > -1) {
            console.log(`[Monoova][Company: ${company.company_name}][Make Monoova Transaction] - Request failed. Message: ${response.statusDescription}. Params: ${params}`);
              return res.status(400).json({
                      success: false,
                      result: null,
                      message: 'The field "bsb_number" is invalid.',
                      code: 116,
                      errorCode: "REQUIRE_INVALID_BSB"
              });
          }
          if (response.statusDescription.indexOf("Field Name:'accountNumber'  Error Description") > -1) {
            console.log(`[Monoova][Company: ${company.company_name}][Make Monoova Transaction] - Request failed. Message: ${response.statusDescription}. Params: ${params}`);
              return res.status(400).json({
                      success: false,
                      result: null,
                      message: 'The field "account_number" is invalid.',
                      code: 117,
                      errorCode: "REQUIRE_INVALID_ACCOUNT_NUMBER"
              });
          }
      }

      if (response == null || (response != null && response.status != "Ok")) {
          console.log("Monoova-Error: " + response.statusDescription)
          if(response == null || response == undefined || response.statusDescription == undefined){
              
          } else {
              await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
              await StaffModel.findOneAndUpdate({"_id": staff._id}, { $set: { last_withdrawal_time: null } });
              var errorCodeNumber = 118
              var notificationError = null
              if(response.statusDescription != null){
                  if(response.statusDescription.includes("toNppCreditBankAccountDetails is missing")){
                    errorCodeNumber = 124
                  } else if(response.statusDescription.includes("toNppCreditPayIdDetails is missing")){
                    errorCodeNumber = 125
                  } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have been Black Listed")){
                    errorCodeNumber = 126
                    notificationError = "Npp credit bank account details details have been Black Listed"
                  } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have been blocked from transacting")){
                    errorCodeNumber = 127
                    notificationError = "Npp credit bank account details details have been blocked from transacting"
                  } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails are invalid") || response.statusDescription.includes("toDirectCreditDetails The toDirectCredit details are invalid")){
                    errorCodeNumber = 128
                  } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have not been White Listed")){
                    errorCodeNumber = 129
                  } else if(response.statusDescription.includes("ToNppCreditPayIdDetails are invalid")){
                    errorCodeNumber = 130
                  } else if(response.statusDescription.includes("You do not have the permission to perform NPP Payments")){
                    errorCodeNumber = 131
                    notificationError = "You do not have the permission to perform NPP Payments. Please contact Monoova support team"
                  } else if(response.statusDescription.includes("Transaction amount exceeds Npp Limit")){
                    errorCodeNumber = 132
                    notificationError = "Transaction amount exceeds Npp Limit"
                  } else if(response.statusDescription.includes("Insufficient Cleared Funds available")){
                    errorCodeNumber = 113
                    notificationError = "Monoova account does not have sufficient funds"
                  }
                  if(notificationError != null){
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.type = "WITHDRAW_ERROR"
                    alertNotifications.type_name = "Withdrawal"
                    alertNotifications.entity_name = company.company_name
                    alertNotifications.from = "SYSTEM"
                    alertNotifications.content = notificationError
                    alertNotifications.created_date = new Date()
                    await alertNotifications.save()
                  }
              }
              console.log(`[Monoova][Company: ${company.company_name}][Make Monoova Transaction] - Request failed. Message: ${response.statusDescription}. Params: ${params}`);
          }
          return res.status(400).json({
                  success: false,
                  result: null,
                  message: 'Cannot execute transaction at this moment. Please try later',
                  code: errorCodeNumber,
                  errorCode: "REQUIRE_CANNOT_TRANSACTION"
          });
      }
  }
  var newDeduction = new Deduction({
      company_id: new mongoose.Types.ObjectId(req.body.company_id),
      decode: 0,
      code: 0,
      name: req.body.name.trim(),
      type: req.body.type,
      amount: req.body.amount,
      fee_amount: feeAmount,
      total_deduction: totalDeduction,
      transaction_fee_type: req.body.transaction_fee_type,
      transaction_fee_value: req.body.transaction_fee_value,
      resource_from: req.body.resource_from,
      bank_bsb_number: bsbNumber,
      bank_account_number: accountNumber,
      bank_account_name: accountName,
      lender_id: lender?._id ?? null
  });
  var deduction = await newDeduction.save();

  //Update pay deduction
  await PayDeduction.findOneAndUpdate({
            "_id": payDeduction._id
          }, {
            $set: {
              deduction_id: deduction._id,
              transaction_id: response?.transactionId ?? null, 
              status: (paymentSystem != null && paymentSystem.code == "MANUAL") ? WithdrawalStatus.PENDING.value : WithdrawalStatus.PAID.value
            }
  })

  await PaymentVerificationCodeMode.deleteMany({staff_id: staff._id, user_id: req.user_id})

  var deductions = await Deduction.aggregate([{
        $match: {
            "_id": new mongoose.Types.ObjectId(deduction._id)
          }
        },
        {
          $lookup: {
            from: "pay_deductions",
            localField: '_id',
            foreignField: 'deduction_id',
            as: 'pay_deductions'
          }
        },
        {
          $unwind: "$pay_deductions"
        },
        {
          $match: {
            "pay_deductions._id": new mongoose.Types.ObjectId(payDeduction._id)
          }
        }
    ]);

    if(staff != null){
      //Update number of transactions
      var numberOfTransaction = staff.number_transaction_of_rate != null ? staff.number_transaction_of_rate : 0
      await StaffModel.findOneAndUpdate({ "_id": staff._id }, 
                                        {
                                            $set: {
                                                number_transaction_of_rate: ++numberOfTransaction
                                            }
                                        })
    }

  //Send receipt email
  // await sendReceiptEmail(user.fullname, [user.email], req.body.amount, feeAmount, dateFormat(new Date(), "dd/mm/yyyy"), bsbNumber + " " + accountNumber, null, null, null)

  return res.json({
      success: true,
      result: deductions.length > 0 ? deductions[0] : null,
      message: 'Create deduction successfully.',
      code: 200,
      errorCode: "CREATE_DEDUCTION_SUCCESFULLY"
  });
}

async function getTotalAmountAndDeduction(isCashDFund, company, lender){
    let amountLender = 0
    let amountDeduction = 0   
    if(isCashDFund){
        /* Total deposits of parent lender*/
        let amountLenderModel = await LenderFinancialModel.aggregate([{ 
                    $match: {
                            lender_id: lender._id,
                            type: "CAPITAL_LOAN"
                    }},
                    { 
                      $lookup: {
                      from: "monoova_transactions",
                      "let": {"monoova_transaction_id": "$monoova_transaction_id"},
                          "pipeline": [
                            { $match: { "$expr": { 
                                                        "$and": [
                                                          {
                                                            "$eq": [ "$_id", "$$monoova_transaction_id" ]
                                                          },
                                                          {
                                                            "$eq": [ "$is_monoova_live_mode", company.is_monoova_live_mode]
                                                          }
                                                        ]
                                                      } }}
                          ],
                          as: 'monoova_transaction'
                          }
                          },
                    {$unwind : "$monoova_transaction"},
                    { $group: { _id : null, sum : { $sum: "$amount" } } }]);
        /* Get all child lenders of parent lender */
        let childLenderIds = await LenderModel.find({parent_id: lender._id}, {_id: 1})
        let lenderIds = childLenderIds.map(function(item){return item._id})
        var amountDeductionModel = await Deduction.aggregate([
                      {
                        $lookup: {
                            from: "pay_deductions",
                            localField: '_id',
                            foreignField: 'deduction_id',
                            as: 'pay_deduction'
                        }
                    },
                    {
                        $unwind: "$pay_deduction"
                    },
                    {
                        $match: {
                          "pay_deduction.is_monoova_live_mode": company.is_monoova_live_mode,
                          "pay_deduction.lender_id": {$in: lenderIds}
                        }
                    },
                    { $group: { _id : null, sum : { $sum: "$total_deduction" } } }
                  ])          
        if(amountLenderModel.length > 0){
            amountLender = amountLenderModel[0].sum
        }   
        if(amountDeductionModel.length > 0){
            amountDeduction = amountDeductionModel[0].sum
        }
    } else {
      var amountLenderModel = await LenderFinancialModel.aggregate([{ 
                  $match: {
                          lender_id: lender._id,
                          type: "CAPITAL_LOAN"
                  }},
                  { 
                    $lookup: {
                    from: "monoova_transactions",
                    "let": {"monoova_transaction_id": "$monoova_transaction_id"},
                        "pipeline": [
                          { $match: { "$expr": { 
                                                      "$and": [
                                                        {
                                                          "$eq": [ "$_id", "$$monoova_transaction_id" ]
                                                        },
                                                        {
                                                          "$eq": [ "$is_monoova_live_mode", company.is_monoova_live_mode]
                                                        }
                                                      ]
                                                    } }}
                        ],
                        as: 'monoova_transaction'
                        }
                        },
                  {$unwind : "$monoova_transaction"},
                  { $group: { _id : null, sum : { $sum: "$amount" } } }]);

        var amountDeductionModel = await Deduction.aggregate([
                  {
                    $match: {
                        "company_id": company._id
                    }
                  },
                  {
                      $lookup: {
                          from: "pay_deductions",
                          localField: '_id',
                          foreignField: 'deduction_id',
                          as: 'pay_deduction'
                      }
                  },
                  {
                      $unwind: "$pay_deduction"
                  },
                  {
                      $match: {
                        "pay_deduction.is_monoova_live_mode": company.is_monoova_live_mode,
                        "pay_deduction.lender_id": lender._id
                      }
                  },
                  { $group: { _id : null, sum : { $sum: "$total_deduction" } } }
                ])        
        if(amountLenderModel.length > 0){
            amountLender = amountLenderModel[0].sum
        }   
        if(amountDeductionModel.length > 0){
            amountDeduction = amountDeductionModel[0].sum
        }
    }

    return {amountLender: amountLender, amountDeduction: amountDeduction}
}
module.exports.getTotalAmountAndDeduction = getTotalAmountAndDeduction;

async function sendEmailFloatAmountAlert(companyObj){
    let toEmails = companyObj.recipients_float_alert.map(function(email){return {email: email, type: "to" }} )
    let sharedFolderPath = path.resolve("./", configModel.PRIVATE_SHARED_FILES_URL)
    let mumbaGroups = await GroupModel.countDocuments({group_name: new RegExp("^Mumba$", "i"), company_ids : {$in : [companyObj._id]}})
    let employer = await StaffModel.findOne({company_id: companyObj._id, is_allow_login_other_system: 1})
    if(mumbaGroups > 0){
        //Send alert email from Mumba Template
        let templateEmailPath = `${sharedFolderPath}${MUMBA_FLOAT_THRESHOLD_TEMPLATE_PATH}`
        let template = convertToTemplateFromFile(templateEmailPath, employer.first_name, companyObj.threshold_amount)
        if(template != null){
          await sendMailchimpTransactionalEmail(MUMBA_EMAIL_FLOAT_THRESHOLD_SUBJECT, "Mumba Pay Now", MUMBA_EMAIL_SENDER, toEmails , template)
        }
    } else {
        //Send alert email from CashD Template
        let templateEmailPath = `${sharedFolderPath}${CASHD_FLOAT_THRESHOLD_TEMPLATE_PATH}`
        let template = convertToTemplateFromFile(templateEmailPath, employer.first_name, companyObj.threshold_amount)
        if(template != null){
          await sendMailchimpTransactionalEmail(CASHD_EMAIL_FLOAT_THRESHOLD_SUBJECT, "CashD Pay Now", CASHD_ALERT_EMAIL_SENDER, toEmails , template)
        }
    }
}

module.exports.sendEmailFloatAmountAlert = sendEmailFloatAmountAlert;

exports.validateBillerCode = async function (req, res, next){
    if (!req.body.biller_code) {
      return res.status(400).json({
        success: false,
        result: null,
        message: 'The field "biller_code" is required.',
        code: 400,
        errorCode: "DEDUCTION_REQUIRE_BILL_CODE"
      });
    }

    var lender = await LenderModel.findOne({is_cashd: true});
    var billers = Array()
    var setting = await SettingsModel.findOne({}) 
    if(lender != null){
        var monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_TEST
        var monoovaApiKey = await CommonController.decryption(setting.encryption_key, lender.test_api_key)
        var url = "https://" + monoovaApiKey + ":@" + monoovaApiDomain + "/bpay/v1/validate/" + req.body.biller_code
        var headers = {
          "Content-Type": "application/json"
        }
        var refreshTokenResult = await userController.requestMonoovaApi(url, headers, null)
        var response = JSON.parse(refreshTokenResult)
        if (response != null && response.status == "Ok") {
            var biller = new BillerModel({
                biller_name: response.validation.billerName,
                biller_code: response.validation.billerCode,
                biller_reference_code:response.validation.customerReferenceNumber,
                is_variable_crn: response.validation.isVariableCrn
            });
            billers.push(biller)
        }
    }
    return res.json({
        success: true,
        result: billers,
        message: 'Validated bill successfully.',
        code: 200,
        errorCode: "VALIDATED_BILL_SUCCESFULLY"
    });
}

exports.getBillers = async function (req, res, next){
  if (!req.query.staff_id) {
      return res.status(400).json({
        success: false,
        result: null,
        message: 'The field "staff_id" is required.',
        code: 400,
        errorCode: "REQUIRE_STAFF_ID"
      });
  }
  var page = 0, pageSize = 1000;
  if (req.query.page != null && req.query.pageSize != null) {
      page = parseInt(req.query.page);
      pageSize = parseInt(req.query.pageSize);
  }
  var conditions = {"staff_id": new mongoose.Types.ObjectId(req.query.staff_id)}
  if(req.query.keyword != null && req.query.keyword.length > 0){
    conditions = {
        ...conditions,
        $or : [
            {
                biller_code: new RegExp(req.query.keyword, 'i')
            },
            {
                biller_name: new RegExp(req.query.keyword, 'i')
            },
            {
                biller_reference_code: new RegExp(req.query.keyword, 'i')
            }
        ]
      }
  }
  var billers = await BillerModel.aggregate([
                      {
                        $match: conditions
                      },
                      {$sort: { 'created_date' : -1 } },
                      {
                        $skip: page * pageSize
                      },
                      {
                        $limit: pageSize
                      }
                ])
  return res.json({
      success: true,
      result: billers,
      message: 'Get billers successfully.',
      code: 200,
      errorCode: "GET_BILLERS_SUCCESFULLY"
  });
}

exports.createBillerDeduction = async function (req, res, next) {
  if (!req.body.biller_code) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "biller_code" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_BILL_CODE"
    });
  }
  if (!req.body.biller_reference_code) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "biller_reference_code" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_BILL_REFERENCE_CODE"
    });
  }
  if (!req.body.pay_period_id) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "pay_period_id" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_PAY_PERIOD_ID"
    });
  }
  if (!req.body.staff_id) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "staff_id" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_STAFF_ID"
    });
  }
  if (!req.body.amount) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "amount" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_AMOUNT"
    });
  }
  if (parseFloat(req.body.amount) <= 0) {
    return res.status(400).json({
      success: false,
      result: null,
      message: '"amount" must be greater than 0.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_AMOUNT_GREATER_0"
    });
  }
  if (!req.body.transaction_fee_type) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "transaction_fee_type" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_TRANSACTION_FEE_TYPE"
    });
  }
  if(!(req.body.transaction_fee_type == "PERCENT" || req.body.transaction_fee_type == "DOLLAR")){
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "transaction_fee_type" must be PERCENT/DOLLAR.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_TRANSACTION_FEE_TYPE_INCORRECT"
    });
  }
  if (req.body.transaction_fee_value == null) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "transaction_fee_value" is required.',
      code: 400,
      errorCode: "DEDUCTION_REQUIRE_TRANSACTION_FEE_VALUE"
    });
  }
  // if (req.body.biller_date == null) {
  //   return res.status(400).json({
  //     success: false,
  //     result: null,
  //     message: 'The field "biller_date" is required(yyyy-mm-dd).',
  //     code: 400,
  //     errorCode: "DEDUCTION_REQUIRE_BILLER_DATE"
  //   });
  // }
  if (req.body.is_biller_save == true) {
      if (!req.body.biller_name) {
        return res.status(400).json({
          success: false,
          result: null,
          message: 'The field "biller_name" is required.',
          code: 400,
          errorCode: "DEDUCTION_REQUIRE_BILL_NAME"
        });
      }
      if (req.body.is_variable_crn == null) {
        return res.status(400).json({
          success: false,
          result: null,
          message: 'The field "is_variable_crn" is required.',
          code: 400,
          errorCode: "DEDUCTION_REQUIRE_BILL_VARIABLE_CRN"
        });
      }
  }
  
  var timeOffset = 36000000 //tineout of Sydney, Australia
  if (req.body.time_offset != null) {
    timeOffset = parseInt(req.body.time_offset)
  }

  var staffId = new mongoose.Types.ObjectId(req.body.staff_id)
  var staff = await StaffModel.findOne({_id: staffId});

  var company = await CompanyModel.findOne({_id: staff.company_id});

  var systemObj = await SystemModel.findOne({_id: company.system_id})

  var user = await User.findOne({_id: mongoose.Types.ObjectId(req.user_id)})

  // Check the payment verification code
  if(company.is_verify_code_by_sms == null || (company.is_verify_code_by_sms != null && company.is_verify_code_by_sms)) {
        if(!req.body.payment_verification_code){
            return res.status(400).json({success: false, result: null, message: 'The field "payment_verification_code" is required.', code: 400, errorCode: "REQUIRE_PAYMENT_VERIFICATION_CODE"});
        }
        var verificationCode = await PaymentVerificationCodeMode.find({
                                          payment_verification_code: req.body.payment_verification_code,
                                          user_id: req.user_id,
                                          staff_id: staff._id
                                      }).sort({'created_date':-1}).limit(1)
        if(verificationCode.length > 0){
            var createdDate = new Date(verificationCode[0].created_date);
            var now = new Date();
            var diffTime = now.getTime() - createdDate.getTime();
            if(diffTime > 40 * 1000){
                return res.status(400).json({success: false, result: null, message: 'payment_verification_code is expired', code: 400, errorCode: "PAYMENT_VERIFICATION_CODE_EXPIRED"}); 
            } 
        } else {
            return res.status(400).json({success: false, result: null, message: 'The field "payment_verification_code" is invalid.', code: 400, errorCode: "PAYMENT_VERIFICATION_CODE_INVALID"});
        }  
  }  

  var payPeriod = await PayPeriod.findOne({_id: new mongoose.Types.ObjectId(req.body.pay_period_id)});

  if (payPeriod != null && payPeriod.is_prevent_withdrawals) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'This pay cycle is now closed for further withdrawals. Please refer to our terms of use for more on this.',
      code: 400,
      errorCode: "DEDUCTION_PREVENT_WITHDRAWALS"
    });
  }

  var totalDeduction = parseFloat(req.body.amount)

  //Check money need to withdraw
  var deductions = await Deduction.aggregate([{

    $lookup: {
        from: "pay_deductions",
        localField: '_id',
        foreignField: 'deduction_id',
        as: 'pay_deductions'
      }
    },
    {
      $unwind: "$pay_deductions"
    },
    {
      $match: {
        "pay_deductions.is_monoova_live_mode": company.is_monoova_live_mode,
        "pay_deductions.staff_id": staff._id,
        "pay_deductions.pay_period_id": new mongoose.Types.ObjectId(req.body.pay_period_id)
      }
    }
  ]);
  var totalDeductionsFromDb = 0
  for (var i = 0; i < deductions.length; i++) {
    totalDeductionsFromDb += deductions[i].total_deduction
  }
  var totalWithdrawInPayPeriod = totalDeductionsFromDb + parseFloat(totalDeduction)
  var wallet = null
  if(systemObj.code === "KEYPAY"){
    wallet = await KeyPayTimesheetController.getKeyPayWalletOfEmployee(staff.company_id, staff._id, timeOffset)
  } else if(systemObj.code === "DEPUTY"){
    wallet = await DeputyTimesheetController.getDeputyWalletOfEmployee(staff.company_id, staff._id, timeOffset)
  } else if(systemObj.code === "XERO"){
    wallet = await XeroTimesheetController.getXeroWalletOfEmployee(staff.company_id, staff._id, timeOffset)
  } else if(systemObj.code === "RECKON"){
    wallet = await ReckonTimesheetController.getReckonWalletOfEmployee(staff.company_id, staff._id, timeOffset)
  } else if(systemObj.code === "ASTUTE"){
    wallet = await AstuteTimesheetController.getAstuteWalletOfEmployee(staff.company_id, staff._id, timeOffset)
  } 
  if(staff.is_limit_money_max_wallet != null && staff.is_limit_money_max_wallet){
    if (wallet == null || (wallet != null && totalDeduction > wallet.pay_calculates.amount_available)) {
        return res.status(400).json({
          success: false,
          result: {
            limit_money: wallet != null ? wallet.pay_calculates.amount_available : 0,
            current_withdrawals: totalDeduction
          },
          message: 'Total withdrawals is larger than current limit.',
          code: 400,
          errorCode: "WITHDRAWS_LARGER_LIMIT"
        });
    }
} else {
  if (totalWithdrawInPayPeriod > staff.limit_money || (wallet != null && totalDeduction > wallet.pay_calculates.amount_available)) {
      return res.status(400).json({
        success: false,
        result: {
          limit_money: staff.limit_money,
          current_withdrawals: totalDeductionsFromDb
        },
        message: 'Total withdrawals is larger than current limit.',
        code: 400,
        errorCode: "WITHDRAWS_LARGER_LIMIT"
      });
  }
}

  //Check Lender
  var lendeLinks = await LenderLinkCompanyModel.aggregate([
                    {
                        $match: {
                            "company_id": company._id,
                            "is_active": true
                        }
                    },
                    {
                        $lookup: {
                            from: "lenders",
                            localField: 'lender_id',
                            foreignField: '_id',
                            as: 'lender'
                        }
                    },
                    {
                        $unwind: "$lender"
                    }
              ]);

  if(lendeLinks.length == 0){
      return res.status(400).json({success: false, result: null, message: 'Lender haven\'t added yet.', code: 112, errorCode: "DEDUCTION_REQUIRE_LENDER"});
  }
  var lender = lendeLinks[0].lender
  let isThresholdAlert = false
  let balance = 0
  let isAllowedWithdrawal = false
  const monoovaService = new MonoovaService()
  if(lender.monoova_account_type == "SUPPER_LENDER"){
      if(lender.funding_type == "SELF_FINANCED" || lender.funding_type == "EXTERNAL_FINANCED"){
          let {amountLender, amountDeduction} = await getTotalAmountAndDeduction(false, company, lender)          
          /** Check float amount for all systems*/
          balance = amountLender - amountDeduction
          isAllowedWithdrawal = balance >= totalDeduction        
      } else if(lender.funding_type == "CASHD_FINANCED" || lender.funding_type == "SELF_CASHD_FINANCED"){
        let parentLender = await LenderModel.findOne({_id: lender.parent_id})
        if(parentLender != null){
            await monoovaService.initializeProperties(company.is_monoova_live_mode, parentLender.live_api_key, parentLender.test_api_key)
            let companyLenderAmount = await getTotalAmountAndDeduction(false, company, lender)
            let parentBalance = await monoovaService.getBalanceMAccount(company.is_monoova_live_mode ? parentLender.live_account_number : parentLender.test_account_number)
            let companyBalance = companyLenderAmount.amountLender - companyLenderAmount.amountDeduction
            isAllowedWithdrawal = companyBalance >= totalDeduction || parentBalance >= totalDeduction
        }  
    }
  } else if(lender.monoova_account_type == "NEW_ACCOUNT") {
      try {
            await monoovaService.initializeProperties(company.is_monoova_live_mode, lender.live_api_key, lender.test_api_key)
            balance = await monoovaService.getBalanceMAccount(company.is_monoova_live_mode ? lender.live_account_number : lender.test_account_number)
            isAllowedWithdrawal = balance >= totalDeduction
            if(isAllowedWithdrawal){
                balance = balance - totalDeduction
            }
            isThresholdAlert = balance < company.threshold_amount
        } catch (error) {
            return res.status(400).json({success: false, result: null, message: error.message, code: error.code, errorCode: error.errorCode})
        }
  } else {
      return res.status(400).json({success: false, result: null, message: 'The field "lender.monoova_account_type" is required.', code: 112, errorCode: "DEDUCTION_REQUIRE_LENDER_ACCOUNT_TYPE"});
  }

  if(company.recipients_float_alert?.length > 0 && isThresholdAlert){
    await sendEmailFloatAmountAlert(company)
  }   
  if(!isAllowedWithdrawal){
      return res.status(400).json({success: false, result: null, message: 'Bank account does not have enough money to make payment.', code: 113, errorCode: "DEDUCTION_NOT_ENOUGH_MONEY"});
  }

  if(lender.status != 1){
      return res.status(400).json({success: false, result: null, message: 'The lender has been removed/deactivated', code: 112, errorCode: "DEDUCTION_REQUIRE_LENDER"});
  }

  //Create pay deduction first to get deduction_id
  var newPayDeduction = new PayDeduction({
      pay_period_id: new mongoose.Types.ObjectId(req.body.pay_period_id),
      staff_id: staff._id,
      company_id: company._id,
      pdid: 0,
      is_monoova_live_mode: company.is_monoova_live_mode,
      lender_id: lender._id,
      date: new Date()
  });
  var payDeduction = await newPayDeduction.save();

  var monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_TEST
  var monoovamWalletNumber = ""
  
  var lenderPay = lender
  if(lender.parent_id != null){
      lenderPay = await LenderModel.findOne({_id: lender.parent_id})
  }
  var setting = await SettingsModel.findOne({}) 
  let monoovaApiKey = null
  if (company.is_monoova_live_mode != null && company.is_monoova_live_mode) {
    if(lenderPay!= null && lenderPay.live_api_key != null){
        //Live mode with NPP
        monoovaApiKey =  await CommonController.decryption(setting.encryption_key, lenderPay.live_api_key)
        monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_LIVE

        if(lenderPay.wallet_live_account_number != null){
            monoovamWalletNumber = lenderPay.wallet_live_account_number
        } else {
            await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
            return res.status(400).json({success: false, result: null, message: 'Lender is missing mWallet.', code: 121, errorCode: "DEDUCTION_LENDER_MISS_M_WALLET"});
        }
    } else {
        await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
        return res.status(400).json({success: false, result: null, message: 'Lender is missing API key.', code: 114, errorCode: "DEDUCTION_LENDER_MISS_API_KEY"});
    }
  } else {
    // Test Direct Mode
    if(lenderPay!= null && lenderPay.test_api_key != null){
        monoovaApiKey = await CommonController.decryption(setting.encryption_key, lenderPay.test_api_key)
        if(lenderPay.wallet_test_account_number != null){
            monoovamWalletNumber = lenderPay.wallet_test_account_number
        } else {
            await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
            return res.status(400).json({success: false, result: null, message: 'Lender is missing mWallet.', code: 121, errorCode: "DEDUCTION_LENDER_MISS_M_WALLET"});
        }
    } else {
        await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
        return res.status(400).json({success: false, result: null, message: 'Lender is missing API key.', code: 114, errorCode: "DEDUCTION_LENDER_MISS_API_KEY"});
    }
  }

  var params = {
    "totalAmount": req.body.amount,
    "uniqueReference": company.id + "@@@" + staff.id + "###" + payPeriod.id + "***" + payDeduction.id,
    "paymentSource": "mWallet",
    "mWallet": {
        "token": monoovamWalletNumber,
        "pin" : "2710"
    },
    "disbursements": [
        {
            "disbursementMethod": "bpay",
            "description": "CashD - " + company.company_name.replace(/[^a-zA-Z0-9]/g, ' ') + " company, " + staff.fullname.replace(/[^a-zA-Z0-9]/g, ' ') + " has paid the $" + req.body.amount + " bill " + req.body.biller_code + " on " + dateFormat(new Date(), "mm-dd-yyyy"),
            "toBPayDetails": {
                "billerCode": req.body.biller_code,
                "referenceNumber": req.body.biller_reference_code
            },
            "amount": req.body.amount
        }
    ]
  }

  //Make transaction from bank via Monoova 
  var url = "https://" + monoovaApiDomain + "/financial/v2/transaction/execute"
  var headers = {
    "Content-Type": "application/json",
    "Authorization": monoovaApiKey
  }

  var response = await userController.requestMonoovaApi(url, headers, params)

  if (response != null && response.status != null && response.status == "BpayValidationError") {
      await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
      
      if (response.statusDescription.indexOf("disbursements[0]. Unknown BPAY BillerCode") > -1) {
        console.log(`[Monoova][Company: ${company.company_name}][Url: ${url}][Make Monoova Transaction] - Request failed. Message: ${response.statusDescription}. Params: ${params}`);
          return res.status(400).json({
                  success: false,
                  result: null,
                  message: 'The field "biller_code" is invalid.',
                  code: 122,
                  errorCode: "REQUIRE_INVALID_BILLER_CODE"
          });
      }
      if (response.statusDescription.indexOf("disbursements[0]. ReferenceNumber failed validation") > -1) {
        console.log(`[Monoova][Company: ${company.company_name}][Url: ${url}][Make Monoova Transaction] - Request failed. Message: ${response.statusDescription}. Params: ${params}`);
          return res.status(400).json({
                  success: false,
                  result: null,
                  message: 'The field "biller_reference_code" is invalid.',
                  code: 123,
                  errorCode: "REQUIRE_INVALID_BILLER_REFERENCE_CODE"
          });
      }
  }

  if (response == null || (response != null && response.status != "Ok")) {
      console.log("Monoova-Error: " + response.statusDescription)
      await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
      var errorCodeNumber = 118
      var notificationError = null
      if(response.statusDescription != null){
          if(response.statusDescription.includes("toNppCreditBankAccountDetails is missing")){
            errorCodeNumber = 124
          } else if(response.statusDescription.includes("toNppCreditPayIdDetails is missing")){
            errorCodeNumber = 125
          } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have been Black Listed")){
            errorCodeNumber = 126
            notificationError = "Npp credit bank account details details have been Black Listed"
          } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have been blocked from transacting")){
            errorCodeNumber = 127
            notificationError = "Npp credit bank account details details have been blocked from transacting"
          } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails are invalid") || response.statusDescription.includes("toDirectCreditDetails The toDirectCredit details are invalid")){
            errorCodeNumber = 128
          } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have not been White Listed")){
            errorCodeNumber = 129
          } else if(response.statusDescription.includes("ToNppCreditPayIdDetails are invalid")){
            errorCodeNumber = 130
          } else if(response.statusDescription.includes("You do not have the permission to perform NPP Payments")){
            errorCodeNumber = 131
            notificationError = "You do not have the permission to perform NPP Payments. Please contact Monoova support team"
          } else if(response.statusDescription.includes("Transaction amount exceeds Npp Limit")){
            errorCodeNumber = 132
            notificationError = "Transaction amount exceeds Npp Limit"
          } else if(response.statusDescription.includes("Insufficient Cleared Funds available")){
            errorCodeNumber = 113
            notificationError = "Monoova account does not have sufficient funds"
          }
          if(notificationError != null){
            var alertNotifications = new AlertNotificationModel()
            alertNotifications.type = "WITHDRAW_ERROR"
            alertNotifications.type_name = "Withdrawal"
            alertNotifications.entity_name = company.company_name
            alertNotifications.from = "SYSTEM"
            alertNotifications.content = notificationError
            alertNotifications.created_date = new Date()
            await alertNotifications.save()
          }
          console.log(`[Monoova][Company: ${company.company_name}][Url: ${url}][Make Monoova Transaction] - Request failed. Message: ${response.statusDescription}. Params: ${params}`);
      }
      return res.status(400).json({
              success: false,
              result: null,
              message: 'Cannot execute transaction at this moment. Please try later',
              code: errorCodeNumber,
              errorCode: "REQUIRE_CANNOT_TRANSACTION"
      });
  }

  var receiptNumber = ""
  if(response.bpayReceipts.length > 0){
      receiptNumber = response.bpayReceipts[0].receiptNumber
  }

  var newDeduction = new Deduction({
      company_id: new mongoose.Types.ObjectId(req.body.company_id),
      deduction_type: "BILL",
      decode: 0,
      code: 0,
      name: req.body.name.trim(),
      type: req.body.type,
      amount: req.body.amount,
      fee_amount: 0,
      total_deduction: totalDeduction,
      transaction_fee_type: req.body.transaction_fee_type,
      transaction_fee_value: 0,
      resource_from: req.body.resource_from,
      lender_id: lender._id,
      biller_code: req.body.biller_code,
      biller_name: req.body.biller_name,
      biller_reference_code: req.body.biller_reference_code,
      biller_receipt_number: receiptNumber
      // biller_date: req.body.biller_date

  });
  var deduction = await newDeduction.save();

  //Update pay deduction
  await PayDeduction.findOneAndUpdate({
            "_id": payDeduction._id
          }, {
            $set: {
              deduction_id: deduction._id,
              transaction_id: response.transactionId
            }
  })

  await PaymentVerificationCodeMode.deleteMany({staff_id: staff._id, user_id: req.user_id})

  var deductions = await Deduction.aggregate([{
        $match: {
            "_id": new mongoose.Types.ObjectId(deduction._id)
          }
        },
        {
          $lookup: {
            from: "pay_deductions",
            localField: '_id',
            foreignField: 'deduction_id',
            as: 'pay_deductions'
          }
        },
        {
          $unwind: "$pay_deductions"
        },
        {
          $match: {
            "pay_deductions._id": new mongoose.Types.ObjectId(payDeduction._id)
          }
        }
    ]);

  if (req.body.is_biller_save == true) {
      var billerObj = await BillerModel.findOne({staff_id: staff._id, biller_code: req.body.biller_code, biller_reference_code: req.body.biller_reference_code})
      if(billerObj == null){
          var biller = new BillerModel({
              staff_id: staff._id,
              biller_name: req.body.biller_name,
              biller_code: req.body.biller_code,
              biller_reference_code: req.body.biller_reference_code,
              is_variable_crn: req.body.is_variable_crn
          });
          billerObj = await biller.save()
      }
      if(deductions.length > 0){
        deductions[0].biller = billerObj
      }
  }

  if(staff != null){
    //Update number of transactions
    var numberOfTransaction = staff.number_transaction_of_rate != null ? staff.number_transaction_of_rate : 0
    await StaffModel.findOneAndUpdate({ "_id": staff._id }, 
                                      {
                                          $set: {
                                              number_transaction_of_rate: ++numberOfTransaction
                                          }
                                      })
  }

  //Send receipt email
  await sendReceiptEmail(user.fullname, [user.email], req.body.amount, 0, dateFormat(new Date(), "dd/mm/yyyy"), null, req.body.biller_name, req.body.biller_code, req.body.biller_reference_code)
  return res.json({
      success: true,
      result: deductions.length > 0 ? deductions[0] : null,
      message: 'Create Bill deduction successfully.',
      code: 200,
      errorCode: "CREATE_BILL_DEDUCTION_SUCCESFULLY"
  });
}

exports.makeDirectDebitRepayment = async function (req, res, next) {
    if (!req.body.pay_period_id) {
        return res.status(400).json({
          success: false,
          result: null,
          message: 'The field "pay_period_id" is required.',
          code: 400,
          errorCode: "DEDUCTION_REQUIRE_PAY_PERIOD_ID"
        });
    }
    var conditions = {
        "_id" : new mongoose.Types.ObjectId(req.body.pay_period_id)
    }
    var payPeriods = await DeductionFileController.getPeriodDeductionFilesWith(conditions, 0, 1, null)
    var payPeriod = null
    var amount = 0
    if(payPeriods.length > 0){
        payPeriod = payPeriods[0]
        amount = Number((payPeriod.total_deductions_unsent + payPeriod.total_deductions_sent).toFixed(2))
    }
    var companyBank = null
    var company = await CompanyModel.findOne({_id: payPeriod.company_id})
    // if(company.bank_account_id != null){
    //     companyBank = await bankInforModel.findOne({_id: company.bank_account_id, is_cashd_admin: 0})
    //     if(companyBank == null){
    //         return res.status(400).json({success: false, result: null, message: 'Bank Account haven\'t added in ABA-Bank File Setup yet.', code: 135, errorCode: "DEDUCTION_REQUIRE_BANK_ACCOUNT"});
    //     }
    // } else {
    //     return res.status(400).json({success: false, result: null, message: 'Bank Account haven\'t added in ABA-Bank File Setup yet.', code: 135, errorCode: "DEDUCTION_REQUIRE_BANK_ACCOUNT"});
    // }
    if(company.direct_debit_form_id != null){
        companyBank = await DirectDebitModel.findOne({_id: company.direct_debit_form_id})
        if(companyBank == null){
            return res.status(400).json({success: false, result: null, message: 'Bank Account has not been added in Direct Debit Setup yet.', code: 135, errorCode: "DEDUCTION_REQUIRE_BANK_ACCOUNT_DD"});
        }
        if(companyBank.status !== "APPROVED"){
            return res.status(400).json({success: false, result: null, message: 'Direct Debit Form has not been approved by CashD admin yet.', code: 135, errorCode: "DIRECT_DEBIT_FORM_NOT_APPROVED"});
        }
    } else {
        return res.status(400).json({success: false, result: null, message: 'Bank Account haven\'t added in Direct Debit Setup yet.', code: 135, errorCode: "DEDUCTION_REQUIRE_BANK_ACCOUNT_DD"});
    }
    
    if(!["DIRECT_DEBIT_AUTO_PAY", "DIRECT_DEBIT_BY_APPROVAL"].includes(company.deduction_repayment_type)){
        return res.status(400).json({success: false, result: null, message: 'Repayment type is invalid', code: 400, errorCode: "REPAYMENT_TYPE_INVALID"});
    }
    //Only employer or admin to do this
    var userId = req.user_id
    if(req.is_admin == 0){
        //Don't be admin
        var employer = await StaffModel.findOne({user_id: userId, company_id: company._id})
        if(employer == null || (employer != null && employer.is_allow_login_other_system == 0)){
            return res.status(400).json({success: false, result: null, message: 'You don\'t have permission to make this feature(Only employer).', code: 400, errorCode: "REQUIRE_PERMISSION_EMPLOYER"});
        }
    }    
    if(amount > 0){
      const employers = await StaffModel.aggregate([
                                                      {
                                                        $match: {
                                                          company_id: company._id,
                                                          is_allow_login_other_system: 1
                                                        },
                                                      },
                                                      {
                                                        $lookup: {
                                                          from: "users",
                                                          localField: "user_id",
                                                          foreignField: "_id",
                                                          as: "user",
                                                        },
                                                      },
                                                      { $unwind: "$user" }
                                                  ]);
      let payRate = moment(payPeriod.start_date).format("DD/MM/YYYY") + " to " + moment(payPeriod.end_date).format("DD/MM/YYYY");
      var result = await makeDirectDebitRepaymentMain(company, companyBank, payPeriod, employers, payRate, amount);
      return res.status(result.statusCode).json(result.json);
    } else {
        return res.status(400).json({success: false, result: null, message: 'Cannot make transaction with amount $0', code: 135, errorCode: "DEDUCTION_CANNOT_MAKE_TRANSACTION_ZERO"});
    }
}

async function makeDirectDebitRepaymentMain(company, companyBank, payPeriod, employers, payRate, amountPay) {
  var lendeLinks = await LenderLinkCompanyModel.aggregate([
    {
        $match: {
            "company_id": company._id,
            "is_active": true
        }
    },
    {
        $lookup: {
            from: "lenders",
            localField: 'lender_id',
            foreignField: '_id',
            as: 'lender'
        }
    },
    {
        $unwind: "$lender"
    }
  ]);
  var lender = null                
  if(lendeLinks.length > 0){
  lender = lendeLinks[0].lender
  }
  var setting = await SettingsModel.findOne({})
  var bsbCompany = null
  var bankAccountNumberCompany = null
  // if(companyBank.bank_account_number_encryption != null){
  //     if(setting != null){
  //         bsbCompany = await CommonController.decryption(setting.encryption_key, companyBank.bank_bsb_number_encryption)
  //         bankAccountNumberCompany = await CommonController.decryption(setting.encryption_key, companyBank.bank_account_number_encryption)
  //     }
  // }
  if(companyBank.account_number != null){
      if(setting != null){
          bsbCompany = await CommonController.decryption(setting.encryption_key, companyBank.bsb)
          bankAccountNumberCompany = await CommonController.decryption(setting.encryption_key, companyBank.account_number)
      }
  }
  if (bsbCompany != null && !bsbCompany.includes('-') && bsbCompany.length > 3) {
  bsbCompany = bsbCompany.slice(0, 3) + "-" + bsbCompany.slice(3);
  }
  if(bsbCompany != null && bankAccountNumberCompany != null){
  //Create pay deduction first to get deduction_id
  var newPayDeduction = new PayDeduction({
                                              pay_period_id: payPeriod._id,
                                              company_id: company._id,
                                              lender_id: lender != null ? lender._id : null,
                                              is_monoova_live_mode: company.is_monoova_live_mode,
                                              date: new Date()
                                          });
  var payDeduction = await newPayDeduction.save();

  var monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_TEST
  var params = {}
  var lenderPay = lender
  var monoovaApiKey = null
  if(lender.parent_id != null){
      lenderPay = await LenderModel.findOne({_id: lender.parent_id})
  }
  if (company.is_monoova_live_mode != null && company.is_monoova_live_mode) {
      if(lenderPay!= null && lenderPay.live_api_key != null){
          //Live mode with NPP
          monoovaApiKey =  await CommonController.decryption(setting.encryption_key, lenderPay.live_api_key)
          monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_LIVE
      } else {
          await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
          return {statusCode: 400, json: {success: false, result: null, message: 'Lender is missing API key.', code: 114, errorCode: "DEDUCTION_LENDER_MISS_API_KEY"}};
      }
  } else {
      // Test Direct Mode
      if(lenderPay!= null && lenderPay.test_api_key != null){
          monoovaApiKey = await CommonController.decryption(setting.encryption_key, lenderPay.test_api_key)
      } else {
          await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
          return {statusCode: 400, json: {success: false, result: null, message: 'Lender is missing API key.', code: 114, errorCode: "DEDUCTION_LENDER_MISS_API_KEY"}};
      }
  }

  //Make transaction from bank via Monoova 
  var url = "https://" + monoovaApiDomain + "/financial/v2/transaction/execute"
  var headers = {
                    "Content-Type": "application/json",
                    "Authorization": monoovaApiKey
                }
  params = {
                "totalAmount": amountPay,
                "uniqueReference": company.id + "@@@"+ payPeriod._id.toString() + "***" + payDeduction.id,
                "paymentSource" : "directDebit",
                "directDebit": {
                    "bsbNumber": bsbCompany,
                    "accountNumber": bankAccountNumberCompany,
                    "accountName": companyBank.bank_account_name
                }
            }
  var response = await userController.requestMonoovaApi(url, headers, params)

  if (response != null && response.status == "UnknownDirectDebitBsbNumber") {
      await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
      return {statusCode: 400, json: {success: false, result: null, message: 'The field "bsb_number" is invalid.', code: 116, errorCode: "REQUIRE_INVALID_BSB"}};
  }

  if (response == null || (response != null && response.status != "Ok")) {
      await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
      console.log(`[Monoova][Company: ${company.company_name}][Url: ${url}][Make Monoova Transaction] - Request failed. Message: ${response.statusDescription}. Params: ${params}`);
      return {statusCode: 400, json: {success: false, result: null, message: 'Cannot execute transaction at this moment. Please try later', code: 118, errorCode: "REQUIRE_CANNOT_TRANSACTION"}};
  }
  
  var newMonoovaTransaction = new MonoovaTransactionModel({
      is_monoova_live_mode: company.is_monoova_live_mode,
      transactionId: response.transactionId,
      credit: amountPay,
      receivables_account_name: companyBank.bank_account_name,
      receivables_account_number: bankAccountNumberCompany,
      receivables_account_bsb: bsbCompany,
      receivables_type: "CAPITAL_DIRECT_DEBIT_REPAYMENT",
      repayment_status: "WAITING",
      uniqueReference: response.callerUniqueReference
  })
  var monoovaTransaction = await newMonoovaTransaction.save()

  //Update pay deduction
  await PayDeduction.findOneAndUpdate({
                                          "_id": payDeduction._id
                                      }, {
                                          $set: {
                                            monoova_transaction_id: monoovaTransaction._id,
                                            transaction_id: response.transactionId
                                      }
                                  })
  //Update pay period
  await PayPeriod.findOneAndUpdate({
                                            "_id": payPeriod._id
                                    }, {
                                        $set: {
                                          repayment_status: "PROCESSING",
                                          deduction_repayment_type: company.deduction_repayment_type,
                                          repayment_pay_deduction_id: payDeduction._id,
                                          is_prevent_withdrawals: true
                                    }
                                })
  payPeriod.repayment_status = "PROCESSING"
  if (employers?.length > 0) {
    var emails = new Array()
    for (let i = 0; i < employers.length; i++) {
        const employer = employers[i];
        // if(emails.indexOf(employer.email) == -1){
        //     emails.push(employer.email)
        //     sendMailNotificationOfDD(employer.email, payRate, amountPay, bankAccountNumberCompany.slice(bankAccountNumberCompany.length - 4));
        // }
        if(employer.user != null && emails.indexOf(employer.user.email) == -1){
          emails.push(employer.user.email)
          sendMailNotificationOfDD(employer.user.email, payRate, amountPay, bankAccountNumberCompany.slice(bankAccountNumberCompany.length - 4));
        }   
    }
  }                              
  return {statusCode: 200, json: { success: true, result: payPeriod, message: 'Payment successfully.', code: 200}};                                   
  } else {
  return {statusCode: 400, json: {success: false, result: null, message: 'Bank Account haven\'t added in ABA-Bank File Setup yet.', code: 135, errorCode: "DEDUCTION_REQUIRE_BANK_ACCOUNT"}};
  }
}
module.exports.makeDirectDebitRepaymentMain = makeDirectDebitRepaymentMain;

exports.dishonoursDirectDebitCallback = async function (req, res, next) {
    //Sync data from Monoova's Webhook for Direct Debit payment
    if(req.body.TransactionReference != null){
        var companySplits = req.body.TransactionReference.split("@@@")
        if(companySplits.length == 2 && mongoose.Types.ObjectId.isValid(companySplits[0])){
            var payPeriodSplits = companySplits[1].split("***")
            if(payPeriodSplits.length == 2 && mongoose.Types.ObjectId.isValid(payPeriodSplits[0]) && mongoose.Types.ObjectId.isValid(payPeriodSplits[1])){
                var payDeductions = await PayDeduction.aggregate([
                                                            {
                                                                $match: { 
                                                                            _id: new mongoose.Types.ObjectId(payPeriodSplits[1]),
                                                                            pay_period_id: new mongoose.Types.ObjectId(payPeriodSplits[0]),
                                                                            company_id: new mongoose.Types.ObjectId(companySplits[0]),
                                                                        }
                                                            },
                                                            {
                                                                $lookup: {
                                                                    from: "monoova_transactions",
                                                                    localField: 'monoova_transaction_id',
                                                                    foreignField: '_id',
                                                                    as: 'monoova_transaction'
                                                                }
                                                            },
                                                            {
                                                                $unwind: "$monoova_transaction"
                                                            },
                                                            { 
                                                                $match: { 
                                                                            "monoova_transaction.receivables_type": "CAPITAL_DIRECT_DEBIT_REPAYMENT"
                                                                        }
                                                            }
                                                        ])
                if(payDeductions.length > 0){
                    await MonoovaTransactionModel.findOneAndUpdate({
                                                            "_id": payDeductions[0].monoova_transaction._id
                                                        }, {
                                                            $set: {
                                                                repayment_status: "DISHONOURS"
                                                            }
                                                        })
                    await PayPeriod.findOneAndUpdate({
                                                            "_id": payDeductions[0].pay_period_id
                                                        }, {
                                                            $set: {
                                                                repayment_status: "DISHONOURS"
                                                            }
                                                        })
                      getDataMailNotificationOfPayment(payDeductions[0].pay_period_id, false);                                    
                }
            }
        }

        if(configModel.PORT != "4000"){
            //Need to push this transaction to Live/Test
            let liveUrl = "https://api.cashd.com.au/api/timesheets/dishonoursDirectDebitCallback"
            let testUrl = "https://test.api.cashd.com.au/api/timesheets/dishonoursDirectDebitCallback"
            var liveDDCallback = new Promise((resolve, reject) => {
                                                      request({url: liveUrl, method: 'POST', headers: {"Accept" : "application/json"}, json: req.body}, function (error, res, body) {
                                                      });
                                                    });
            var testDDCallback = new Promise((resolve, reject) => {
                                                        request({url: testUrl, method: 'POST', headers: {"Accept" : "application/json"}, json: req.body}, function (error, res, body) {     
                                                        });
                                                      }) 
            await Promise.all([liveDDCallback, testDDCallback])                                                                                  
        }
    }

    return res.json({
        success: true,
        result: null,
        message: 'Save successfully.',
        code: 200
    });
}

exports.updateCompanyIdOfPayDeduction = async function (req, res, next) {
    //Free api
    var payDeductions = await PayDeduction.find({staff_id: {$ne: null}})
    for(var i = 0; i < payDeductions.length; i++){
        var staff = await StaffModel.findOne({_id: payDeductions[i].staff_id})
        if(staff != null){
              await PayDeduction.findOneAndUpdate({
                        "_id": payDeductions[i]._id
                      }, {
                        $set: {
                          company_id: staff.company_id
                        }
              })
        }
    }
    return res.json({
      success: true,
      result: null,
      message: 'Done.',
      code: 200,
      errorCode: "DONE"
  });
}

exports.validateBankAccount = async function (req, res, next) {
    if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "DEDUCTION_REQUIRE_STAFF_ID"});
    }
    
    var staffId = new mongoose.Types.ObjectId(req.body.staff_id)
    var staff = await StaffModel.findOne({_id: staffId});
    var company = await CompanyModel.findOne({_id: staff.company_id});
    var systemObj = await SystemModel.findOne({_id: company.system_id})

    var bsbNumber = "";
    var accountNumber = "";
    var accountName = "";
    var bankAccount = null
    if(staff != null && staff.is_sent_small_transactions){
      return res.status(400).json({success: false, result: null, message: 'These transactions were previously sent.', code: 111, errorCode: "SMALL_TRANSACTION_SENT_PREVIOUSLY"});
    }
    if(staff != null && staff.is_validated_bank_account){
        return res.status(400).json({success: false, result: null, message: 'This bank account is validated.', code: 119, errorCode: "BANK_ACCOUNT_IS_VALIDATED"});
    }
    if (systemObj != null && (systemObj.code == "KEYPAY" || systemObj.code == "XERO" || systemObj.code == "RECKON")) {
        if (staff.bank_account_id != null) {
            bankAccount = await bankInforModel.findOne({
                                      _id: staff.bank_account_id
                              })
            if (bankAccount != null) {
                accountName = bankAccount.bank_account_name
                if (staff.is_bank_account_encrypted != null && staff.is_bank_account_encrypted) {
                    bsbNumber = await CommonController.decryption(staff.encryption_key, bankAccount.bank_bsb_number_encryption)
                    accountNumber = await CommonController.decryption(staff.encryption_key, bankAccount.bank_account_number_encryption)
                } else {
                    bsbNumber = bankAccount.bank_bsb_number
                    accountNumber = bankAccount.bank_account_number
                }
            } else {
               return res.status(400).json({success: false, result: null, message: 'Bank account does not exist.', code: 120, errorCode: "BANK_ACCOUNT_NOT_EXITS"});
            }
        } else {
           return res.status(400).json({success: false, result: null, message: 'Bank account does not exist.', code: 120, errorCode: "BANK_ACCOUNT_NOT_EXITS"});
        }
    } else {
        accountName = staff.bank_account_name
        if (staff.is_bank_account_encrypted != null && staff.is_bank_account_encrypted) {
            bsbNumber = await CommonController.decryption(staff.encryption_key, staff.bank_bsb_number_encryption)
            accountNumber = await CommonController.decryption(staff.encryption_key, staff.bank_account_number_encryption)
        } else if(staff.bank_account_number != null){
            bsbNumber = staff.bank_bsb_number
            accountNumber = staff.bank_account_number
        } else {
           return res.status(400).json({success: false, result: null, message: 'Bank account does not exist.', code: 120, errorCode: "BANK_ACCOUNT_NOT_EXITS"});
        }
    }

    // //Check Lender
    // var lendeLinks = await LenderLinkCompanyModel.aggregate([
    //     {
    //         $match: {
    //             "company_id": company._id,
    //             "is_active": true
    //         }
    //     },
    //     {
    //         $lookup: {
    //             from: "lenders",
    //             localField: 'lender_id',
    //             foreignField: '_id',
    //             as: 'lender'
    //         }
    //     },
    //     {
    //         $unwind: "$lender"
    //     }
    // ]);

    // if(lendeLinks.length == 0){
    //     return res.status(400).json({success: false, result: null, message: 'Lender haven\'t added yet.', code: 400, errorCode: "DEDUCTION_REQUIRE_LENDER"});
    // }
    // var lender = lendeLinks[0].lender
    // if(lender.monoova_account_type == "CASHD"){
    //     if(lender.funding_type == "SELF_FINANCED" || lender.funding_type == "EXTERNAL_FINANCED"){
    //         // Check balance
    //         var amountLenderModel = await LenderFinancialModel.aggregate([{ 
    //                                 $match: {
    //                                         lender_id: lender._id
    //                                 }},
    //                                 { $group: { _id : null, sum : { $sum: "$amount" } } }]);

    //         var amountDeductionModel = await Deduction.aggregate([
    //               {
    //                 $match: {
    //                     "company_id": company._id
    //                 }
    //               },
    //               {
    //                   $lookup: {
    //                       from: "pay_deductions",
    //                       localField: '_id',
    //                       foreignField: 'deduction_id',
    //                       as: 'pay_deduction'
    //                   }
    //               },
    //               {
    //                   $unwind: "$pay_deduction"
    //               },
    //               {
    //                   $match: {
    //                     "pay_deduction.lender_id": lender._id
    //                   }
    //               },
    //               { $group: { _id : null, sum : { $sum: "$total_deduction" } } }
    //             ])
    //         var amountLender = 0
    //         var amountDeduction = 0          
    //         if(amountLenderModel.length > 0){
    //             amountLender = amountLenderModel[0].sum
    //         }   
    //         if(amountDeductionModel.length > 0){
    //             amountDeduction = amountDeductionModel[0].sum
    //         }    
    //         // 0.15 + 0.35 + (0.88 X 2) ~ $3
    //         if(3 + amountDeduction > amountLender){
    //             return res.status(400).json({success: false, result: null, message: 'Bank account does not have enough money to make payment.', code: 400, errorCode: "DEDUCTION_NOT_ENOUGH_MONEY"});
    //         }          
    //     }
    // }

    var monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_TEST
    var params = {}
    // var lenderPay = lender
    // if(lender.parent_id != null){
    //     lenderPay = await LenderModel.findOne({_id: lender.parent_id})
    // }
    // var setting = await SettingsModel.findOne({}) 
    var monoovaApiKey = null
    var monoovaApiDomain = null

    //======================Make payment $0.15 to validate bank account ======================================
    var newPayDeduction = new PayDeduction({
          staff_id: staff._id,
          pdid: 0,
          is_monoova_live_mode: company.is_monoova_live_mode,//lender_id: lender._id,
          is_validate_small_transaction: true,
          date: new Date()
    });
    var payDeduction = await newPayDeduction.save();
    if (company.is_monoova_live_mode != null && company.is_monoova_live_mode) {
        // if(lenderPay!= null && lenderPay.live_api_key != null){
            //Live mode with NPP
            monoovaApiKey = configModel.MONOOVA_API_KEY_LIVE //await CommonController.decryption(setting.encryption_key, lenderPay.live_api_key)
            monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_LIVE

            params = {
                "totalAmount": 0.15,
                "uniqueReference": company.id + "@@@" + staff.id + "***" + payDeduction.id,
                "disbursements": [{
                    "disbursementMethod": "NppCreditBankAccount",
                    "description": "CashD - " + company.company_name.replace(/[^a-zA-Z0-9]/g, ' ') + " company, " + staff.fullname.replace(/[^a-zA-Z0-9]/g, ' ') + " validates bank account with $0.15 on " + dateFormat(new Date(), "mm-dd-yyyy"),
                    "toNppCreditBankAccountDetails": {
                        "bsbNumber": bsbNumber,
                        "accountNumber": accountNumber,
                        "accountName": accountName
                    },
                    "amount": 0.15
                }]
            }
        // } else {
        //     await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
        //     return res.status(400).json({success: false, result: null, message: 'Lender is missing API key.', code: 400, errorCode: "DEDUCTION_LENDER_MISS_API_KEY"});
        // }
    } else {
        // if(lenderPay!= null && lenderPay.test_api_key != null){
            // Test Direct Mode
            monoovaApiKey = configModel.MONOOVA_API_KEY_TEST //await CommonController.decryption(setting.encryption_key, lenderPay.test_api_key)
            monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_TEST
            params = {
              "totalAmount": 0.15,
              "uniqueReference": company.id + "@@@" + staff.id + "***" + payDeduction.id,
              "disbursements": [{
                  "disbursementMethod": "directCredit",
                  "description": "CashD - " + company.company_name.replace(/[^a-zA-Z0-9]/g, ' ') + " company, " + staff.fullname.replace(/[^a-zA-Z0-9]/g, ' ') + " validates bank account with $0.15 on " + dateFormat(new Date(), "mm-dd-yyyy"),
                  "toDirectCreditDetails": {
                      "bsbNumber": bsbNumber,
                      "accountNumber": accountNumber,
                      "accountName": accountName
                  },
                  "amount": 0.15
              }]
            }
        // } else {
        //     await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
        //     return res.status(400).json({success: false, result: null, message: 'Lender is missing API key.', code: 400, errorCode: "DEDUCTION_LENDER_MISS_API_KEY"});
        // }
    }

    //Make transaction from bank via Monoova 
    var url = "https://" + monoovaApiDomain + "/financial/v2/transaction/execute"
    var headers = {
      "Content-Type": "application/json",
      "Authorization": monoovaApiKey
    }

    var response = await userController.requestMonoovaApi(url, headers, params)

    if (response != null && response.status != null && response.status == "FinancialValidateDisbursementDirectCreditDetailsAreInvalid") {
        console.log(`[Monoova][Company: ${company.company_name}][Url: ${url}][Make Transaction From Bank via Monoova] - Request failed. Message: ${response.statusDescription}. Params: ${params}`);
        await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
        if (response.statusDescription.indexOf("Field Name:'bsb'  Error Description") > -1) {
            return res.status(400).json({success: false, result: null, message: 'The field "bsb_number" is invalid.', code: 116, errorCode: "REQUIRE_INVALID_BSB"});
        }
        if (response.statusDescription.indexOf("Field Name:'accountNumber'  Error Description") > -1) {
            return res.status(400).json({success: false, result: null, message: 'The field "account_number" is invalid.', code: 117, errorCode: "REQUIRE_INVALID_ACCOUNT_NUMBER"});
        }
    }

    if (response == null || (response != null && response.status != "Ok")) {
        console.log("Monoova-Error: " + response.statusDescription)  
        await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
        var errorCodeNumber = 118
        var notificationError = null
        if(response.statusDescription != null){
            if(response.statusDescription.includes("toNppCreditBankAccountDetails is missing")){
              errorCodeNumber = 124
            } else if(response.statusDescription.includes("toNppCreditPayIdDetails is missing")){
              errorCodeNumber = 125
            } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have been Black Listed")){
              errorCodeNumber = 126
              notificationError = "Npp credit bank account details details have been Black Listed"
            } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have been blocked from transacting")){
              errorCodeNumber = 127
              notificationError = "Npp credit bank account details details have been blocked from transacting"
            } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails are invalid") || response.statusDescription.includes("toDirectCreditDetails The toDirectCredit details are invalid")){
              errorCodeNumber = 128
            } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have not been White Listed")){
              errorCodeNumber = 129
            } else if(response.statusDescription.includes("ToNppCreditPayIdDetails are invalid")){
              errorCodeNumber = 130
            } else if(response.statusDescription.includes("You do not have the permission to perform NPP Payments")){
              errorCodeNumber = 131
              notificationError = "You do not have the permission to perform NPP Payments. Please contact Monoova support team"
            } else if(response.statusDescription.includes("Transaction amount exceeds Npp Limit")){
              errorCodeNumber = 132
              notificationError = "Transaction amount exceeds Npp Limit"
            } else if(response.statusDescription.includes("Insufficient Cleared Funds available")){
              errorCodeNumber = 113
              notificationError = "Monoova account does not have sufficient funds"
            }
            if(notificationError != null){
              var alertNotifications = new AlertNotificationModel()
              alertNotifications.type = "WITHDRAW_ERROR"
              alertNotifications.type_name = "Withdrawal"
              alertNotifications.entity_name = company.company_name
              alertNotifications.from = "SYSTEM"
              alertNotifications.content = notificationError
              alertNotifications.created_date = new Date()
              await alertNotifications.save()
            }
            console.log(`[Monoova][Company: ${company.company_name}][Url: ${url}][Make Transaction From Bank via Monoova] - Request failed. Message: ${response.statusDescription}. Params: ${params}`);
        }
        return res.status(400).json({success: false, result: null, message: 'Cannot execute transaction at this moment. Please try later', code: errorCodeNumber, errorCode: "REQUIRE_CANNOT_TRANSACTION"});
    }

    var newDeduction = new Deduction({
                            company_id: company._id,
                            decode: 0,
                            code: 0,
                            name: staff.fullname,
                            type: 1,
                            amount: 0.15,
                            fee_amount: 0,
                            total_deduction: 0.15,
                            transaction_fee_type: "PERCENT",
                            transaction_fee_value: 0,
                            resource_from: "SERVER",
                            bank_bsb_number: bsbNumber,
                            bank_account_number: accountNumber,
                            bank_account_name: accountName //lender_id: lender._id
                        });
    var deduction = await newDeduction.save();

    //Update pay deduction
    await PayDeduction.findOneAndUpdate({
                                            "_id": payDeduction._id
                                        }, {
                                        $set: {
                                            deduction_id: deduction._id,
                                            transaction_id: response.transactionId
                                        }
                                  })


    //======================Make payment $0.35 to validate bank account ======================================         
    var newPayDeduction = new PayDeduction({
                              staff_id: staff._id,
                              pdid: 0,
                              is_monoova_live_mode: company.is_monoova_live_mode,
                              is_validate_small_transaction: true,//lender_id: lender._id,
                              date: new Date()
                          });
    var payDeduction = await newPayDeduction.save();

    var params = {}
    if (company.is_monoova_live_mode != null && company.is_monoova_live_mode) {
      //Live mode with NPP
      params = {
        "totalAmount": 0.35,
        "uniqueReference": company.id + "@@@" + staff.id + "***" + payDeduction.id,
        "disbursements": [{
            "disbursementMethod": "NppCreditBankAccount",
            "description": "CashD - " + company.company_name.replace(/[^a-zA-Z0-9]/g, ' ') + " company, " + staff.fullname.replace(/[^a-zA-Z0-9]/g, ' ') + "  validates bank account with $0.35 on " + dateFormat(new Date(), "mm-dd-yyyy"),
            "toNppCreditBankAccountDetails": {
                "bsbNumber": bsbNumber,
                "accountNumber": accountNumber,
                "accountName": accountName
            },
            "amount": 0.35
        }]
      }
    } else {
      // Test Direct Mode
      params = {
        "totalAmount": 0.35,
        "uniqueReference": company.id + "@@@" + staff.id + "***" + payDeduction.id,
        "disbursements": [{
            "disbursementMethod": "directCredit",
            "description": "CashD - " + company.company_name.replace(/[^a-zA-Z0-9]/g, ' ') + " company, " + staff.fullname.replace(/[^a-zA-Z0-9]/g, ' ') + " validates bank account with $0.35 on " + dateFormat(new Date(), "mm-dd-yyyy"),
            "toDirectCreditDetails": {
                "bsbNumber": bsbNumber,
                "accountNumber": accountNumber,
                "accountName": accountName
            },
            "amount": 0.35
        }]
      }
    }

    //Make transaction from bank via Monoova 
    var url = "https://" + monoovaApiKey + ":@" + monoovaApiDomain + "/financial/v2/transaction/execute"
    var headers = {
      "Content-Type": "application/json"
    }

    var response = await userController.requestMonoovaApi(url, headers, params)

    if (response != null && response.status != null && response.status == "FinancialValidateDisbursementDirectCreditDetailsAreInvalid") {
      console.log(`[Monoova][Company: ${company.company_name}][Url: ${url}][Make Transaction From Bank via Monoova] - Request failed. Message: ${response.statusDescription}. Params: ${params}`);
        await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
        if (response.statusDescription.indexOf("Field Name:'bsb'  Error Description") > -1) {
            return res.status(400).json({success: false, result: null, message: 'The field "bsb_number" is invalid.', code: 116, errorCode: "REQUIRE_INVALID_BSB"});
        }
        if (response.statusDescription.indexOf("Field Name:'accountNumber'  Error Description") > -1) {
            return res.status(400).json({success: false, result: null, message: 'The field "account_number" is invalid.', code: 117, errorCode: "REQUIRE_INVALID_ACCOUNT_NUMBER"});
        }
    }

    if (response == null || (response != null && response.status != "Ok")) {
        console.log("Monoova-Error: " + response.statusDescription)
        await PayDeduction.findByIdAndDelete({_id: payDeduction._id});
        var errorCodeNumber = 118
        var notificationError = null
        if(response.statusDescription != null){
            if(response.statusDescription.includes("toNppCreditBankAccountDetails is missing")){
              errorCodeNumber = 124
            } else if(response.statusDescription.includes("toNppCreditPayIdDetails is missing")){
              errorCodeNumber = 125
            } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have been Black Listed")){
              errorCodeNumber = 126
              notificationError = "Npp credit bank account details details have been Black Listed"
            } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have been blocked from transacting")){
              errorCodeNumber = 127
              notificationError = "Npp credit bank account details details have been blocked from transacting"
            } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails are invalid") || response.statusDescription.includes("toDirectCreditDetails The toDirectCredit details are invalid")){
              errorCodeNumber = 128
            } else if(response.statusDescription.includes("ToNppCreditBankAccountDetails details have not been White Listed")){
              errorCodeNumber = 129
            } else if(response.statusDescription.includes("ToNppCreditPayIdDetails are invalid")){
              errorCodeNumber = 130
            } else if(response.statusDescription.includes("You do not have the permission to perform NPP Payments")){
              errorCodeNumber = 131
              notificationError = "You do not have the permission to perform NPP Payments. Please contact Monoova support team"
            } else if(response.statusDescription.includes("Transaction amount exceeds Npp Limit")){
              errorCodeNumber = 132
              notificationError = "Transaction amount exceeds Npp Limit"
            } else if(response.statusDescription.includes("Insufficient Cleared Funds available")){
              errorCodeNumber = 113
              notificationError = "Monoova account does not have sufficient funds"
            }
            if(notificationError != null){
              var alertNotifications = new AlertNotificationModel()
              alertNotifications.type = "WITHDRAW_ERROR"
              alertNotifications.type_name = "Withdrawal"
              alertNotifications.entity_name = company.company_name
              alertNotifications.from = "SYSTEM"
              alertNotifications.content = notificationError
              alertNotifications.created_date = new Date()
              await alertNotifications.save()
            }
            console.log(`[Monoova][Company: ${company.company_name}][Url: ${url}][Make Transaction From Bank via Monoova] - Request failed. Message: ${response.statusDescription}. Params: ${params}`);
        }
        return res.status(400).json({success: false, result: null, message: 'Cannot execute transaction at this moment. Please try later', code: errorCodeNumber, errorCode: "REQUIRE_CANNOT_TRANSACTION"});
    }

    var newDeduction = new Deduction({
                            company_id: company._id,
                            decode: 0,
                            code: 0,
                            name: staff.fullname,
                            type: 1,
                            amount: 0.35,
                            fee_amount: 0,
                            total_deduction: 0.35,
                            transaction_fee_type: "PERCENT",
                            transaction_fee_value: 0,
                            resource_from: "SERVER",
                            bank_bsb_number: bsbNumber,
                            bank_account_number: accountNumber,
                            bank_account_name: accountName//lender_id: lender._id
                        });
    var deduction = await newDeduction.save();

    //Update pay deduction
    await PayDeduction.findOneAndUpdate({
                                            "_id": payDeduction._id
                                        }, {
                                        $set: {
                                            deduction_id: deduction._id,
                                            transaction_id: response.transactionId
                                        }
                                  })
    
    if(systemObj.code == "KEYPAY" || systemObj.code == "XERO" || systemObj.code == "RECKON"){
        if(bankAccount != null){
            await bankInforModel.findOneAndUpdate({
                                        "_id": bankAccount._id
                                    },{
                                    $set: {
                                        validate_transaction_date: new Date()
                                    }
                                })
            await StaffModel.findOneAndUpdate({
                                    "_id": staff._id
                                },{
                                $set: {
                                    is_sent_small_transactions: true
                                }
                        })                    
        }
    } else {
        await StaffModel.findOneAndUpdate({
                                    "_id": staff._id
                                },{
                                $set: {
                                    validate_transaction_date: new Date(),
                                    is_sent_small_transactions: true
                                }
                        })
    }                             
    return res.json({
        success: true,
        result: null,
        message: 'Payment successfully.',
        code: 200,
        errorCode: "PAYMENT_SUCCESFULLY"
    });
}

exports.submitValidateBankAccount = async function (req, res, next) {
    if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "DEDUCTION_REQUIRE_STAFF_ID"});
    }
    if(!req.body.validate_transaction_first_payment){
        return res.status(400).json({success: false, result: null, message: 'The field "validate_transaction_first_payment" is required.', code: 400, errorCode: "REQUIRE_FIRST_PAYMENT"});
    }
    if(!req.body.validate_transaction_second_payment){
      return res.status(400).json({success: false, result: null, message: 'The field "validate_transaction_second_payment" is required.', code: 400, errorCode: "REQUIRE_SECOND_PAYMENT"});
    }
    
    var staffId = new mongoose.Types.ObjectId(req.body.staff_id)
    var staff = await StaffModel.findOne({_id: staffId});
    var company = await CompanyModel.findOne({_id: staff.company_id});
    var systemObj = await SystemModel.findOne({_id: company.system_id})
    if(systemObj.code == "KEYPAY" || systemObj.code == "XERO" || systemObj.code == "RECKON"){
        if (staff.bank_account_id != null) {
            var bankAccount = await bankInforModel.findOne({
                                      _id: staff.bank_account_id
                              })
            if (bankAccount != null) {
                await bankInforModel.findOneAndUpdate({
                                            "_id": bankAccount._id
                                        },{
                                        $set: {
                                          is_validated_bank_account: true,
                                          validate_transaction_first_payment: req.body.validate_transaction_first_payment,
                                          validate_transaction_second_payment: req.body.validate_transaction_second_payment
                                        }
                                  })
                await StaffModel.findOneAndUpdate({
                                    "_id": staff._id
                                },{
                                $set: {
                                    is_validated_bank_account: true
                                }
                        })                  
            }
        }
    } else {
        await StaffModel.findOneAndUpdate({
                                    "_id": staff._id
                                },{
                                $set: {
                                    is_validated_bank_account: true,
                                    validate_transaction_first_payment: req.body.validate_transaction_first_payment,
                                    validate_transaction_second_payment: req.body.validate_transaction_second_payment
                                }
                        })
    }

    return res.json({success: true, result: null, message: 'Payment successfully.', code: 200, errorCode: "PAYMENT_SUCCESFULLY"});
}

exports.getDeductions = async function (req, res, next) {
  var staffId = null;
  if (req.query.staff_id) {
    staffId = new mongoose.Types.ObjectId(req.query.staff_id)
  } else {
    var staff = await StaffModel.findOne({
      user_id: req.user_id
    });
    if (staff != null) {
      staffId = staff._id;
    }
  }

  var page = 0,
    pageSize = 1000;
  if (req.query.page != null && req.query.pageSize != null) {
    page = parseInt(req.query.page);
    pageSize = parseInt(req.query.pageSize);
  }

  const queries = [
                    {$match: {
                        "staff_id": new mongoose.Types.ObjectId(staffId),
                        "is_validate_small_transaction": null
                        } 
                    },
                      {$lookup:
                          {
                            from: "deductions",
                            let : { "deduction_id": "$deduction_id"},
                            pipeline: [
                                            {
                                              "$match": {
                                                "$expr": {
                                                  "$eq": ["$_id", "$$deduction_id"]
                                                }
                                              }
                                            }
                                      ],
                            as: 'deduction'
                          }
                      },
                    {$unwind : "$deduction"}
                ];             

  const payDeductions = await PayDeduction.aggregate([
                              ...queries,  
                              {
                                $sort: {
                                  'date': -1
                                }
                              },
                              {
                                $skip: page * pageSize
                              },
                              {
                                $limit: pageSize
                              }
                    ])

  const deductions = new Array()
  if(payDeductions.length > 0){
      for(let i = 0; i < payDeductions.length; i++){
          let deduction = payDeductions[i].deduction;
          delete payDeductions[i].deduction;
          deduction['pay_deductions'] = payDeductions[i]
          
          deductions.push(deduction)
      }
  }
                    
  let totalCount = 0;
  if (page == 0) {
    const count = await PayDeduction.aggregate([
                          ...queries,
                          {
                            $group: {
                              _id: null,
                              count: {
                                $sum: 1
                              }
                            }
                          }
                        ])
    if (count != null && count.length > 0) {
      totalCount = count[0].count;
    }
  }
  return res.json({
    success: true,
    totalCount: totalCount,
    result: deductions,
    message: 'Get deductions successfully.',
    code: 200,
    errorCode: "GET_DEDUCTIONS_SUCCESFULLY"
  });
}


exports.getAllDeductions = async function (req, res, next) {
  var companyCondition = {};
  let matchMode = {};
  let payDeductionsCondition = {
    from: "pay_deductions",
    localField: '_id',
    foreignField: 'deduction_id',
    as: 'pay_deductions'
  };

  if (req.query.company_id != null && req.query.company_id != "") {
    companyCondition = {
      "company_id": new mongoose.Types.ObjectId(req.query.company_id)
    }
  }

  if (req.query.startDate != "" && req.query.endDate != "") {
    let startDate = new Date(req.query.startDate);
    let endDate = new Date(req.query.endDate).setHours(23,59,59,999);
    payDeductionsCondition = {
              from: "pay_deductions",
              let: {"deduction_id": "$_id"},
              pipeline: [
                            { "$match": {"$expr": {"$and": [{
                                "$eq": ["$deduction_id", "$$deduction_id"]
                              },
                              {
                                "$gte": ["$date", startDate]
                              },
                              {
                                "$lte": ["$date", new Date(endDate)]
                              }
                            ]}}}
                  ],
              as: 'pay_deductions'
      };
  };

  if (req.query.pay_periods_id != null && req.query.pay_periods_id != "") {
    payDeductionsCondition = {
              from: "pay_deductions",
              let: {"deduction_id": "$_id"},
              pipeline: [
                            { "$match": {"$expr": {"$and": [{
                                "$eq": ["$deduction_id", "$$deduction_id"]
                              },
                              {
                                "$eq": ["$pay_period_id", new mongoose.Types.ObjectId(req.query.pay_periods_id)]
                              }
                            ]}}}
                  ],
              as: 'pay_deductions'
      };
  }

  if (req.query.mode == 1) {
      if(req.query.is_monoova_live_mode != null && req.query.is_monoova_live_mode != ""){
          matchMode = {'pay_deductions.is_write_back_system': 1, 'pay_deductions.is_monoova_live_mode': (req.query.is_monoova_live_mode == 'true')};
      } else {
          matchMode = {'pay_deductions.is_write_back_system': 1};
      }
  } else {
      if(req.query.is_monoova_live_mode != null && req.query.is_monoova_live_mode != ""){
          matchMode = {'pay_deductions.is_monoova_live_mode': (req.query.is_monoova_live_mode == 'true')};
      }
  }

  var page = 0,
    pageSize = 100;
  if (req.query.page && req.query.pageSize) {
    page = parseInt(req.query.page);
    pageSize = parseInt(req.query.pageSize);
  }

  var deductionCount = await Deduction.aggregate([{
      $match: {
        ...companyCondition,
        deduction_type: {$in: ['WITHDRAWAL', 'BILL', null]}
      }
    },
    {
      $lookup: payDeductionsCondition
    },
    {
      $lookup: {
        from: "staffs",
        localField: 'pay_deductions.staff_id',
        foreignField: '_id',
        as: 'staff'
      }
    },
    {
      $lookup: {
        from: "companies",
        localField: 'company_id',
        foreignField: '_id',
        as: 'company'
      }
    },
    {
      $unwind: "$pay_deductions"
    },
    {
      $unwind: "$company"
    },
    {
      $unwind: "$staff"
    },
    {
      $sort: {
        'pay_deductions.date': -1
      }
    },
    {
      $match: matchMode
    }
  ]);
  let totalRun = 0;
  deductionCount.forEach(item => {
    totalRun = Number(totalRun.toFixed(2)) + Number(item.total_deduction);
  });
  var total = deductionCount.length;

  var deductions = await Deduction.aggregate([{
      $match: companyCondition
    },
    {
      $lookup: payDeductionsCondition
    },
    {
      $lookup: {
        from: "staffs",
        localField: 'pay_deductions.staff_id',
        foreignField: '_id',
        as: 'staff'
      }
    },
    {
      $lookup: {
        from: "companies",
        localField: 'company_id',
        foreignField: '_id',
        as: 'company'
      }
    },
    {
      $unwind: "$pay_deductions"
    },
    {
      $unwind: "$company"
    },
    {
      $unwind: "$staff"
    },
    {
      $sort: {
        'pay_deductions.date': -1
      }
    },
    {
      $match: matchMode
    },
    {
      $skip: page * pageSize
    },
    {
      $limit: pageSize
    }
  ])
  return res.json({
    success: true,
    result: req.query.isAll == 1 ? deductionCount : deductions,
    totalItem: total,
    totalRun,
    totalPage: Math.ceil(total / pageSize),
    message: 'Get deductions successfully.',
    code: 200,
    errorCode: "GET_DEDUCTIONS_SUCCESFULLY"
  });
}

exports.getDocumentsFromDeduction = async function (req, res, next) {
  var companyCondition = {}
  if (req.query.company_id) {
    companyCondition = {
      "company._id": new mongoose.Types.ObjectId(req.query.company_id)
    }
  }
  var page = 0,
    pageSize = 1000;
  if (req.query.page && req.query.pageSize) {
    page = parseInt(req.query.page);
    pageSize = parseInt(req.query.pageSize);
  }
  var deductions = await Deduction.aggregate([{
      $lookup: {
        from: "pay_deductions",
        localField: '_id',
        foreignField: 'deduction_id',
        as: 'pay_deductions'
      }
    },
    {
      $match: {
        "pay_deductions.aba_link": {
          $ne: null
        }
      }
    },
    {
      $lookup: {
        from: "staffs",
        localField: 'pay_deductions.staff_id',
        foreignField: '_id',
        as: 'staff'
      }
    },
    {
      $lookup: {
        from: "companies",
        localField: 'company_id',
        foreignField: '_id',
        as: 'company'
      }
    },
    {
      $match: companyCondition
    },
    {
      $unwind: "$pay_deductions"
    },
    {
      $unwind: "$company"
    },
    {
      $unwind: "$staff"
    },
    {
      $sort: {
        'pay_deductions.date': -1
      }
    },
    {
      $skip: page * pageSize
    },
    {
      $limit: pageSize
    }
  ])
  return res.json({
    success: true,
    result: deductions,
    message: 'Get deductions successfully.',
    code: 200,
    errorCode: "GET_DEDUCTIONS_SUCCESFULLY"
  });
}

async function sendReceiptEmail(fullname, emails, amount, fee, date, bankNumber = null, billerName = null, billerCode = null, billerReferenceCode = null){

    var feeFixed = fee.toFixed(2)
    
    var total = parseFloat(amount) + parseFloat(feeFixed)

    var subject = 'Transaction Confirmation'
    var body = `                <tr>
    <td align="center" valign="top">
      <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
        style="max-width: 600px; padding: 20px 50px 30px 50px;" width="100%">
        <tbody>
          <tr>
            <td>
              <p><strong>Dear ${fullname}</strong>,</p>
              <hr>`;
      if(billerCode != null && billerCode.length > 0 && billerReferenceCode != null){
        body += `<p>A payment has been made from CashD to your bill.</p>`;
      } else {
        body += `<p>A payment has been made from CashD to your nominated bank account.</p>`;
      }
      body += `<p><strong>Payment details:</strong></p>
              <p>Payee: <strong>${fullname}</strong></p>`;
      if(billerCode != null && billerCode.length > 0  && billerReferenceCode != null){
        body += `<p>Biller Name: <strong>${billerName}</strong></p>
        <p>Biller Code: <strong>${billerCode}</strong></p>
        <p>Biller Reference Code: <strong>${billerReferenceCode}</strong></p>`;
        body += `<p>Amount paid: <strong>$${amount}</strong></p>`;
      } else {
        body += `<p>Account number: <strong>${bankNumber}</strong></p>`;
        body += `<p>Amount Transferred: <strong>$${amount}</strong></p>`;
      }
      
      if(billerCode != null && billerCode.length > 0 && billerReferenceCode != null){

      } else {
        body += `<p>Transfer Fee: <strong>$${feeFixed}</strong></p>
        <p>Amount deducted from Payroll: <strong>$${total}</strong></p>`;
      }
      body += `<p>Date: <strong>${date}</strong></p>
      <p>Status: Funds sent successfully.</p>
      <p style="margin-top: 30px; font-size: 14px;">If this payment wasn\'t requested by you, please email us on <a
          href="mailto:support@cashd.com.au">support@cashd.com.au</a>.</p>
      <hr>
      <p>Thank you for using CashD,</p>
      <p><strong>The CashD Team.</strong></p>
    </td>
  </tr>
  </tbody>
  </table>
  </td>
  </tr>`;

    await userController.sendSmtpEmail(emails, subject, body)
}

exports.sendReceiptMail = async function (req, res, next) {
  if (!req.body.emails_list) {
      return res.status(400).json({
        success: false,
        result: null,
        message: 'The field "emails_list" is required.',
        code: 400,
        errorCode: "REQUIRE_EMAILS_LIST"
      });
  }
  if (!req.body.fullname) {
      return res.status(400).json({
        success: false,
        result: null,
        message: 'The field "fullname" is required.',
        code: 400,
        errorCode: "REQUIRE_FULLNAME"
      });
  }
  if (!req.body.bank_number) {
      return res.status(400).json({
        success: false,
        result: null,
        message: 'The field "bank_number" is required.',
        code: 400,
        errorCode: "REQUIRE_BANK_NUMBER"
      });
  }
  if (!req.body.amount) {
      return res.status(400).json({
        success: false,
        result: null,
        message: 'The field "amount" is required.',
        code: 400,
        errorCode: "REQUIRE_AMOUNT"
      });
  }
  // if(!req.body.fee){
  //     return res.status(400).json({success: false, result: null, message: 'The field "fee" is required.', code: 400, errorCode: "REQUIRE_FEE"});
  // }
  if (!req.body.date) {
      return res.status(400).json({
        success: false,
        result: null,
        message: 'The field "date" is required.',
        code: 400,
        errorCode: "REQUIRE_DATE"
      });
  }
  /*
  var fee = parseFloat(req.body.fee);

  var feeFixed = fee.toFixed(2)
  
  var total = parseFloat(req.body.amount) + parseFloat(feeFixed)

  var emails = new Array();
  for (var key in req.body.emails_list) {
      if (req.body.emails_list.hasOwnProperty(key)) {
          emails.push(req.body.emails_list[key]);
      }
  }
  var subject = 'Transaction Confirmation'
  var body = `                <tr>
  <td align="center" valign="top">
    <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
      style="max-width: 600px; padding: 20px 50px 30px 50px;" width="100%">
      <tbody>
        <tr>
          <td>
            <p><strong>Dear ${req.body.fullname}</strong>,</p>
            <hr>`;
    if(req.body.biller_code != null && req.body.biller_code.length > 0 && req.body.biller_reference_code != null){
      body += `<p>A payment has been made from CashD to your bill.</p>`;
    } else {
      body += `<p>A payment has been made from CashD to your nominated bank account.</p>`;
    }
    body += `<p><strong>Payment details:</strong></p>
            <p>Payee: <strong>${req.body.fullname}</strong></p>`;
    if(req.body.biller_code != null && req.body.biller_code.length > 0  && req.body.biller_reference_code != null){
      body += `<p>Biller Name: <strong>${req.body.biller_name}</strong></p>
      <p>Biller Code: <strong>${req.body.biller_code}</strong></p>
      <p>Biller Reference Code: <strong>${req.body.biller_reference_code}</strong></p>`;
      body += `<p>Amount paid: <strong>$${req.body.amount}</strong></p>`;
    } else {
      body += `<p>Account number: <strong>${req.body.bank_number}</strong></p>`;
      body += `<p>Amount Transferred: <strong>$${req.body.amount}</strong></p>`;
    }
    
    if(req.body.biller_code != null && req.body.biller_code.length > 0 && req.body.biller_reference_code != null){

    } else {
      body += `<p>Transfer Fee: <strong>$${feeFixed}</strong></p>
      <p>Amount deducted from Payroll: <strong>$${total}</strong></p>`;
    }
    body += `<p>Date: <strong>${req.body.date}</strong></p>
    <p>Status: Funds sent successfully.</p>
    <p style="margin-top: 30px; font-size: 14px;">If this payment wasn\'t requested by you, please email us on <a
        href="mailto:support@cashd.com.au">support@cashd.com.au</a>.</p>
    <hr>
    <p>Thank you for using CashD,</p>
    <p><strong>The CashD Team.</strong></p>
  </td>
</tr>
</tbody>
</table>
</td>
</tr>`;

  await userController.sendSmtpEmail(emails, subject, body)

  // const sgMail = require('@sendgrid/mail');
  // sgMail.setApiKey(configModel.APIKEY_SENDGRID);
  // const msg = {
  //   to: emails,
  //   from: configModel.FROM_EMAIL_SENDGRID,
  //   subject: 'Welcome to CashD' ,
  //   html: 'Dear '+'<strong>'+ req.body.fullname +'</strong>' + ',' +'<hr>'+
  //         'A payment has been made from CashD to your nominated bank account.<br><br>' + 

  //         '<strong>Payment details:</strong>' + '<br>' +
  //         'Payee: <strong>' + req.body.fullname + '</strong><br>' +
  //         'BSB and account number: <strong>' + req.body.bank_number + '</strong><br>' +
  //         'The Amount Transferred: <strong>$' + req.body.amount + '</strong><br>' +
  //         'The Transfer Fee: <strong>$' + req.body.fee + '</strong><br>' +
  //         'The amount deducted from Payroll: <strong>$' + total + '</strong><br><br>' +

  //         'Date: <strong>' + req.body.date + '</strong><br>' +
  //         'Status: Funds sent successfully.' + '<br><br>' +
  //         'If this payment wasn\'t requested by you, please email us on support@cashd.com.au.' + 
  //         '<hr>'+
  //         'Thank you for using CashD,<br>' + 
  //         '<strong>The CashD Team.</strong><br>'
  // };
  // sgMail.send(msg);
  */
  return res.json({
    success: true,
    result: null,
    message: 'Sent mail successfully.',
    code: 200
  })
}


exports.createABAForDeduction = async function (req, res) {
  if (!req.body.deduction_id) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "deduction_id" is required.',
      code: 400,
      errorCode: "REQUIRE_DEDUCTION_ID"
    });
  }
  if (!req.body.pay_deduction_id) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "pay_deduction_id" is required.',
      code: 400,
      errorCode: "REQUIRE_PAY_DEDUCTION_ID"
    });
  }
  if (!req.body.staff_id) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'The field "staff_id" is required.',
      code: 400,
      errorCode: "REQUIRE_STAFF_ID"
    });
  }

  var queryStaff = Staff.findOne({
    "_id": new mongoose.Types.ObjectId(req.body.staff_id)
  })
  var queyrDeductions = Deduction.aggregate([{
      $lookup: {
        from: "pay_deductions",
        localField: '_id',
        foreignField: 'deduction_id',
        as: 'pay_deductions'
      }
    },
    {
      $unwind: "$pay_deductions"
    },
    {
      $match: {
        "_id": new mongoose.Types.ObjectId(req.body.deduction_id),
        "pay_deductions._id": new mongoose.Types.ObjectId(req.body.pay_deduction_id)
      }
    }
  ])
  var queryBankCashDObject = bankInforModel.findOne({
    "is_cashd_admin": 1
  })

  const [staffObject, deductions, bankCashDObject] = await Promise.all([queryStaff, queyrDeductions, queryBankCashDObject]);
  var today = new Date();
  var todayString = dateFormat(today, "ddmmyy")
  if (staffObject != null && staffObject.bank_account_number != null && bankCashDObject != null && bankCashDObject.bank_account_number != null && deductions.length > 0) {
    deductionObject = deductions[0];
    var contentOfHeader01 = [];
    contentOfHeader01.push(0);
    contentOfHeader01.push(1);
    contentOfHeader01.push(bankCashDObject.bank_name); //pemitterInfor.name_of_user_bank
    contentOfHeader01.push(bankCashDObject.bank_user_id); //pemitterInfor.name_of_supplying_file
    contentOfHeader01.push(bankCashDObject.bank_apca_id); //pemitterInfor.apca_number
    contentOfHeader01.push(bankCashDObject.bank_description); //pemitterInfor.description
    contentOfHeader01.push(todayString); //pemitterInfor.date_processed
    contentOfHeader01.push("");
    contentOfHeader01.push("");
    contentOfHeader01.push("");
    contentOfHeader01.push("");
    contentOfHeader01.push("");

    var contentItemArrays = [];
    var content = [];
    content.push(1);
    var staffBSB = staffObject.bank_bsb_number
    if (!staffObject.bank_bsb_number.includes('-') && staffObject.bank_bsb_number.length > 3) {
      staffBSB = staffObject.bank_bsb_number.slice(0, 3) + "-" + staffObject.bank_bsb_number.slice(3);
    }
    content.push(staffBSB); //item.bsb
    content.push(staffObject.bank_account_number); //item.account_number
    content.push("");
    content.push("13");
    //Need *100 by bank requirement
    content.push(deductionObject.amount * 100); //item.amount
    content.push("\"" + staffObject.bank_account_name + "\""); //item.title_of_account
    content.push("\"" + "LODGEMENT-TEST" + "\""); //item.lodgement_reference
    var cashDBSB = bankCashDObject.bank_bsb_number
    if (!bankCashDObject.bank_bsb_number.includes('-') && bankCashDObject.bank_bsb_number.length > 3) {
      cashDBSB = bankCashDObject.bank_bsb_number.slice(0, 3) + "-" + bankCashDObject.bank_bsb_number.slice(3);
    }
    content.push(cashDBSB); //pemitterInfor.trace_record
    content.push(bankCashDObject.bank_account_number); //pemitterInfor.account_number
    content.push("\"" + bankCashDObject.bank_company_name + "\""); //pemitterInfor.name_of_remitter
    content.push("0"); //item.amount_of_withholding_tax
    contentItemArrays.push(content)

    var contentArrays = await userController.createContentOfAbaFile(contentOfHeader01, contentItemArrays)
    var fileName = staffObject._id + '-' + Date.now() + ".csv";
    var csvPath = `/files/csv/` + fileName;
    let sharedFolderPath = path.resolve("./", configModel.PRIVATE_SHARED_FILES_URL)
    let writeStream = fs.createWriteStream(`${sharedFolderPath}${csvPath}`)
    for (var i = 0; i < contentArrays.length; i++) {
      writeStream.write(contentArrays[i].join(',') + '\n', () => {})
    }
    writeStream.end()
    writeStream.on('finish', async () => {
        //Convert CSV to ABA file
        var data = fs.readFileSync(`${sharedFolderPath}${csvPath}`, 'ascii');
        var fileResult = abaConverter.generateABAFile(data);
        if (fileResult.success) {
          const writeFile = promisify(fs.writeFile);
          var abaPath = `/files/aba/` + fileName.replace(/csv/g, 'aba');
          await writeFile(`${sharedFolderPath}${abaPath}`, fileResult.content);
          if (deductionObject.pay_deductions != null && deductionObject.pay_deductions.aba_link != null) {
            let currentABALink = `${sharedFolderPath}${deductionObject.pay_deductions.aba_link}`
            if (fs.existsSync(currentABALink)) {
              fs.unlinkSync(currentABALink);
            }
            let currentCSVLink = `${sharedFolderPath}${deductionObject.pay_deductions.csv_link}`
            if (fs.existsSync(currentCSVLink)) {
              fs.unlinkSync(currentCSVLink);
            }
          }
          //Update new links
          await PayDeduction.findOneAndUpdate({
            "_id": req.body.pay_deduction_id
          }, {
            $set: {
              aba_link: abaPath,
              csv_link: csvPath
            }
          })
          return res.json({
            success: true,
            result: {
              aba_link: abaPath,
              csv_link: csvPath
            },
            message: 'Created ABA successfully.',
            code: 200
          });
        } else {
          fs.unlinkSync(csvPath);
          return res.status(400).json({
            success: false,
            result: null,
            message: 'Cannot create ABA',
            errorArrays: fileResult.error,
            code: 400
          });
        }
      })
      .on('error', (err) => {
        fs.unlinkSync(csvPath);
        return res.status(400).json({
          success: false,
          result: null,
          message: 'Cannot create ABA',
          errorArrays: fileResult.error,
          code: 400
        });
      });
  } else {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'This employee is missing Bank information for creating ABA.',
      code: 400,
      errorCode: "MISSING_BANK_INFORMATION"
    });
  }
}

exports.requestDDRepaymentByApprove  = async (req, res) => {
  if(!req.body.pay_period_id){
    return res.status(400).json({success: false, result: null, message: 'The field "pay_period_id" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD_ID"});
  }

  if (!req.body.deduction_repayment_type) {
      return res.status(400).json({success: false, result: null, message: 'The field "deduction_repayment_type" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_REPAYMENT_TYPE"});
  }

  if (req.body.deduction_repayment_type === "DIRECT_DEBIT_BY_APPROVAL") {
    var conditions = {
      "_id" : new mongoose.Types.ObjectId(req.body.pay_period_id)
    }
    var payPeriods = await DeductionFileController.getPeriodDeductionFilesWith(conditions, 0, 1, null)
    var payPeriod = null
    var amount = 0
    if(payPeriods.length > 0){
      payPeriod = payPeriods[0]
      amount = Number((payPeriod.total_deductions_unsent + payPeriod.total_deductions_sent).toFixed(2))
    }
    if(amount > 0){
        const payPeriod = await PayPeriod.findOneAndUpdate({_id: req.body.pay_period_id}, {$set: {repayment_status: "REQUESTED", deduction_repayment_type: "DIRECT_DEBIT_BY_APPROVAL"}});
        
        let company =  await CompanyModel.findOne({_id: payPeriod.company_id})
        let companyBank = await DirectDebitModel.findOne({_id: company.direct_debit_form_id})
        if(companyBank == null){
            return res.status(400).json({success: false, result: null, message: 'Bank Account has not been added in Direct Debit Setup yet.', code: 135, errorCode: "DEDUCTION_REQUIRE_BANK_ACCOUNT_DD"});
        }
        if(companyBank.status !== "APPROVED"){
            return res.status(400).json({success: false, result: null, message: 'Direct Debit Form has not been approved by CashD admin yet', code: 135, errorCode: "DIRECT_DEBIT_FORM_NOT_APPROVED"});
        }

        const employers = await StaffModel.aggregate([
                                                        {
                                                          $match: {
                                                            company_id: payPeriod.company_id,
                                                            is_allow_login_other_system: 1,
                                                            is_active: 1
                                                          },
                                                        },
                                                        {
                                                          $lookup: {
                                                            from: "users",
                                                            localField: "user_id",
                                                            foreignField: "_id",
                                                            as: "user",
                                                          },
                                                        },
                                                        { $unwind: "$user" }
                                                    ]);
        if (employers?.length > 0) {
          let payRate = moment(payPeriod.start_date).format("DD/MM/YYYY") + " to " + moment(payPeriod.end_date).format("DD/MM/YYYY");
          var emails = new Array()
          for (let k = 0; k < employers.length; k++) {
              const employer = employers[k];
              // if(emails.indexOf(employer.email) == -1){
              //     emails.push(employer.email)
              //     let link = `${host}/approve/ngMDjhMcninh1Rv_${req.body.pay_period_id}_Sa8dC90CATyqDXjSDwzLDtr6uNDslYjL9XI_${employer._id}`;
              //     sendMailApprovalRequest(employer.email, payRate, amount, link);
              // }
              if(emails.indexOf(employer.user.email) == -1){
                  emails.push(employer.user.email)
                  let link = `${host}/approve/ngMDjhMcninh1Rv_${req.body.pay_period_id}_Sa8dC90CATyqDXjSDwzLDtr6uNDslYjL9XI_${employer._id}`;
                  sendMailApprovalRequest(employer.user.email, payRate, amount, link);
              }
          } 
        }
        return res.json({
          success: true,
          result: {repayment_status: "REQUESTED"},
          message: 'Payment successfully.',
          code: 200,
          errorCode: "PAYMENT_SUCCESFULLY"
        });                                        
    } else {
        return res.status(400).json({success: false, result: null, message: 'Cannot make transaction with amount $0', code: 135, errorCode: "DEDUCTION_CANNOT_MAKE_TRANSACTION_ZERO"});
    }
  }
  return res.json({
    success: false,
    result: null,
    message: 'Payment failed.',
    code: 200,
    errorCode: "PAYMENT_FAILED"
  });
}

exports.sendMailRepayment = async (req, res) => {
  let { payRate, amount, dueOfPayment, companyId, payPeriodId, dueOfPaymentString } = req.body;
  let payPeriod = await PayPeriod.findOne({_id: payPeriodId, is_send_mail_repayment: true});
  if (payPeriod) {
    return res.json({
      success: true,
      result: null,
      message: null,
      code: 200
    })
  } else {
    let company = await CompanyModel.findOne({_id: companyId});
    await PayPeriod.findOneAndUpdate({_id: payPeriodId}, {$set: {payment_due_date: dueOfPayment, is_send_mail_repayment: true, is_prevent_withdrawals: true}});
    let staffs = await Staff.find({company_id: companyId, is_allow_login_other_system: 1});
    if (company?.email_company) {
      sendEmailRepayment(payRate, amount, dueOfPaymentString, companyId, company.email_company);
    }
    if (staffs?.length > 0) {
      staffs.forEach(staff => {
        if (staff.email) {
          sendEmailRepayment(payRate, amount, dueOfPaymentString, companyId, staff.email);
        }
      });
    }
    return res.json({
      success: true,
      result: null,
      message: 'Sent mail successfully.',
      code: 200
    })
  }
}

async function sendEmailRepayment(payRate, amount, dueOfPayment, email) {
  var subject = 'Notice of Payroll deduction repayment';
  var body = `<tr>
  <td align="center" valign="top">
      <table align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width:600px; padding: 30px 50px 30px 50px;" width="100%">
          <tbody>
              <tr>
                <td>
                  <p style="text-align: center; color: #2e92f7; font-size: 24px;">Direct Debit Notification</p>
                  <p style="padding-top: 10px;">Your account will be debited as follows</p>
                  <p style="margin-top: 40px;">Pay period:<span style="margin-left: 40px;">${payRate}</span><br/>
                    Amount:<span style="margin-left: 40px;">${amount}</span><br/>
                    Due of payment:<span style="margin-left: 40px;">${dueOfPayment}</span><br/>
                  </p>
                  <p style="margin-top: 20px;">Any queries, appease email:<a href="mailto:support@cashd.com.au">support@cashd.com.au</a></p>
                  <p style="margin-top: 40px;">Thank you <br/>
                    Best regards,
                  </p>
                  <p style="margin-top: 40px; margin-bottom: 20px;">The CashD team.</p>
                </td>
              </tr>
            </tbody>
        </table>
    </td>
</tr>`;
  await userController.sendSmtpEmail(email, subject, body)
}

//email #1
async function sendMailRemindDeductionFile(email, payRate, endDate) {
  const subject = 'Deduction file Reminder';
  const body = `<tr>
  <td align="center" valign="top">
      <table align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width:600px; padding: 30px 50px 30px 50px;" width="100%">
          <tbody>
              <tr>
                  <td>
                      <p style="padding-top: 10px; line-height: 1.5;">Please run the deduction file for pay period <b>${payRate}</b> before <b>${endDate}</b>, so that we can complete the repayment process.
                      </p>
                      <p style="margin-top: 10px;">For any queries, please email <a href="mailto:support@cashd.com.au">support@cashd.com.au</a></p>
                      <p style="margin-top: 30px;">Thank you</p>
                      <p style="margin-top: 10px; margin-bottom: 20px;">CashD Finance
                      </p>
                  </td>
              </tr>
          </tbody>
      </table>
  </td>
</tr>`;
  await userController.sendSmtpEmail(email, subject, body)
}

//email #2
async function sendMailApprovalRequest(email, payRate, amount, link) {
  const subject = 'CashD: Approval requested for Direct Debit';
  const body = `<tr>
  <td align="center" valign="top">
      <table align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width:600px; padding: 30px 50px 30px 50px;" width="100%">
          <tbody>
              <tr>
                  <td>
                      <p style="padding-top: 10px; line-height: 1.5;">Please approve the direct debit
                          for pay period <b>${payRate}</b>, for the amount of <b>$${amount}</b>.
                      </p>
                      <p style="margin-top: 10px;">This payment is now due.</p>
                      <p style="margin-top: 10px; line-height: 1.5;">To approve the payment login to the CashD Web portal and navigate to the Deduction screen to click on the Approve button.</p>
                      <p style="margin-top: 30px;">Thank you</p>
                      <p style="margin-top: 10px; margin-bottom: 20px;">CashD Finance
                      </p>
                  </td>
              </tr>
          </tbody>
      </table>
  </td>
</tr>`;
  await userController.sendSmtpEmail(email, subject, body)
}

//email #3
async function sendMailNotificationOfDD(email, payRate, amount, endBank) {
  const subject = "Notification of Direct Debit";
  const body  = `<tr>
  <td align="center" valign="top">
      <table align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width:600px; padding: 30px 50px 30px 50px;" width="100%">
          <tbody>
              <tr>
                  <td>
                      <p style="padding-top: 10px; line-height: 1.5;">Please note that the direct debit 
                          for pay period <b>${payRate}</b>, for the amount of <b>$${amount}</b> will be
                          made from your account, ending in <b>${endBank}</b>.
                      </p>
                      <p style="margin-top: 10px;">This payment is now due, and will be processed with 3 business days.</p>
                      <p style="margin-top: 30px;">Thank you</p>
                      <p style="margin-top: 10px; margin-bottom: 20px;">CashD Finance
                      </p>
                  </td>
              </tr>
          </tbody>
      </table>
  </td>
</tr>`;
await userController.sendSmtpEmail(email, subject, body);
}

//email #4
async function sendMailNotificationOfPayment(email, payRate, amount, customerName, date, isSuccess) {
  const subject = "Notification of Payment";
  const body = `<tr>
  <td align="center" valign="top">
      <table align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width:600px; padding: 30px 50px 30px 50px;" width="100%">
          <tbody>
              <tr>
                  <td>
                      ${ isSuccess ? `<p style="padding-top: 10px; line-height: 1.5;">Please note a Direct Debit payment 
                      for the pay period <b>${payRate}</b>, for the amount of <b>$${amount}</b> has processed successfully.
                      </p>` : `<p style="padding-top: 10px; line-height: 1.5;">Please note a Direct Debit payment 
                      for the pay period <b>${payRate}</b>, for the amount of <b>$${amount}</b> has not processed unsuccessfully, 
                      please contact us immediately on <a href="mailto:support@cashd.com.au">support@cashd.com.au</a>, 
                      quoting reference <b>${customerName + date} UTC</b>
                      </p>`}
                      <p style="margin-top: 30px;">Thank you</p>
                      <p style="margin-top: 10px; margin-bottom: 20px;">CashD Finance
                      </p>
                  </td>
              </tr>
          </tbody>
      </table>
  </td>
</tr>`;
await userController.sendSmtpEmail(email, subject, body)
}

// get data send mail #3
async function getDataMailNotificationOfPayment(payPeriodId, isSuccess) {
  let conditions = {
    "_id" : new mongoose.Types.ObjectId(payPeriodId)
  }
  const payPeriods = await DeductionFileController.getPeriodDeductionFilesWith(conditions, 0, 1, null);
  let payPeriod = null
  let amount = 0
  if(payPeriods.length > 0){
    payPeriod = payPeriods[0]
    amount = Number((payPeriod.total_deductions_unsent + payPeriod.total_deductions_sent).toFixed(2))
  }
  const employers = await StaffModel.aggregate([
                                                  {
                                                    $match: {
                                                      company_id: payPeriod.company_id,
                                                      is_allow_login_other_system: 1,
                                                      is_active: 1
                                                    },
                                                  },
                                                  {
                                                    $lookup: {
                                                      from: "users",
                                                      localField: "user_id",
                                                      foreignField: "_id",
                                                      as: "user",
                                                    },
                                                  },
                                                  { $unwind: "$user" }
                                              ]);
  let payRate = moment(payPeriod.start_date).format("DD/MM/YYYY") + " to " + moment(payPeriod.end_date).format("DD/MM/YYYY");
  if (employers?.length > 0) {
    var emails = new Array()
    for (let k = 0; k < employers.length; k++) {
        const employer = employers[k];
        if(emails.indexOf(employer.email) == -1){
            emails.push(employer.email)
            sendMailNotificationOfPayment(employer.email, payRate, amount, employers.fullname, moment().utc().format("DD/MM/YYYY HH:mm"), isSuccess);
        }
        if(emails.indexOf(employer.user.email) == -1){
            emails.push(employer.user.email)
            sendMailNotificationOfPayment(employer.user.email, payRate, amount, employers.fullname, moment().utc().format("DD/MM/YYYY HH:mm"), isSuccess);
        }
    }
  }
  socket.emit('repayment', {
    companyId: payPeriod.company_id.toString(),
    payPeriodId: payPeriodId
  });
  socketHttps.emit('repayment', {
    companyId: payPeriod.company_id.toString(),
    payPeriodId: payPeriodId
  });
}

exports.getUnpaidWithdrawals = async function (req, res, next) {
  if(!req.query.company_id){
      return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
  }
  const companies = await CompanyModel.aggregate([
                                                  {$match: {
                                                        "_id": new mongoose.Types.ObjectId(req.query.company_id)
                                                      }  
                                                  },
                                                  {
                                                    $lookup: {
                                                        from: 'countries',
                                                        localField: 'country_id',
                                                        foreignField: "_id",
                                                        as: "country",
                                                    }
                                                  },
                                                  { $unwind: {
                                                      path: "$country",
                                                      preserveNullAndEmptyArrays: true,
                                                  } },
                                                  { "$project": {
                                                      "_id": 1,
                                                      "company_name": 1,
                                                      "payment_system_id": 1,
                                                      "country": 1,
                                                      "is_monoova_live_mode": 1,
                                                      "currency": 1
                                                  }}
                                              ])
  
  const company = companies.length > 0 ? companies[0] : null;

  let payDeductions = []
  if(company != null && company.payment_system_id != null){
      const paymentSystem = await PaymentSystemModel.findOne({_id: company.payment_system_id})
      if(paymentSystem != null && paymentSystem.code == "MANUAL"){
            payDeductions = await PayDeduction.aggregate([
                                {$match: {
                                      "company_id": company._id,
                                      "is_monoova_live_mode": company.is_monoova_live_mode,
                                      "status" : { $in: [ WithdrawalStatus.PENDING.value, null ] }
                                    }  
                                },
                                {
                                  $lookup: {
                                      from: 'deductions',
                                      localField: 'deduction_id',
                                      foreignField: "_id",
                                      as: "deduction",
                                  }
                                },
                                { $unwind : "$deduction" },
                                { 
                                  $lookup: {
                                      from: 'staffs',
                                      localField: 'staff_id',
                                      foreignField: "_id",
                                      as: "staff",
                                  }
                                },
                                {$unwind : "$staff"},
                                { 
                                  $lookup: {
                                      from: 'pay_periods',
                                      localField: 'pay_period_id',
                                      foreignField: "_id",
                                      as: "pay_period",
                                  }
                                },
                                {$unwind : "$pay_period"},
                                {$sort: { 'date' : -1 } }
                      ])
      }
  }

  return res.json({
    success: true,
    result: {
      company: company,
      withdrawals: payDeductions
    },
    message: 'Get withdrawals successfully.',
    code: 200,
    errorCode: "GET_WITHDRAWALS_SUCCESFULLY"
  });
}

exports.uploadPaidWithdrawals = async function (req, res, next) {
    if(!req.body.paid_withdrawals || !Array.isArray(req.body.paid_withdrawals)){
        return res.status(400).json({success: false, result: null, message: 'The "paid_withdrawals" array is required.', code: 400, errorCode: "REQUIRE_PAID_WITHDRAWALS"});
    }

    const failedWithdrawals = new Array();
    for (let i = 0; i < req.body.paid_withdrawals.length; i++) {
        let withdrawal = req.body.paid_withdrawals[i]
        if (withdrawal.transaction_id && withdrawal.employee_id && mongoose.Types.ObjectId.isValid(withdrawal.transaction_id) && mongoose.Types.ObjectId.isValid(withdrawal.employee_id) ) {
            const payDeduction = await PayDeduction.findOne({ _id: new mongoose.Types.ObjectId(withdrawal.transaction_id), staff_id: new mongoose.Types.ObjectId(withdrawal.employee_id) });
            if(payDeduction != null){
                await PayDeduction.updateOne({"_id":  payDeduction._id},
                {
                    $set: {
                        status: WithdrawalStatus.PAID.value
                    }
                });
            } else {
              failedWithdrawals.push(withdrawal)
            }
        } else {
          failedWithdrawals.push(withdrawal)
        }
    }

    return res.json({
        success: true,
        result: {
          failed_withdrawals: failedWithdrawals
        },
        message: 'Update withdrawals successfully.',
        code: 200,
        errorCode: "UPDATE_WITHDRAWALS_SUCCESFULLY"
    });
}


module.exports.sendEmailRepayment = sendEmailRepayment;
module.exports.sendMailRemindDeductionFile = sendMailRemindDeductionFile
module.exports.sendMailApprovalRequest = sendMailApprovalRequest;
module.exports.sendMailNotificationOfDD = sendMailNotificationOfDD;
module.exports.sendMailNotificationOfPayment = sendMailNotificationOfPayment;
module.exports.getDataMailNotificationOfPayment = getDataMailNotificationOfPayment;
