var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var StaffModel = require("../models/staff");
var PayPeriodModel = require("../models/pay_period");
var PayCalculateModel = require("../models/pay_calculate");
var PayDeductionModel = require("../models/pay_deduction");
var DeductionModel = require("../models/deduction");
var SystemModel = require("../models/system");
var CompanyModel = require("../models/company");
var UserModel = require("../models/user");
var UserController = require("./userController");
var configModel = require('../config/config');
var dateFormat = require('dateformat');
var CommonController = require("./commonController");
const {API_URL, WEB_URL} = require("../email/reckonTrialEmailTemplates/constants");
exports.saveStaffsInfor = async function(req, res, next) {

      var staffs = req.body.staff;

      var arraysCode = new Array();

      for(var i = 0; i < staffs.length; i++) {
        var staff = staffs[i];   
        if(staff.alpha_sort.trim().length > 0) {
            arraysCode[arraysCode.length] = staff.code.trim();
            var currentPayPeriods = staff.current_pay_periods;
            var lastPayPeriods = staff.last_pay_periods;
            var calcLastPayPeriods = staff.calc_last_pay_periods;
            var netpay = staff.netpay;

            //Đồng bộ nhân viên
            var conditionStaff = {
              "company_id": req.local_company_id,
              "code" : staff.code.trim()
            }
            var staffObject = await StaffModel.findOne(conditionStaff);
            if(staffObject === null){
                  var staffs = await StaffModel.find({}).sort({ created_date: -1 }).limit(1);
                  var cashdidCode = 0
                  if(staffs.length > 0){
                      cashdidCode = staffs[0].cashdid_code + 1;
                  }     
                  var encryptionKey = await generateEncryptionKey()     
                  var newStaff = new StaffModel({
                    company_id: req.local_company_id,
                    code: staff.code.trim(),
                    first_name: staff.first_name.trim(),
                    last_name: staff.last_name.trim(),
                    fullname: staff.first_name.trim() + " " + staff.last_name.trim(),
                    alpha_sort: staff.alpha_sort.trim(),
                    mobile: staff.mobile.trim(),
                    phone: staff.phone.trim(),
                    male_femal: staff.male_femal,
                    salary_wag: staff.salary_wag,
                    salary: staff.salary,
                    hours_per: staff.hours_per,
                    hours_day: staff.hours_day,
                    address: staff.address.trim(),
                    suburb: staff.suburb.trim(),
                    country: staff.country.trim(),
                    start_date: staff.start_date,
                    birth_date: staff.birth_date,
                    cashdid_code: cashdidCode,
                    encryption_key: encryptionKey
                  });
                  staffObject = await newStaff.save();        
            } else {
                await StaffModel.findOneAndUpdate({"_id": staffObject._id}, 
                  { $set: {
                    first_name: staff.first_name.trim(),code: staff.code.trim(),
                    last_name: staff.last_name.trim(),
                    fullname: staff.first_name.trim() + " " + staff.last_name.trim(),
                    alpha_sort: staff.alpha_sort.trim(),
                    mobile: staff.mobile.trim(),
                    phone: staff.phone.trim(),
                    male_femal: staff.male_femal,
                    salary_wag: staff.salary_wag,
                    salary: staff.salary,
                    hours_per: staff.hours_per,
                    hours_day: staff.hours_day,
                    address: staff.address.trim(),
                    suburb: staff.suburb.trim(),
                    country: staff.country.trim(),
                    start_date: staff.start_date,
                    birth_date: staff.birth_date
                    }});
            }

            //Đồng bộ kỳ thanh toán hiện tại
            var periodObject = null;
            if(currentPayPeriods.type_period == 1) {// 1 is Period, 2 is auto create
                  var conditionPayPeriod = {
                    "company_id": req.local_company_id,
                    "start_date": currentPayPeriods.start_date.trim(),
                    "end_date": currentPayPeriods.end_date.trim(),
                    "type_period": currentPayPeriods.type_period
                  }
                  periodObject = await PayPeriodModel.findOne(conditionPayPeriod);
                  if(periodObject == null){
                    var newPayPeriod = new PayPeriodModel({
                      company_id: req.local_company_id,
                      start_date: currentPayPeriods.start_date.trim(),
                      end_date: currentPayPeriods.end_date.trim(),
                      type_period: currentPayPeriods.type_period,
                      ppaynum: currentPayPeriods.ppaynum
                    });
                    periodObject = await newPayPeriod.save();     
                  }
            }

            //Đồng bộ cách tính số tiền tích lỹ, giới hạn
            if(periodObject != null){
                if(lastPayPeriods != null){
                    var existedDefaultPayCalculate = null;
                    if(req.local_default_current_period_id != null) {
                        var conditionPayCalculate = {
                          "pay_period_id": req.local_default_current_period_id,
                          "staff_id": staffObject._id
                        }
                        existedDefaultPayCalculate = await PayCalculateModel.findOne(conditionPayCalculate);
                    }
                    if(existedDefaultPayCalculate != null){
                        //Update to default current
                        await PayCalculateModel.findOneAndUpdate({"_id": existedDefaultPayCalculate._id}, {$set: {pay_period_id: periodObject._id}});
                    }

                    //Update Pay Calculate
                    var conditionPayCalculate = {
                      "pay_period_id": periodObject._id,
                      "staff_id": staffObject._id
                    }
                    var payCalculate = await PayCalculateModel.findOne(conditionPayCalculate);
                    if(payCalculate == null) {
                        var newPayCalculate = new PayCalculateModel({
                          pay_period_id: periodObject._id,
                          staff_id: staffObject._id,
                          total_hours: calcLastPayPeriods.total_hours,
                          total_amount: calcLastPayPeriods.total_amount,
                          mount_per_day: calcLastPayPeriods.mount_per_day,
                          total_by_type:  calcLastPayPeriods.total_by_type,
                          cal_from_period_ppaynum: lastPayPeriods.ppaynum,
                          cal_from_period_startdate: lastPayPeriods.pstartdate,
                          cal_from_period_enddate: lastPayPeriods.penddate,
                          netpay: netpay
                        });
                        payCalculate = await newPayCalculate.save();     
                    } else {
                        //Nếu tồn tại thì update lại total hours, total mount...
                        await PayCalculateModel.findOneAndUpdate({"_id": payCalculate._id}, 
                              {$set: {
                                  total_hours: calcLastPayPeriods.total_hours,
                                  total_amount: calcLastPayPeriods.total_amount,
                                  mount_per_day: calcLastPayPeriods.mount_per_day,
                                  total_by_type:  calcLastPayPeriods.total_by_type,
                                  cal_from_period_ppaynum: lastPayPeriods.ppaynum,
                                  cal_from_period_startdate: lastPayPeriods.pstartdate,
                                  cal_from_period_enddate: lastPayPeriods.penddate,
                                  netpay: netpay
                              }});
                    }

                }
            } else if (req.local_default_current_period_id != null){
                      if(lastPayPeriods != null){
                          //Update Pay Calculate
                          var conditionPayCalculate = {
                            "pay_period_id": req.local_default_current_period_id,
                            "staff_id": staffObject._id
                          }
                          var payCalculate = await PayCalculateModel.findOne(conditionPayCalculate);
                          if(payCalculate == null) {
                              var newPayCalculate = new PayCalculateModel({
                                pay_period_id: req.local_default_current_period_id,
                                staff_id: staffObject._id,
                                total_hours: calcLastPayPeriods.total_hours,
                                total_amount: calcLastPayPeriods.total_amount,
                                mount_per_day: calcLastPayPeriods.mount_per_day,
                                total_by_type:  calcLastPayPeriods.total_by_type,
                                cal_from_period_ppaynum: lastPayPeriods.ppaynum,
                                cal_from_period_startdate: lastPayPeriods.pstartdate,
                                cal_from_period_enddate: lastPayPeriods.penddate,
                                netpay: netpay
                              });
                              payCalculate = await newPayCalculate.save();     
                          } else {
                              //Nếu tồn tại thì update lại total hours, total mount...
                              await PayCalculateModel.findOneAndUpdate({"_id": payCalculate._id}, 
                                { $set: {
                                  total_hours: calcLastPayPeriods.total_hours,
                                  total_amount: calcLastPayPeriods.total_amount,
                                  mount_per_day: calcLastPayPeriods.mount_per_day,
                                  total_by_type:  calcLastPayPeriods.total_by_type,
                                  cal_from_period_ppaynum: lastPayPeriods.ppaynum,
                                  cal_from_period_startdate: lastPayPeriods.pstartdate,
                                  cal_from_period_enddate: lastPayPeriods.penddate,
                                  netpay: netpay
                                  }});    
                          }
                   }
            }

            //Đồng bộ khấu trừ cho từng nhân viên
            var deducttionCurrentPeriod = staff.deducttion_current_period;
            var periodId = null;
            if(periodObject != null){
                periodId = periodObject._id;
            } else {
                periodId = req.local_default_current_period_id;
            }
            var conditionPayDeduction = {
              "pay_period_id": periodId,
              "staff_id": staffObject._id
            }
            var allPayDeductions = await PayDeductionModel.find(conditionPayDeduction);
            
            if(deducttionCurrentPeriod != null && deducttionCurrentPeriod.length){
              for(var j = 0; j < deducttionCurrentPeriod.length; j++) {
                    var itemDeducttionCurrentPeriod = deducttionCurrentPeriod[j];
                    var existedPayDeduction = await checkPayDeductionsForSync(req.local_company_id, staffObject._id, periodId, itemDeducttionCurrentPeriod);
                    
                    if(existedPayDeduction != null) {
                        for(var k = 0; k < allPayDeductions.length; k++) {
                              var payDeduction = allPayDeductions[k];
                               if(payDeduction != null && payDeduction.deduction_id.equals(existedPayDeduction.deduction_id)
                                                        && payDeduction.pdid == existedPayDeduction.pdid){
                                    allPayDeductions.splice(k, 1)
                                    k--;
                                    break;
                               }     
                        }
                    }
              }
            }

            //Xóa những khấu trừ đã xóa từ Local  
            if(allPayDeductions.length > 0){
                var ids = new Array();
                for(var key in allPayDeductions) {
                    if (allPayDeductions.hasOwnProperty(key)) {
                        var payDeduction = allPayDeductions[key];
                        ids.push(payDeduction._id);
                    }
                }
                if(ids.length > 0){
                    await PayDeductionModel.deleteMany({_id: {$in: ids}, pdid: {$ne: 0}})
                }
            }
        }
      }
      if(arraysCode.length > 0){
          await StaffModel.deleteMany({company_id: req.local_company_id, code: {$nin: arraysCode}});
      }  

      return res.json({success: true, msg: 'Sync DB successfully.'});

  };

  async function checkPayDeductionsForSync(companyId, staffId, periodId, deduction){
        var conditionDeduction = {
          "company_id": companyId,
          "decode" : deduction.decode,
          "code" : deduction.code
        }
        var existedDeduction = await DeductionModel.findOne(conditionDeduction);
        var existedPayDeduction = null;
        if(existedDeduction != null){
            var conditionPayDeduction = {
              "pay_period_id": periodId,
              "staff_id" : staffId,
              "deduction_id" : existedDeduction._id,
              "pdid" : deduction.pdid
            }
            var existedPayDeduction = await PayDeductionModel.findOne(conditionPayDeduction);
            if(existedPayDeduction == null){
                var newPayDeduction = new PayDeductionModel({
                    pay_period_id: periodId,
                    staff_id: staffId,
                    deduction_id: existedDeduction._id,
                    pdid: deduction.pdid,
                    date: deduction.date
                });
                await newPayDeduction.save();  
            }    
        }
        return existedPayDeduction;
  }

  exports.checkCashDLinkedSystem = async function(req, res, next) {
      if(!req.body.system_company_id){
          return res.status(400).json({success: false, result: null, message: 'The field "system_company_id" is required.', code: 400, errorCode: "REGISTER_REQUIRE_SYSTEM_COMPANY_ID"});
      }
      if(!req.body.system_cashd_code){
        return res.status(400).json({success: false, result: null, message: 'The field "system_cashd_code" is required.', code: 400, errorCode: "REGISTER_REQUIRE_SYSTEM_USER_ID"});
      }
      // if(!req.body.system_user_id){
      //   return res.status(400).json({success: false, result: null, message: 'The field "system_user_id" is required.', code: 400, errorCode: "REGISTER_REQUIRE_SYSTEM_EMPLOYEE_ID"});
      // }
      var conditionSystem = {
        "code": req.body.system_cashd_code
      }
      var system = await SystemModel.findOne(conditionSystem);
      if(system === null){
          var systemName = "Deputy";  
          var newSystem = new SystemModel({
              system_name: systemName,
              code: "DEPUTY",
              code_number: "01",
              version: ""
          });
          system = await newSystem.save(); 
      }  

      var conditionCompany = {
        "system_company_id": req.body.system_company_id,
        "system_id" : system._id
      }
      if((system.code == "ASTUTE" || system.code == "HR3") && req.body.system_cm_cid){
        conditionCompany = {...conditionCompany, system_cm_cid: req.body.system_cm_cid}
      }
      var dbCompany = await CompanyModel.findOne(conditionCompany);
      if(dbCompany != null) {
          var conditionStaff = {
            "company_id": dbCompany._id,
            "system_user_id" : req.body.system_user_id,
            "user_id": req.user_id
          }
          var staffObject = await StaffModel.findOne(conditionStaff);
          console.log(conditionStaff)
          if(staffObject === null){
              //don't match user to company
              return res.status(400).json({success: false, result: null, msg: 'This user don\'t match to any company'});   
          } else {
              return UserController.processProfile(staffObject.user_id, staffObject._id, staffObject.company_id, res)
          }
      }
      return res.status(400).json({success: false, result: null, msg: 'This user don\'t match to any company'});
  }

  function pickCompanyIntegrationFields(src) {
      if (!src) return {};
      var sc = src;
      var out = {};
      function take(key, val) {
          if (val !== undefined) out[key] = val;
      }
      take("employee_central_connection_id", sc.employee_central_connection_id ?? sc.employeeCentralConnectionId);
      take("employee_central_passcode", sc.employee_central_passcode ?? sc.employeeCentralPasscode);
      take("timekeeping_connection_id", sc.timekeeping_connection_id ?? sc.timekeepingConnectionId);
      take("timekeeping_passcode", sc.timekeeping_passcode ?? sc.timekeepingPasscode);
      take(
          "payroll_connection_id",
          sc.payroll_connection_id ?? sc.payrollConnectionId ?? sc.salary_connection_id ?? sc.salaryConnectionId
      );
      take("payroll_passcode", sc.payroll_passcode ?? sc.payrollPasscode ?? sc.salary_passcode ?? sc.salaryPasscode);
      return out;
  }

  async function syncEmployerOfSystem(systemCashDCode, systemCompany, systemUser){
      var staffToReturn = null
      var conditionSystem = {
          "code": systemCashDCode
      }
      var system = await SystemModel.findOne(conditionSystem);
      if(system === null) {
        //System CashD default
          var systemName = "Deputy";  
          var newSystem = new SystemModel({
              system_name: systemName,
              code: "DEPUTY",
              code_number: "01",
              version: ""
          });
          system = await newSystem.save(); 
      }

      var dbCompany = null
      if(systemCompany != null) {
        var integration = pickCompanyIntegrationFields(systemCompany);
        var conditionCompany = {
          "system_company_id": systemCompany.system_company_id,
          "system_id" : system._id
        }
        if(system.code == "ASTUTE" || system.code == "HR3"){
          conditionCompany = {...conditionCompany, system_cm_cid: systemCompany.system_cm_cid}
        }
        dbCompany = await CompanyModel.findOne(conditionCompany);
        if(dbCompany === null){
            var companies = await CompanyModel.find({}).sort({ created_date: -1 }).limit(1);
            var code = 0
            if(companies.length > 0){
                code = companies[0].cashdid_code + 1;
            }              
            var newCompany= new CompanyModel({
              company_name: systemCompany.company_name,
              address: systemCompany.address,
              suburb: "",
              city: systemCompany.city,
              state: systemCompany.state,
              postcode: systemCompany.postcode,
              abn: systemCompany.abn,
              system_id: system._id,
              system_company_id: systemCompany.system_company_id,
              system_cm_cid: systemCompany.system_cm_cid,
              system_api_username: systemCompany.system_api_username,
              system_api_password: systemCompany.system_api_password,
              short_code: systemCompany.short_code,
              currency: systemCompany.currency,
              cashdid_code: code,
              is_active: 1,
              system_refresh_token: systemCompany.system_refresh_token,
              system_tenant_id: systemCompany.system_tenant_id,
              system_base64_authentication: systemCompany.system_base64_authentication,
              brands: systemCompany.brands,
              email_company: systemCompany.email_company,
              phone_company: systemCompany.phone_company,
              mobile_company: systemCompany.mobile_company,
              is_system_approve_process: system.code == "ASTUTE" ? true : false,
              ...integration
            });
            if (system.code === "KEYPAY") {
              newCompany.deduction_repayment_type = "ABA_FILE_VIA_PAYROLL_SYSTEM";
            }
            if (system.code === "XERO") {
              newCompany.deduction_repayment_type = "CASHD_GENERATED_ABA_FILE";
            }
            dbCompany = await newCompany.save();     
        } else {
            var refreshToken = dbCompany.system_refresh_token
            if(dbCompany.is_fail_system_refresh_token){
                refreshToken = systemCompany.system_refresh_token
            }
            dbCompany = await CompanyModel.findOneAndUpdate({"_id": dbCompany._id}, 
                { $set: {
                    company_name: systemCompany.company_name,
                    address: systemCompany.address,
                    suburb: "",
                    city: systemCompany.city,
                    state: systemCompany.state,
                    postcode: systemCompany.postcode,
                    system_id: system._id,
                    short_code: systemCompany.short_code,
                    currency: systemCompany.currency,
                    system_refresh_token: refreshToken,
                    system_tenant_id: systemCompany.system_tenant_id,
                    system_base64_authentication: systemCompany.system_base64_authentication,
                    brands: systemCompany.brands,
                    email_company: systemCompany.email_company,
                    phone_company: systemCompany.phone_company,
                    mobile_company: systemCompany.mobile_company,
                    ...integration
                  }
              },
              { new: true }
              ); 
        }
        if(dbCompany != null) {
                var userDBId = null
                var conditionStaff = {
                  "company_id": dbCompany._id,
                  "system_user_id" : systemUser.system_user_id,
                  "user_id": userDBId
                }
                var staffObject = await StaffModel.findOne(conditionStaff);
                var salary_wag = 1
                if(system.code === "DEPUTY"){
                    salary_wag = 2
                }
                if(staffObject === null){
                      var staffs = await StaffModel.find({}).sort({ created_date: -1 }).limit(1);
                      var cashdidCode = 0
                      if(staffs.length > 0){
                          cashdidCode = staffs[0].cashdid_code + 1;
                      }
                      var encryptionKey = await generateEncryptionKey()
                      var newStaff = new StaffModel({
                        user_id: userDBId,
                        company_id: dbCompany._id,
                        code: "",
                        first_name: systemUser.first_name,
                        last_name: systemUser.last_name,
                        fullname: systemUser.first_name.trim() + " " + systemUser.last_name.trim(),
                        alpha_sort: "",
                        mobile: systemUser.mobile,
                        phone: systemUser.mobile,
                        address: "",
                        suburb: "",
                        country: "",
                        email: systemUser.email,
                        system_user_id: systemUser.system_user_id,
                        system_employee_id: systemUser.system_employee_id,
                        is_allow_login_other_system: 1,
                        cashdid_code: cashdidCode,
                        salary_wag: salary_wag,
                        encryption_key: encryptionKey,
                        created_date: new Date()
                      });
                      staffObject = await newStaff.save();     
                      staffToReturn = staffObject;
                      staffToReturn.company_infor = dbCompany
                } else {
                    await StaffModel.findOneAndUpdate({"_id": staffObject._id}, 
                      { $set: {
                            code: "",
                            first_name: systemUser.first_name,
                            last_name: systemUser.last_name,
                            fullname: systemUser.first_name.trim() + " " + systemUser.last_name.trim(),
                            alpha_sort: "",
                            mobile: systemUser.mobile,
                            phone: systemUser.mobile,
                            address: "",
                            suburb: "",
                            country: "",
                            email: systemUser.Email,
                            system_employee_id: systemUser.system_employee_id,
                            is_allow_login_other_system: 1,
                            salary_wag: salary_wag
                        }});

                      staffObject = await StaffModel.findOne({_id: staffObject._id});     
                      staffToReturn = staffObject;
                      staffToReturn.company_infor = dbCompany
                }
          }
      }
      return staffToReturn;
  }
  module.exports.syncEmployerOfSystem = syncEmployerOfSystem;

  exports.generateEncryptKeyAllStaffs = async function(req, res, next) {
      var allStaffs = await StaffModel.find({encryption_key: {$eq: null}})
      allStaffs.forEach(async function(staff){
          var key = await generateEncryptionKey()
          await StaffModel.findOneAndUpdate({"_id": staff._id}, {$set: {encryption_key: key, is_bank_account_encrypted: false}});
      });
      return res.json({success: true, result: null, message: '', code: 200}); 
  }

  async function generateEncryptionKey() {
      var result           = '';
      var characters       = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
      var charactersLength = characters.length;
      for ( var i = 0; i < 16; i++ ) {
        result += characters.charAt(Math.floor(Math.random() * charactersLength));
      }
      return result;
  }
  module.exports.generateEncryptionKey = generateEncryptionKey;

  exports.saveBankDetailsToStaff = async function(req, res, next) {
      if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_DEPUTY_STAFF_ID"});
      }
      if(!req.body.bank_name){
        return res.status(400).json({success: false, result: null, message: 'The field "bank_name" is required.', code: 400, errorCode: "REQUIRE_DEPUTY_BANK_NAME"});
      }
      if(!req.body.bank_bsb_number_encryption){
        return res.status(400).json({success: false, result: null, message: 'The field "bsb_number_encryption" is required.', code: 400, errorCode: "REQUIRE_DEPUTY_BSB_NUMBER"});
      }
      if(!req.body.bank_account_name){
        return res.status(400).json({success: false, result: null, message: 'The field "bank_account_name" is required.', code: 400, errorCode: "REQUIRE_DEPUTY_ACCOUNT_NAME"});
      }
      if(!req.body.bank_account_number_encryption){
        return res.status(400).json({success: false, result: null, message: 'The field "account_number_encryption" is required.', code: 400, errorCode: "REQUIRE_DEPUTY_ACCOUNT_NUMBER"});
      }

      var staffObject = await StaffModel.findOne({"_id" : new mongoose.Types.ObjectId(req.body.staff_id)});
      if(staffObject == null){
          return res.status(400).json({success: false, result: null, msg: 'Staff is not exists'});   
      }
    
      var decryptionBankNumber = await CommonController.decryption(staffObject.encryption_key, req.body.bank_account_number_encryption)
      var decryptionbsbNumber = await CommonController.decryption(staffObject.encryption_key, req.body.bank_bsb_number_encryption)

      var company = await CompanyModel.findOne({_id: staffObject.company_id});
      var monoovaApiKey = configModel.MONOOVA_API_KEY_TEST
      var monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_TEST
      if(company.is_monoova_live_mode != null && company.is_monoova_live_mode){
        //Live mode
        monoovaApiKey = configModel.MONOOVA_API_KEY_LIVE
        monoovaApiDomain = configModel.MONOOVA_API_DOMAIN_LIVE
      }

      //Validate bank account by Moonova
      var url = "https://" + monoovaApiDomain + "/financial/v2/transaction/validate"
      var headers = {"Content-Type" : "application/json",  "Authorization": monoovaApiKey}
      var params = {
          "totalAmount": "10",
          "disbursements": [
              {
                "disbursementMethod": "NppCreditBankAccount",
                "description": "Validate from CashD",
                "toNppCreditBankAccountDetails": {
                  "bsbNumber": decryptionbsbNumber,
                  "accountNumber": decryptionBankNumber,
                  "accountName": req.body.bank_account_name
                },
                "amount": "100"
              }
          ]
      }
      var response = await UserController.requestMonoovaApi(url, headers, params)
      if(response != null && response.status != null && response.status == "FinancialValidateDisbursementDirectCreditDetailsAreInvalid"){
          if(response.statusDescription.indexOf("Field Name:'bsb'  Error Description") > -1){
            return res.status(400).json({success: false, result: null, message: 'The field "bsb_number" is invalid.', code: 400, errorCode: "REQUIRE_INVALID_BSB"});
          }
          if(response.statusDescription.indexOf("Field Name:'accountNumber'  Error Description") > -1){
            return res.status(400).json({success: false, result: null, message: 'The field "account_number" is invalid.', code: 400, errorCode: "REQUIRE_INVALID_ACCOUNT_NUMBER"});
          }
      }
      var hidenBankNumber = await CommonController.generateBankNumber(decryptionBankNumber)

      //Check validate transaction
      var isValidateTransaction = staffObject.is_validated_bank_account
      if((staffObject.bank_bsb_number_encryption != null && staffObject.bank_bsb_number_encryption.trim() != req.body.bank_bsb_number_encryption.trim()) || 
              (staffObject.bank_account_number_encryption != null && staffObject.bank_account_number_encryption.trim() != req.body.bank_account_number_encryption.trim())){
          isValidateTransaction = false
      }

      await StaffModel.findOneAndUpdate({"_id": staffObject._id}, 
              { $set: {
                    bank_name: req.body.bank_name.trim(),
                    bank_bsb_number: "",
                    bank_bsb_number_encryption: req.body.bank_bsb_number_encryption.trim(),
                    bank_account_number: hidenBankNumber,
                    bank_account_number_encryption: req.body.bank_account_number_encryption.trim(),
                    bank_account_name: req.body.bank_account_name.trim(),
                    is_bank_account_encrypted: true,
                    is_validated_bank_account: isValidateTransaction
                  }
              });
      var staff = await StaffModel.findOne({"_id": staffObject._id})     
      return res.json({success: true, result: staff, message: 'Staff Information', code: 200}); 
  }

  exports.saveEmployeeActiveStatus = async function(req, res, next) {
      if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
      }
      if(!req.body.system_employee_id){
        return res.status(400).json({success: false, result: null, message: 'The field "system_employee_id" is required.', code: 400, errorCode: "REQUIRE_SYSTEM_EMPLOYEE_ID"});
      }
      if(req.body.is_active_status == null){
        return res.status(400).json({success: false, result: null, message: 'The field "is_active_status" is required.', code: 400, errorCode: "REQUIRE_IS_ACTIVE_STATUS"});
      }
      await StaffModel.findOneAndUpdate({"company_id": new mongoose.Types.ObjectId(req.body.company_id), "system_employee_id" : req.body.system_employee_id}, 
      { $set: {
            is_active: req.body.is_active_status
          }
      });
      return res.json({success: true, result: null, message: 'Change active status successfully.', code: 200});  
  }

  exports.changeSalaryWageType = async function(req, res, next) {
      if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
      }
      if(!req.body.system_employee_id){
        return res.status(400).json({success: false, result: null, message: 'The field "system_employee_id" is required.', code: 400, errorCode: "REQUIRE_SYSTEM_EMPLOYEE_ID"});
      }
      if(req.body.type == null){
        return res.status(400).json({success: false, result: null, message: 'The field "type" is required.', code: 400, errorCode: "REQUIRE_TYPE_STATUS"});
      }
      await StaffModel.findOneAndUpdate({"company_id": new mongoose.Types.ObjectId(req.body.company_id), "system_employee_id" : req.body.system_employee_id}, 
      { $set: {
            salary_wag: req.body.type
          }
      });
      return res.json({success: true, result: null, message: 'Update salary wage type successfully.', code: 200});
  }

  exports.changeSettingForEmployee = async function(req, res, next) {
      if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
      }  
      if(!req.body.system_employee_id){
        return res.status(400).json({success: false, result: null, message: 'The field "system_employee_id" is required.', code: 400, errorCode: "REQUIRE_SYSTEM_EMPLOYEE_ID"});
      }
      if(!req.body.working_days_of_week){
        return res.status(400).json({success: false, result: null, message: 'The field "working_days" is required.', code: 400, errorCode: "REQUIRE_WORKING_DAYS"});
      }
      if(req.body.weeks_checking_payslip_history == null){
        return res.status(400).json({success: false, result: null, message: 'The field "weeks_checking_payslip_history" is required.', code: 400, errorCode: "REQUIRE_WEEKS_PAYSLIP"});
      }

      var bodySetUp = {
        working_days_of_week: req.body.working_days_of_week,
        weeks_checking_payslip_history: req.body.weeks_checking_payslip_history
      };

      if (req.body.time_accrue_wages) {
        bodySetUp.time_accrue_wages = req.body.time_accrue_wages;
      }

      //Update for each employee
      await StaffModel.findOneAndUpdate({"company_id": new mongoose.Types.ObjectId(req.body.company_id), "system_employee_id" : req.body.system_employee_id}, 
      { $set: bodySetUp
      });

      //update to each pay period of each employee
      var today = new Date();
      today.setUTCHours(0, 0, 0, 0)
      var staffs = await StaffModel.find({system_employee_id: req.body.system_employee_id, company_id: new mongoose.Types.ObjectId(req.body.company_id)})
      for(var j = 0; j < staffs.length; j++){
            var staff = staffs[j];     
            var currentPeriodsArrs = await PayPeriodModel.aggregate([
                {$match : { "start_date":  {$lte: today},
                            "end_date":  {$gte: today}
                          }
                },
                {$lookup:
                  {
                    from: "pay_calculates",
                    localField: '_id',
                    foreignField: 'pay_period_id',
                    as: 'pay_calculates'
                  }
                },
                {$unwind : "$pay_calculates"},
                {$match : {"pay_calculates.staff_id": staff._id}},
                { $project : {companies: 0} },
                { $sort: { type_period: 1} }
            ]);
            
            for(var m = 0; m < currentPeriodsArrs.length; m++){
                var currentPeriods = currentPeriodsArrs[m];
                await PayCalculateModel.findOneAndUpdate({"_id": currentPeriods.pay_calculates._id}, 
                        { $set: {
                            working_days_of_week: req.body.working_days_of_week,
                            weeks_checking_payslip_history: req.body.weeks_checking_payslip_history
                        }});
  
            }    
        
        }        
      return res.json({success: true, result: null, message: 'Saved successfully.', code: 200});
  }

  async function sendMailEmployeeNotHasPassword(toMail, name, companyName){
      var subject = "CashD Account Approval"
      var body = `<tr>
      <td align="center" valign="top">
        <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width: 600px; padding: 20px 50px 30px 50px;" width="100%">
          <tbody>
            <tr>
              <td>
                <p><strong>Dear ${name},</strong></p>
                <p style="line-height: 1.5;">You have been added to company ${companyName}.<br>From now on, during your login, select ${companyName} to access your timesheet data.</p>
                <p>Get started now and try getting paid instantly today!</p>
                <p style="margin-top: 30px;">Thanks and Regards,</p>
                <p style="margin-top: 0;"><strong>The CashD Support Team.</strong></p>
                <p style="margin-top: 20px; font-size: 12px;"> This email and any attachment is confidential. If you are not
                  the intended recipient, please delete this message. CashD Pty
                  Ltd does not guarantee the integrity of any emails or
                  attachments. For important disclosures and information about the
                  incorporation and regulated status of CashD Pty Ltd please see:
                  <a href="https://cashd.com.au/terms-conditions">https://cashd.com.au/terms-conditions</a>
                </p>
              </td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>`;

      await UserController.sendSmtpEmail(toMail, subject, body)
    
      // const sgMail = require('@sendgrid/mail');
      // sgMail.setApiKey(configModel.APIKEY_SENDGRID);
      // const msg = {
      //   to: toMail,
      //   from: configModel.FROM_EMAIL_SENDGRID,
      //   subject: "CashD Account Approval" ,
      //   html: 'Dear '+'<strong>'+name+'</strong>' + ',' +'<hr>'+
      //         'You have been added to company ' + companyName + '.' +'<br>'+
      //         'From now on, during your login, select ' + companyName + ' to access your timesheet data.<br><br>' + 
      //         'Get started now and try getting paid instantly today!' +
      //         '<hr>'+
      //         'Thanks and Regards.<br>' + 
      //         'The CashD Support Team.<br><br>' + 
      //         'This email and any attachment is confidential. If you are not the intended recipient, please delete this message. CashD Pty Ltd does not guarantee the integrity of any emails or attachments. For important disclosures and information about the incorporation and regulated status of CashD Pty Ltd please see: https://cashd.com.au/terms-conditions'
      // };
      // sgMail.send(msg);
  }
  module.exports.sendMailEmployeeNotHasPassword = sendMailEmployeeNotHasPassword;

  async function sendMailEmployeeHasPassword(toMail, name, companyName, password){
    var subject = "CashD Account Approval"
    var body = `<tr>
    <td align="center" valign="top">
        <table align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
            style="max-width:600px; padding: 20px 20px 30px 20px;" width="100%">
            <tbody>
                <tr>
                    <td>
                      <p style="color: #001164;">Dear <b>${name}</b></p>
                      <p style="color: #001164;">To login, use your one time password: <b>${password}</b></p>
                      <p style="color: #001164;">Remember to use your email address and One Time Password to login to CashD.</p>
                      <p style="color: #001164;"><strong>Do not forward or give this code to anyone.</strong></p>
                      <p style="color: #001164; margin-bottom: 0;">Regards</p>
                      <p style="color: #001164; margin-top: 5px;"><strong>The CashD team.</strong></p>
                      <p style="margin: 0; color: #22a1db; font-size: 28px; padding-top: 20px;"><b>Your next steps...</b></p>
                      <table style="margin-right: 0;" role="presentation" role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                        <tbody>
                          <tr>
                            <td align="center" style="padding-top:20px; width: 100%;" valign="top" >
                              <table id="table-1" align="left" style="width: 36.5%">
                                  <tr>
                                      <td align="center">
                                          <img src="${WEB_URL}/images/mobile1.png" style="object-fit: contain; height: 198px;" alt="image1">
                                          <div>
                                              <p style="margin-bottom: 0px; font-size: 16px;"><strong>Download the <span style="color: #22a1db; font-size: 16px; text-decoration:none;">CashD</span> App</strong></p>
                                              <p style="margin-top: 0px; font-size: 13px;">From <a style="color: #002ba5;" href="https://play.google.com/store/apps/details?id=com.cashD">Google play</a> or <br/>the <a style="color: #002ba5;" href="https://apps.apple.com/app/cashd/id1469660123">Apple Store</a>.</p>
                                          </div>
                                      </td>
                                  </tr>
                              </table>
                     
                              <table id="table-2" align="left" style="min-width: 33.6%;">
                                  <tr>
                                      <td align="center">
                                          <img src="${WEB_URL}/images/mobile2.png" style="object-fit: contain; text-align: right;" alt="image2">
                                          <div>
                                              <p style="font-size: 16px; margin-bottom: 0px;"><strong>Login to the App</strong></p>
                                              <p style="margin-top: 0px; font-size: 13px;">Use the One Time Password <br/>in this email</p>
                                          </div>
                                      </td>
                                  </tr>
                              </table>
                     
                              <table id="table-3" align="left"  style="width: auto;">
                                  <tr>
                                      <td align="center">
                                          <img src="${WEB_URL}/images/mobile3.png" style="object-fit: contain; height: 203px;" alt="image3">
                                          <p style="font-size: 16px; margin-top: 20px;"><strong>Ready to begin</strong></p>
                                      </td>
                                  </tr>
                              </table>
                          </td>
                          </tr>
                        </tbody>
                      </table>
                    </td>
                </tr>
            </tbody>
        </table>
    </td>
</tr>
`;

      await UserController.sendSmtpEmail(toMail, subject, body)
    
    // const sgMail = require('@sendgrid/mail');
    // sgMail.setApiKey(configModel.APIKEY_SENDGRID);
    //   const msg = {
    //     to: toMail,
    //     from: configModel.FROM_EMAIL_SENDGRID,
    //     subject: "CashD Account Approval" ,
    //     html: 'Dear '+'<strong>'+name+'</strong>' + ',' +'<hr>'+
    //           'Your new CashD account has been approved.' +'<br><br>'+
    //           'Your credentials are:<br>' +
    //           '* Email: ' + toMail + '<br>' + 
    //           '* Password: ' + password + '<br><br>' + 
    //           'Get started now and try getting paid instantly today! <br><br>' +
    //           '<hr>'+
    //           'Thanks and Regards.<br>' + 
    //           'The CashD Support Team.<br><br>' + 
    //           'This email and any attachment is confidential. If you are not the intended recipient, please delete this message. CashD Pty Ltd does not guarantee the integrity of any emails or attachments. For important disclosures and information about the incorporation and regulated status of CashD Pty Ltd please see: https://cashd.com.au/terms-conditions'
    // };
    // sgMail.send(msg);
}
module.exports.sendMailEmployeeHasPassword = sendMailEmployeeHasPassword;

exports.getEmployerSupervisors = async(req, res) => {
  if(!req.body.company_id){
      return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
  }
  if (!req.is_admin) {
      return res.status(403).send({ success: false, result: null, message: "Forbidden.", code: 403});
  }
  let company = await CompanyModel.findOne({_id: new mongoose.Types.ObjectId(req.body.company_id)})
  var page = 0, pageSize = 1000;
  if (req.query.page != null && req.query.pageSize != null) {
      page = parseInt(req.query.page);
      pageSize = parseInt(req.query.pageSize);
  }
  var conditions = {company_id: company._id, 
                    "$or" : [
                      {is_allow_login_other_system: 1},
                      {role : "SUPERVISOR"}
                    ]}

  if (req.query.keyword != null && req.query.keyword.length > 0) {
      conditions["$or"] = [
          {fullname: new RegExp(req.query.keyword, "i")},
          {email: new RegExp(req.query.keyword, "i")},
      ]
  }

  var totalCount = 0
  if (page == 0) {
      totalCount = (await StaffModel.aggregate([
        {
            $match: conditions
        },
        {
          $lookup: {
                from: "users",
                "let": {"user_id": "$user_id"},
                "pipeline": [
                    {
                        $match: {
                            "$expr": {
                                "$eq": ["$_id", "$$user_id"]
                            }
                        }
                    }
                ],
                as: 'user'
            }
        },
        {
          $unwind: "$user"
        }
    ])).length;
  }

  var sortValue = -1
    if (req.query.sort_value != null) {
      sortValue = Number(req.query.sort_value)
    }

  var sortWith = {'fullname': 1}
    if (req.query.sort_style === "NAME_PAYROLL") {
        sortWith = {"first_name": sortValue}
    } else if (req.query.sort_style === "LAST_NAME_PAYROLL") {
        sortWith = {"last_name": sortValue}
    } else if (req.query.sort_style === "NAME_CASHD") {
        sortWith = {"user.first_name": sortValue}
    } else if (req.query.sort_style === "LAST_NAME_CASHD") {
        sortWith = {"user.last_name": sortValue}
    }

  var staffs = await StaffModel.aggregate([
      {
          $match: conditions
      },
      {
        $lookup: {
              from: "users",
              "let": {"user_id": "$user_id"},
              "pipeline": [
                  {
                      $match: {
                          "$expr": {
                              "$eq": ["$_id", "$$user_id"]
                          }
                      }
                  }
              ],
              as: 'user'
          }
      },
      {
        $unwind: "$user"
      },
      {$sort: sortWith},
      {$project: {"user.password": 0}},
      {
          $skip: page * pageSize
      },
      {
          $limit: pageSize
      }
  ])
  return res.json({success: true, totalCount: totalCount, result: staffs, message: "Get employers/supervisors successfully.", code: 200});
}
  