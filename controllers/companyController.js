require('dotenv').config();
var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var Company = require("../models/company");
var SystemModel = require("../models/system");
var StaffModel = require("../models/staff");
var XeroTimesheetController = require("../controllers/xeroTimesheetController");
var KeyPayTimesheetController = require("../controllers/keyPayTimesheetController");
var DeputyTimesheetRequestController = require("../controllers/deputyTimesheetRequestController");
var ReckonTimesheetController = require("../controllers/reckonTimesheetController");
var AstuteTimesheetController = require("../controllers/astuteTimesheetController");
const { FunctionContext } = require('twilio/lib/rest/serverless/v1/service/function');
var DirectDebitModel = require("../models/direct_debit_form");
var DirectDebitHistoryModel = require("../models/direct_debit_form_history");
const {sendMailchimpTransactionalEmail} = require("../service/mailChimpTransactionalEmailService");
const {directDebitFormInvitationTemplate} = require("../email/parametersCompanyEmailTemplates/directDebitFormInvitationTemplate");
const {DIRECT_DEBIT_INVITATION_EMAIL_SUBJECT} = require("../email/parametersCompanyEmailTemplates/constants");

exports.saveCompany = function(req, res, next) {

      var conditionCompany = {
        "abn": req.body.company.abn.trim(),
        "system_id" : new mongoose.Types.ObjectId(req.local_system_id)
      }
      Company.findOne(conditionCompany, function (err, company) {
          if (err) {
              return res.status(400).json({success: false, msg: 'Fail: Check Company by abn'});
          }
          if(company === null){
                    Company.find({}, function(err, companies) { 
                          var code = 0
                          if(companies != null && companies.length > 0){
                              code = companies[0].cashdid_code + 1;
                          }
                          var newCompany= new Company({
                            company_name: req.body.company.company.trim(),
                            address: req.body.company.address.trim(),
                            suburb: req.body.company.suburb.trim(),
                            city: req.body.company.city.trim(),
                            state: req.body.company.state.trim(),
                            postcode: req.body.company.postcode.trim(),
                            abn: req.body.company.abn.trim(),
                            system_id: req.local_system_id,
                            cashdid_code: code,
                            is_active: 1
                          });
                          newCompany.save(function(err, company) {
                                if (err) {
                                  return res.json({success: err, msg: 'Fail: Add Company'});
                                }
                                req.local_company_id = company._id;
                                next();
                          });
                  }).sort({ created_date: -1 }).limit(1);        
            } else {
              Company.findOneAndUpdate({"_id": company._id}, 
                  { $set: {
                    company_name: req.body.company.company.trim(),
                    address: req.body.company.address.trim(),
                    suburb: req.body.company.suburb.trim(),
                    city: req.body.company.city.trim(),
                    state: req.body.company.state.trim(),
                    postcode: req.body.company.postcode.trim(),
                    system_id: req.local_system_id
                    }}, function(err, company) {
                        if (err) {
                          return res.json({success: err, msg: 'Fail: Add Company'});
                        }
                        req.local_company_id = company._id;
                        next();
                  }); 
            }
      });

  };


exports.updateCompanyRefreshToken = async function(req, res){
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.body.refresh_token){
        return res.status(400).json({success: false, result: null, message: 'The field "refresh_token" is required.', code: 400, errorCode: "REQUIRE_REFRESH_TOKEN"});
    }
    if(req.is_admin == 0){
        var staff = await StaffModel.findOne({user_id: req.user_id, company_id: new mongoose.Types.ObjectId(req.body.company_id)})
        if(staff != null){
            if(staff.is_allow_login_other_system != 1){
                // is employee
                return res.status(400).json({success: false, result: null, message: 'You don\'t have permission to make this feature(Only employer).', code: 400, errorCode: "REQUIRE_PERMISSION_EMPLOYER"});
            }
        } else {
            return res.status(400).json({success: false, result: null, message: 'You don\'t have permission to update the company of others.', code: 400, errorCode: "REQUIRE_PERMISSION_UPDATE"});
        }
    }
    var company = await Company.findOne({_id: new mongoose.Types.ObjectId(req.body.company_id)})
    if(company != null){
        await Company.findOneAndUpdate({"_id": company._id}, 
                                              { $set: {
                                                  system_refresh_token: req.body.refresh_token,
                                                  system_base64_authentication: req.body.system_base64_authentication,
                                                  is_fail_system_refresh_token: false,
                                                  limit_mail_refresh_token: 0,
                                                  last_time_mail_refresh_token : 0
                                              }});
        return res.json({success: true, result: null, message: '', code: 200}); 
    } else {
        return res.status(400).json({success: false, result: null, message: 'Not found company', code: 209, errorCode: "NOT_FOUND_COMPANY"});   
    }  
}; 

exports.syncPayrollDataByCompanyId = async function(req, res){
    //Inrease timeout to 30 mins
    req.setTimeout(1800000)
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(req.is_admin == 0){
        var staff = await StaffModel.findOne({user_id: req.user_id, company_id: new mongoose.Types.ObjectId(req.body.company_id)})
        if(staff != null){
            if(staff.is_allow_login_other_system != 1){
                // is employee
                return res.status(400).json({success: false, result: null, message: 'You don\'t have permission to make this feature(Only employer).', code: 400, errorCode: "REQUIRE_PERMISSION_EMPLOYER"});
            }
        } else {
            return res.status(400).json({success: false, result: null, message: 'You don\'t have permission to update the company of others.', code: 400, errorCode: "REQUIRE_PERMISSION_UPDATE"});
        }
    }
    var company = await Company.findOne({_id: new mongoose.Types.ObjectId(req.body.company_id)})
    var isSynced = false
    if(company != null){
        var companies = new Array()
        companies.push(company)

        var system = await SystemModel.findOne({_id: company.system_id})
        if(system.code === "XERO"){
            isSynced = await XeroTimesheetController.syncXeroServiceMethod(req, system, companies)
        } else if(system.code === "KEYPAY"){
            isSynced = await KeyPayTimesheetController.syncDataOfKeyPayServiceMethod(req, system, companies)
        } else if(system.code === "DEPUTY"){
            isSynced = await DeputyTimesheetRequestController.syncDataOfDeputyServiceMethod(req, system, companies)
        } else if(system.code === "RECKON"){
            isSynced = await ReckonTimesheetController.syncDataOfReckonServiceMethod(req, system, companies)
        } else if(system.code === "ASTUTE"){
            isSynced = await AstuteTimesheetController.syncDataOfAstuteServiceMethod(req, system, companies)
        } else {
            return res.status(400).json({success: false, result: null, message: 'This system don\'t support the SYNC background service.', code: 400, errorCode: "NOT_SUPPORT_BG_SERVICE"});
        }
    } else {
        return res.status(400).json({success: false, result: null, message: 'Not found company.', code: 400, errorCode: "NOT_FOUND_COMPANY"});
    }
    var company = await Company.findOne({_id: company._id})
    return res.json({success: isSynced, result: company.last_synced, message: '', code: 200}); 
}

exports.changeDeductionRepaymentMethod = async function(req, res) {
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }

    if (!req.body.deduction_repayment_type) {
        return res.status(400).json({success: false, result: null, message: 'The field "deduction_repayment_type" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_PAYMENT_TYPE"});
    }

    let params = {
        deduction_repayment_type: req.body.deduction_repayment_type,
    };

    if (req.body.deduction_repayment_type === 'DIRECT_DEBIT_AUTO_PAY' || req.body.deduction_repayment_type === 'DIRECT_DEBIT_BY_APPROVAL') {
        if (req.body.make_repayment_date) {
            params['make_repayment_date'] = req.body.make_repayment_date;
            params['make_repayment_time'] = req.body.make_repayment_time;
        }
    }

    await Company.findOneAndUpdate({"_id": req.body.company_id}, 
                                              { $set: {...params}});
    const company = await Company.findById(req.body.company_id);
    return res.json({success: true, result: company, message: 'Set up successfully.', code: 200});
}

exports.deductionRepaymentTypeSystemXeroAndKeypay = async(req, res) => {
    let xeroSystem = await SystemModel.findOne({code: "XERO"}); 
    let keypaySystem = await SystemModel.findOne({code: "KEYPAY"}); 
    await Company.updateMany({system_id: xeroSystem._id, deduction_repayment_type: { $exists: false }}, {$set: {deduction_repayment_type: "CASHD_GENERATED_ABA_FILE"}});
    await Company.updateMany({system_id: KeypaySystem._id, deduction_repayment_type: { $exists: false }}, {$set: {deduction_repayment_type: "ABA_FILE_VIA_PAYROLL_SYSTEM"}});
    return res.json({success: true, result: null, message: "Update successfully.", code: 200});
}

exports.getFormDirectDebit = async(req, res) => {
    if(!req.params.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    let company = await Company.findOne({_id: req.params.company_id});
    if(company) {
        const directDebitForm = await DirectDebitModel.findOne({_id: company.direct_debit_form_id});
        return res.json({success: true, result: directDebitForm, message: 'Setup successfully.', code: 200});
    }
    return res.json({success: true, result: null, message: 'Setup successfully.', code: 200});
}

exports.getFormDirectDebitHistory = async (req, res) => {
    if(!req.params.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    let company = await Company.findOne({_id: req.params.company_id});
    if(company) {
        const directDebitFormHistories = await DirectDebitHistoryModel.find({direct_debit_form_id: company.direct_debit_form_id}).sort({created_date: -1}).limit(+req.query.pageSize).skip(+req.query.pageSize * +req.query.page);
        let totalItems = 0;
        if (+req.query.page == 0) {
            totalItems = await DirectDebitHistoryModel.count({direct_debit_form_id: company.direct_debit_form_id});
        } 
        return res.json({success: true, result: directDebitFormHistories, totalItems: totalItems, message: 'Get data successfully.', code: 200});
    }
    return res.json({success: true, result: null, totalItems: 0, message: 'Get data successfully.', code: 200});
}

exports.addFormDirectDebit = async(req, res) => {
    
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if (!req.body.company_name) {
        return res.status(400).json({success: false, result: null, message: 'The field "company_name" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if (!req.body.bank_account_name) {
        return res.status(400).json({success: false, result: null, message: 'The field "bank_account_name" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if (!req.body.bsb) {
        return res.status(400).json({success: false, result: null, message: 'The field "bsb" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if (!req.body.account_number) {
        return res.status(400).json({success: false, result: null, message: 'The field "account_number" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }

    let company = await Company.findOne({_id: req.body.company_id});
    let result = await updateFormDirectDebitFunction(req, company)
    return res.json({success: true, result: result, message: 'Setup successfully.', code: 200});
}

async function updateFormDirectDebitFunction(req, company){
    let result = null;
    if (company && company.direct_debit_form_id) {
        result = await DirectDebitModel.findOneAndUpdate({_id: company.direct_debit_form_id}, {
            $set: {
                company_name: req.body.company_name,
                bank_account_name: req.body.bank_account_name,
                bsb: req.body.bsb,
                account_number: req.body.account_number,
                authorized: req.body.authorized,
                update_date: new Date(), 
                status: "PENDING",
                is_cashD_cancel: false,
                bank_id: req.body.bank_id ? req.body.bank_id : null,
                bank_name: req.body.bank_name ? req.body.bank_name : null
            }
        }, {returnDocument: 'after'});
        await addDDHistory(result.account_number, result._id, req.user_id, "PENDING");
    } else {
        let directDebit = new DirectDebitModel();
        directDebit.company_name = req.body.company_name;
        directDebit.bank_account_name = req.body.bank_account_name; 
        directDebit.bsb = req.body.bsb;
        directDebit.account_number = req.body.account_number; 
        directDebit.authorized = req.body.authorized;
        directDebit.bank_id = req.body.bank_id ? req.body.bank_id : null;
        directDebit.bank_name = req.body.bank_name ? req.body.bank_name : null
        directDebit = await directDebit.save()
        let bodyCompany = {
            make_repayment_date: company.make_repayment_date ? company.make_repayment_date : 2,
            make_repayment_time: company.make_repayment_time ? company.make_repayment_time : 1020,
            remind_write_deduction_date: company.remind_write_deduction_date ? company.remind_write_deduction_date : 2,
            remind_write_deduction_time: company.remind_write_deduction_time ? company.remind_write_deduction_time : 1020
        };
        await Company.findOneAndUpdate({_id: company._id}, {$set: {direct_debit_form_id: directDebit._id, ...bodyCompany}});
        await addDDHistory(directDebit.account_number, directDebit._id, req.user_id, "PENDING");
        result = directDebit;
    }
    return result
}

exports.formDirectDebitAction = async (req, res) => {
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    let company = await Company.findOne({_id: req.body.company_id});
    let status = null;
    let bodyUpdate = {update_date: new Date()};
    if (req.body.status === "CANCEL" && req.is_admin) {
        bodyUpdate['is_cashD_cancel'] = true;
        status = "CANCELLED";
    } else if (req.body.status === "CANCEL") {
        status = "CANCELLED";
        bodyUpdate['is_cashD_cancel'] = false;
    }
    if (req.body.status === "APPROVE" && req.is_admin) {
        status = "APPROVED";
    }
    if (req.body.status === "PENDING") {
        status = "PENDING";
    }
    bodyUpdate['status'] = status; 
    if (status != null) {
        await DirectDebitModel.findOneAndUpdate({_id: company.direct_debit_form_id}, {$set: {...bodyUpdate}});
        let directDebit = await DirectDebitModel.findById(company.direct_debit_form_id);
        await addDDHistory(directDebit.account_number, directDebit._id, req.user_id, status);
        return res.json({success: true, result: directDebit, message: 'Setup successfully.', code: 200});
    } else {
        return res.json({success: false, result: null, message: 'Setup failed.', code: 200});
    }
}

async function addDDHistory(account_number, direct_debit_form_id, user_id, status) {
    let directDebitHistory = new DirectDebitHistoryModel();
    directDebitHistory.account_number = account_number;
    directDebitHistory.direct_debit_form_id = direct_debit_form_id;
    directDebitHistory.user_id = user_id;
    directDebitHistory.status = status;
    directDebitHistory.created_date = new Date();
    return await directDebitHistory.save();
}

exports.sendDirectDebitFormInvitation = async (req, res) => {
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.body.staff_ids){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_ids" is required.', code: 400, errorCode: "REQUIRE_STAFF_IDS"});
    }
    if(!req.body.url){
        return res.status(400).json({success: false, result: null, message: 'The field "url" is required.', code: 400, errorCode: "REQUIRE_URL"});
    }
    if (!req.is_admin) {
        return res.status(403).send({ success: false, result: null, message: "Forbidden.", code: 403});
    }
    let company = await Company.findOne({_id: new mongoose.Types.ObjectId(req.body.company_id)})
    let directDebitInvitationCodes = Array()
    if(company.direct_debit_invitation_codes != null && company.direct_debit_invitation_codes > 0){
        directDebitInvitationCodes = company.direct_debit_invitation_codes
    }
    for (const staffId of req.body.staff_ids) {
        let staff = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(staffId)})
        if(staff != null){
            let ddCode = `${company.id}_${staff.id}_${Date.now()}`
            //Send email invitation
            await sendDirectDebitFormInvitation(staff.email, staff.fullname, req.body.url, ddCode)
            directDebitInvitationCodes.push(ddCode)
        }
    }
    await Company.findOneAndUpdate({_id: company._id}, {
        $set: {
            direct_debit_invitation_codes: directDebitInvitationCodes
        }
    });
    return res.json({success: true, result: null, message: 'Sent invitations successfully.', code: 200});
}

async function sendDirectDebitFormInvitation(toMail, fullName, url, code) {
    await sendMailchimpTransactionalEmail(DIRECT_DEBIT_INVITATION_EMAIL_SUBJECT, "CashD Support", process.env.MAILCHIMP_FROM_EMAIL, [{
        email: toMail,
        type: "to"
    }], directDebitFormInvitationTemplate(fullName, url, code))
}

exports.addFormDirectDebitFromInvitation = async(req, res) => {
    if(!req.body.direct_debit_invitation_code){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if (!req.body.company_name) {
        return res.status(400).json({success: false, result: null, message: 'The field "company_name" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if (!req.body.bank_account_name) {
        return res.status(400).json({success: false, result: null, message: 'The field "bank_account_name" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if (!req.body.bsb) {
        return res.status(400).json({success: false, result: null, message: 'The field "bsb" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if (!req.body.account_number) {
        return res.status(400).json({success: false, result: null, message: 'The field "account_number" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }

    let company = await Company.findOne({direct_debit_invitation_codes: {$in: [req.body.direct_debit_invitation_code]}});
    if(company == null){
        return res.status(400).json({success: false, result: null, message: 'The field "direct_debit_invitation_code" is invalid.', code: 400, errorCode: "DD_INVITATION_CODE_INVALID"});
    }

    const staffId = ((req.body.direct_debit_invitation_code).split('_'))[1];
    const staff = await StaffModel.findById(staffId);
    req.user_id = staff.user_id;

    let result = await updateFormDirectDebitFunction(req, company)
    return res.json({success: true, result: result, message: 'Setup successfully.', code: 200});
}

