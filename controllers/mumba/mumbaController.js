require('dotenv').config();
const passport = require("passport");
const jwt = require("jsonwebtoken");
const TOKEN_EXPIRES_IN = +process.env.MUMBA_CASHD_ACCESS_TOKEN_EXPIRATION_TIME;
const mongoose = require('mongoose');
const httpStatus = require("http-status");
const deductionController = require("../deductionController.js");
const MonoovaService = require("../../service/monoovaService.js");
const lenderService = require("../../service/lenderService.js");
const LenderModel = require("../../models/lender");
const dateFormat = require('dateformat');
const {toFixedNoRounding, decodeBase64} = require('../../utilities/utils.js')
const commonController = require("../commonController");

require("../../config/passport")(passport);
const { REFRESH_SECRET_KEY, SECRET_KEY } = require("../../config/database");

const mumbaService = require("../../service/mumbaService");
const deductionService = require("../../service/deductionService");
const { ObjectId } = require("mongoose");
const OTCService = require('../../service/otcService')

exports.loginOrRegisterMumbaEmployee = async (req, res) => {
  let code = httpStatus.OK,
    message = "Login successfully.",
    errorCode = null,
    isError = false,
    refreshToken = "JWT ",
    token = "JWT ";
  const { employeeId, systemCompanyName, firstName, lastName } = req.body;
  const userPromise = mumbaService.getUser(employeeId);
  const companyPromise = mumbaService.getCompany(systemCompanyName);
  const checkUserPromise = await mumbaService.getUserByEmail(employeeId);
  let [user, company, checkUser] = await Promise.all([userPromise, companyPromise, checkUserPromise]);
  if (!company) {
    isError = true;
    message = "Company has not been registered.";
    code = httpStatus.BAD_REQUEST;
    errorCode = "COMPANY_NOT_EXISTS";
  }
  if (checkUser) {
    isError = true;
    message = "User is current CashD account.";
    code = httpStatus.BAD_REQUEST;
    errorCode = "EMPLOYEE_ID_MATCH_EMAIL";
  }
  if (!isError) {
    const information = mumbaService.mapInfoUser(
      firstName,
      lastName,
      req.body.mobile
    );
    user = await mumbaService.checkStaff(
      user,
      company._id,
      employeeId,
      information
    );
    //create token
    token += jwt.sign(mumbaService.formatUser(user, company._id), SECRET_KEY, {
      expiresIn: TOKEN_EXPIRES_IN,
    });
    if (req.body.deviceId) {
      refreshToken += await mumbaService.getRefreshToken(
        user._id,
        req.body.deviceId
      );
    }
  }
  const response = {
    result: !isError
      ? {
          token,
          refreshToken,
        }
      : null,
    message,
    code,
    errorCode,
  };
  return res.status(code).json(response);
};


exports.getMumbaEmployeeFinancialInfo = async (req, res) => {
    const {earnedPay, paycycleCode} = req.query
    const {staff_id} = req
    let staff = await mumbaService.getStaffById(new mongoose.Types.ObjectId(staff_id))
    let currentPayPeriod = await mumbaService.getPayPeriodByPaycycleCode(paycycleCode, staff._id)
    let { availableBalance, totalDeduction, maxWithdrawal } = await calculateBalance(staff, currentPayPeriod, earnedPay)
    return res.status(200).json({
        success: true,
        result: {
            "availableBalance" : toFixedNoRounding(availableBalance, 2),
            "maxWithdrawal" : toFixedNoRounding(maxWithdrawal, 2),
            "fee" : staff.company.transaction_fee_value,
            "feeType" : staff.company.transaction_fee_type, 
            "totalDeductions" : toFixedNoRounding(totalDeduction, 2),
            "minimumWithdrawal" : staff.min_withdrawal
        },
        message: 'Get available balance successfully.',
        code: 200
  });
}

async function calculateBalance(staff, currentPayPeriod, earnedPay){
    let allowableLimit = staff.limit_allowable_percent_drawdown
    let availableAmount = earnedPay * allowableLimit / 100
    let totalDeduction = 0
    if(currentPayPeriod != null){
      totalDeduction = await mumbaService.getTotalDeduction(staff._id, currentPayPeriod._id, staff.company)
      availableAmount = availableAmount - totalDeduction
    }
    let feeNextTransactions = await mumbaService.calculateFeeFromAmountAvailable(availableAmount, staff.company)
    let maxWithdrawal = availableAmount - feeNextTransactions
    return { maxWithdrawal: maxWithdrawal, availableBalance: availableAmount, totalDeduction: totalDeduction }
}

exports.createMumbaDeduction = async (req, res) => {
  const {earnedPay, paycycle, withdrawAmount, bankDetails, mobile, otcID} = req.body
  const {staff_id, user_id} = req

  const userId = new mongoose.Types.ObjectId(user_id)
  const staffId = new mongoose.Types.ObjectId(staff_id)

  let staff = await mumbaService.getStaffById(staffId)
  //Check min withdrawal
  if (withdrawAmount < staff.min_withdrawal) {
    return res.status(400).json({success: false, result: { new_min_withdrawal: staff.min_withdrawal}, message: 'Minimum $ withdrawal must be ' + staff.min_withdrawal + '$.', code: 400, errorCode: "MIN_WITHDRAWAL_WRONG"});
  }
  //Check validation of OTC
  let otc = decodeBase64(otcID)
  const otcObject = await OTCService.getOTC(otc, staffId, userId)
  if(!otcObject?.is_validated){
    return res.status(400).json({success: false, message: 'OTC has not validated yet.', code: 400, errorCode: "OTC_NO_VALIDATED_YET"});
  }

  //Add/Update pay circle
  await mumbaService.addOrUpdatePayPeriod(staff.company_id, staff._id, paycycle)
  let currentPayPeriod = await mumbaService.getPayPeriodByPaycycleCode(paycycle.payCycleCode, staff._id)
  let { maxWithdrawal } = await calculateBalance(staff, currentPayPeriod, earnedPay)
  if(withdrawAmount > maxWithdrawal){
    return res.status(400).json({success: false,  message: 'Total withdrawals is larger than current limit.', code: 400, errorCode: "WITHDRAWS_LARGER_LIMIT"});
  }
  let lender = await mumbaService.getLender(staff.company_id)
  if(!lender) {
    return res.status(400).json({success: false, result: null, message: 'Lender haven\'t added yet.', code: 112, errorCode: "DEDUCTION_REQUIRE_LENDER"});
  }

  let company = staff.company

  let feeAmount = 0;
  let totalDeduction = 0;
  if(company.transaction_fee_type == "PERCENT"){
      feeAmount = withdrawAmount * company.transaction_fee_value/100
  } else if(company.transaction_fee_type == "DOLLAR"){
      feeAmount = company.transaction_fee_value
  }
  feeAmount = toFixedNoRounding(feeAmount, 2);
  totalDeduction = withdrawAmount + feeAmount

  const monoovaService = new MonoovaService()

  let isThresholdAlert = false
  let isAllowedWithdrawal = false
  if(lender.monoova_account_type == "SUPPER_LENDER"){
      if(lender.funding_type == "SELF_FINANCED" || lender.funding_type == "EXTERNAL_FINANCED"){
          let {amountLender, amountDeduction} = await deductionController.getTotalAmountAndDeduction(false, company, lender)
          /** Check float amount for all systems*/
          let balance = amountLender - amountDeduction
          isAllowedWithdrawal = balance >= totalDeduction      
      } else if(lender.funding_type == "CASHD_FINANCED" || lender.funding_type == "SELF_CASHD_FINANCED"){
          let parentLender = await LenderModel.findOne({_id: lender.parent_id})
          if(parentLender != null){
              await monoovaService.initializeProperties(company.is_monoova_live_mode, parentLender.live_api_key, parentLender.test_api_key)
              let companyLenderAmount = await deductionController.getTotalAmountAndDeduction(false, company, lender)
              let parentBalance = await monoovaService.getBalanceMAccount(company.is_monoova_live_mode ? parentLender.live_account_number : parentLender.test_account_number)
              let companyBalance = companyLenderAmount.amountLender - companyLenderAmount.amountDeduction
              isAllowedWithdrawal = companyBalance >= totalDeduction || parentBalance >= totalDeduction
          }  
      }
  } else if(lender.monoova_account_type == "NEW_ACCOUNT") {
      try {
            await monoovaService.initializeProperties(company.is_monoova_live_mode, lender.live_api_key, lender.test_api_key)
            let balance = await monoovaService.getBalanceMAccount(company.is_monoova_live_mode ? lender.live_account_number : lender.test_account_number)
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
    await deductionController.sendEmailFloatAmountAlert(company)
  }   
  if(!isAllowedWithdrawal){
      return res.status(400).json({success: false, result: null, message: 'Bank account does not have enough money to make payment.', code: 113, errorCode: "DEDUCTION_NOT_ENOUGH_MONEY"});
  }

  let payDeduction = await deductionService.createPayDeduction(currentPayPeriod._id, staff._id, company, lender._id)

  let lenderPay = lender
  if(lender.parent_id != null){
      lenderPay = await LenderModel.findOne({_id: lender.parent_id})
  }
  /**Transfer money to employee */
  let deduction = null
  let withdrawTransactionResult = null
  const receiptNumber = await deductionService.generateReceiptNumber();
  try {
      const uniqueReference = `${company._id.toString()}@@@${staff._id.toString()}###${currentPayPeriod._id.toString()}***${payDeduction.id}`
      const description = `MumbaPAY Withdrawal ${receiptNumber}`;

      await monoovaService.initializeProperties(company.is_monoova_live_mode, lenderPay.live_api_key, lenderPay.test_api_key)
      withdrawTransactionResult = await monoovaService.makeMonoovaTransaction(company.company_name, withdrawAmount, bankDetails, uniqueReference, description)
      deduction = await deductionService.createDeduction(company, withdrawAmount, feeAmount, totalDeduction, bankDetails, lender._id, withdrawTransactionResult.transactionId, payDeduction._id, receiptNumber)
  } catch (error) {
      await deductionService.deletePayDeduction(payDeduction._id)
      return res.status(400).json({success: false, result: null, message: error.message, code: error.code, errorCode: error.errorCode})
  }

  /**Transfer fee to CashD account */
  let feeTransactionResult = null
  try {
      let feeCashD = feeAmount - 2*(withdrawTransactionResult?.monoovaFee || 0)
      if(feeCashD > 0){
        const uniqueReference = `fee.${company._id.toString()}@@@${staff._id.toString()}###${currentPayPeriod._id.toString()}***${payDeduction.id}`
        const description = `MumbaPAY Fee ${receiptNumber}`
        const cashDBank = await lenderService.getCashDBank(company.is_monoova_live_mode)
        if(cashDBank){
          feeTransactionResult = await monoovaService.makeMonoovaTransaction(company.company_name, feeCashD.toFixed(2), cashDBank, uniqueReference, description)
          await deductionService.updateCashDFee(deduction._id, payDeduction._id, feeCashD, feeTransactionResult.transactionId)
        }
      }
  } catch (error) {}

  /**Send sms to employee*/
  const message = `$${totalDeduction.toFixed(2)} has been withdrawn from your Mumba Pay Now account.`
  const smsResult = await commonController.sendSms(mobile, message, "MumbaPayNow")
  if (smsResult.sid == null) {
      console.log(`Cannot send sms to ${mobile}(${staff.fullname}), error message - ${smsResult.message}`)
  }

  await OTCService.removeOTCs(staffId, userId);

  return res.status(200).json({
    success: true,
    result: {
        "withdrawAmount" : withdrawAmount.toFixed(2),
        "feeAmount" : feeAmount.toFixed(2),
        "totalDeduction" : totalDeduction.toFixed(2),
        "receiptNumber" : deduction.receipt_number,
        "date" : new Date(),
        "withdrawTransactionId" : `Withdraw-${deduction.receipt_number}`,
        "feeTransactionId" : `Fee-${deduction.receipt_number}`
    },
    message: 'Withdraw successfully.',
    code: 200})
}

exports.getMumbaDeductions = async function (req, res, next) {
  const {staff_id} = req
  const {page, pageSize} = req.query

  const deductions = await deductionService.getDeductions(new mongoose.Types.ObjectId(staff_id), page, pageSize)

  return res.json({
    success: true,
    result: deductions,
    message: 'Get deductions successfully.',
    code: 200,
    errorCode: "GET_DEDUCTIONS_SUCCESFULLY"
  });
}