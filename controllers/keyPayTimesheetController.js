require('dotenv').config();
var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var configModel = require('../config/config');
var router = express.Router();
var XeroTimesheetModel = require("../models/xero/xero_timesheet");
var XeroTimesheetRequestModel = require("../models/xero/xero_timesheet_request");
var StaffModel = require("../models/staff");
var DeductionTypeModel = require("../models/xero/xero_deduction_type");
var SystemModel = require("../models/system");
var CompanyModel = require("../models/company");
var PayPeriod = require("../models/pay_period");
var Deduction = require("../models/deduction");
var PayDeduction = require("../models/pay_deduction");
var PayCalculate = require("../models/pay_calculate");
var DeviceModel = require("../models/device");
var BankInforModel = require("../models/bank_infor");
var AlertNotificationModel = require("../models/alert_notification");
var PayrollCalendarModel = require("../models/xero/xero_payroll_calendar");
var DeductionTypeModel = require("../models/xero/xero_deduction_type");
var dateFormat = require('dateformat');
var pushNotification = require("../config/pushNotification");
var request = require('request');
var querystring = require('querystring');
var builder = require('xmlbuilder');
var Enum = require('enum');

var KeyPayTimesheetModel = require("../models/keypay/keypay_timesheet");
var KeyPayPayScheduleModel = require("../models/keypay/keypay_pay_schedule");
var KeyPayTimesheetRequestModel = require("../models/keypay/keypay_timesheet_request");
var UnregisteredStaffModel = require("../models/keypay/unregistered_staff");
var KeyPayLocationsModel = require("../models/keypay/keypay_location");
var WorkingDayMark = require("../models/working_day_mark");
var KeyPayDeductionCategoryModel = require("../models/keypay/keypay_deduction_category");
var BankAccountModel = require("../models/bank_infor");
var DeductionFileModel = require("../models/deduction_file");
var DeductionFilePeriodModel = require("../models/deduction_file_period");
var DeductionFileStaffModel = require("../models/deduction_file_staff");
var SettingsModel = require("../models/setting");
var userController = require('./userController');
var deductionFileController = require('./deductionFileController');
var PayslipModel = require("../models/payslip");
var DeductionMappingModel = require("../models/deduction_mapping");
var GlobalModel = require("../config/global");
var LenderLinkCompanyModel = require("../models/lender_link_company");
var LenderModel = require("../models/lender");

var AstuteController = require("./astuteTimesheetController");
var CommonController = require("./commonController");
const deduction = require('../models/deduction');
var TimesheetStatus = new Enum({'PENDING': 0, 'APPROVED': 1, 'ACCEPTED': 2, 'REJECTED': 3, 'REQUESTED': 4});
var StaffStatus = new Enum({'SUSPEND': 0, 'ACTIVE': 1, 'UNINVITE': 2, 'TERMINATED': 3});
const PaymentSystemModel = require("../models/payment_system");

function sleep(ms) {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
}

exports.deleteKeyPayBankAccounts = async function(req, res){
    var systemObj = await SystemModel.findOne({code :"KEYPAY"})
    if(systemObj == null){
        return;
    }
    var companies = await CompanyModel.find({system_id: systemObj._id})
    for(var i =0; i < companies.length; i++){
        var companyObj = companies[i]
        var staffs = await StaffModel.find({company_id: companyObj._id, cashd_bank_account_id: {$ne: null}})
        if(staffs.length > 0) {
            if(companyObj.system_refresh_token != null){
                let headers = {
                    "Content-Type" : "application/x-www-form-urlencoded"
                }
                let body = {
                    grant_type: "refresh_token",
                    client_id: process.env.KEYPAY_CLIENT_ID,
                    client_secret: process.env.KEYPAY_CLIENT_SECRET,
                    refresh_token: companyObj.system_refresh_token
                }
                var formData = querystring.stringify(body);
                var refreshTokenResult = await new Promise((resolve, reject) => {
                                request({url: process.env.KEYPAY_TOKEN_URL, method: 'POST', headers: headers, body: formData}, function (error, res, body) {
                                    if (!error) {
                                        resolve(body);
                                    } else {
                                        reject(error);
                                    }
                                });
                        }).catch((error) => {
                            
                        });
                var refreshTokenJson = null
                try {
                    refreshTokenJson = JSON.parse(refreshTokenResult);
                } catch (e) {
                    refreshTokenJson = null
                }        
                if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
                    //Update new refresh token for company
                    await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                    { $set: {
                            system_refresh_token: refreshTokenJson.refresh_token
                        }});

                    var newAccessToken = refreshTokenJson.access_token

                    let headers = {
                        Authorization: "Bearer " + newAccessToken,
                        "Accept" : "application/json"
                    }

                    for(var j = 0; j < staffs.length; j++){
                        var staff = staffs[j]
                        var bankAccount = await BankInforModel.findOne({_id: staff.cashd_bank_account_id})
                        var bankInfors = []
                        if(bankAccount == null){
                            await StaffModel.findOneAndUpdate({ "_id": dbCompany._id },
                            {
                            $set: {
                                    cashd_bank_account_id: null
                                }
                            });
                            bankInfors = await BankInforModel.find({staff_id: staff._id, "bank_account_name" : "CashD Transaction Account"})
                        } else {
                            bankInfors = await BankInforModel.find({_id: {$ne: staff.cashd_bank_account_id}, staff_id: staff._id, "bank_account_name" : "CashD Transaction Account"})
                        }
                        await sleep(1000);
                        if(bankInfors.length > 0){
                            console.log("Staff: " + staff.fullname)
                            console.log("Token: " + newAccessToken)
                            var timeArrs = Array()
                            for(var k = 0; k < bankInfors.length; k++){
                            //Use to resolve limitting 5 apis per a second of KeyPay but don't success
                            if(timeArrs.length < 4){
                                timeArrs.push(new Date().getTime())
                            } else {
                                timeArrs.push(new Date().getTime())
                                timeArrs.shift()
                                var sub = timeArrs[3] - timeArrs[0];
                                if(sub < 1050){
                                    await sleep(1050 - sub); 
                                }
                            }
                                var bankResult = await new Promise((resolve, reject) => {
                                    request({url: 'https://api.yourpayroll.com.au/api/v2/business/' + companyObj.system_company_id + '/employee/'+ staff.system_employee_id  +'/bankaccount/' + bankInfors[k].bank_system_id, method: 'DELETE', headers: headers}, function (error, res, body) {
                                            if (error != null) {
                                                console.log("Failed: " + bankInfors[k].id)
                                                resolve(true)
                                            } else {
                                                console.log("Deleted: " + bankInfors[k].id)
                                                reject(false)
                                            }
                                        });
                                    }).catch((error) => {
                                        console.log("Failed 2: " + bankInfors[k].id)
                                    });
                                    if(bankResult == false){
                                        break
                                }
                                await BankInforModel.findOneAndDelete({_id: bankInfors[k]._id})
                            }
                        }

                        var urlBanksList = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/employee/"+ staff.system_employee_id  +"/bankaccount"
                        var urlBanksJson = await requestXeroApi(urlBanksList, headers)
                        // console.log("Token2222: " + newAccessToken)
                        // console.log("URL " + urlBanksList)
                        if(urlBanksJson != null){
                            await sleep(1000);
                            var timeArrs = Array()
                            for(var k = 0; k < urlBanksJson.length; k++){
                                //Use to resolve limitting 5 apis per a second of KeyPay but don't success
                                if(timeArrs.length < 4){
                                    timeArrs.push(new Date().getTime())
                                } else {
                                    timeArrs.push(new Date().getTime())
                                    timeArrs.shift()
                                    var sub = timeArrs[3] - timeArrs[0];
                                    if(sub < 1050){
                                        await sleep(1050 - sub);
                                    }
                                }
                                var bnk = urlBanksJson[k]
                                if(bnk.accountName == "CashD Transaction Account"){
                                    if(bankAccount != null && bankAccount.bank_system_id.toString() == bnk.id.toString()){
                                        continue
                                    }
                                    var url = 'https://api.yourpayroll.com.au/api/v2/business/' + companyObj.system_company_id + '/employee/'+ staff.system_employee_id  +'/bankaccount/' + bnk.id
                                    console.log(url)
                                    var bankResult = await new Promise((resolve, reject) => {
                                        request({url: url, method: 'DELETE', headers: headers}, function (error, res, body) {
                                            if (error != null) {
                                                console.log("Server Failed: " + bnk.id)
                                                resolve(true)
                                            } else {
                                                console.log("Server Deleted: " + bnk.id)
                                                reject(false)
                                            }
                                        });
                                    }).catch((error) => {
                                        console.log("Server Failed 2: " + bnk.id)
                                    });
                                }
                            }   
                        }                     
                    } 
                }
            }
        }
    }
    return res.json({success: true, data: true, result: "Done."});
}

exports.syncDataOfKeyPayService = async function(req, res) {
    //Inrease timeout to 2 hours
    if(req != null){
        req.setTimeout(7200000)
    }

    var systemObj = await SystemModel.findOne({code :"KEYPAY"})
    if(systemObj == null){
        return;
    }
    var companies = await CompanyModel.find({system_id: systemObj._id})
    await syncDataOfKeyPayServiceMethod(req, systemObj, companies)
    return res.json({success: true, data: true, result: "Synced KeyPay."});
}

async function syncDataOfKeyPayServiceMethod(req, systemObj, companies){
    for(var i =0; i < companies.length; i++){
        var companyObj = companies[i]
        //0 = Pending, 1 = Active, 2 Inactive
        if(companyObj.is_active != 1){
            continue
        }
        //Sync timesheet
        //Get new token from refresh token system_refresh_token
        if(companyObj.system_refresh_token != null){
            let headers = {
                "Content-Type" : "application/x-www-form-urlencoded"
            }
            let body = {
                grant_type: "refresh_token",
                client_id: process.env.KEYPAY_CLIENT_ID,
                client_secret: process.env.KEYPAY_CLIENT_SECRET,
                refresh_token: companyObj.system_refresh_token
            }
            var formData = querystring.stringify(body);
            var refreshTokenResult = await new Promise((resolve, reject) => {
                            request({url: process.env.KEYPAY_TOKEN_URL, method: 'POST', headers: headers, body: formData}, function (error, res, body) {
                                if (!error && res.statusCode == 200) {
                                    resolve(body);
                                } else {
                                    console.debug(`Cannot get new Access Token:
                                    Company name: ${companyObj.company_name}
                                    URL: ${process.env.KEYPAY_TOKEN_URL}
                                    Body: ${formData}
                                    Response Code: ${res.statusCode}
                                    Response message: ${res.body}`)
                                    reject(error);
                                }
                            });
                    }).catch((error) => {
                        
                    });
            var refreshTokenJson = null
            try {
                refreshTokenJson = JSON.parse(refreshTokenResult);
            } catch (e) {
                refreshTokenJson = null
            }        
           if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
                var date = new Date();
                var firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
                firstDay.addMonths(-1)
                var lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
                //Set to end of day
                lastDay = lastDay.addHours(23)
                var firstDayString = dateFormat(firstDay, "yyyy-mm-dd'T'HH:MM:ss")
                var firstDayStringCashD = dateFormat(firstDay, "yyyy-mm-dd")
                var lastDayString = dateFormat(lastDay, "yyyy-mm-dd'T'HH:MM:ss")

                var lastDayStringCashD = dateFormat(lastDay, "yyyy-mm-dd")

                var xeroTimsheets = new Array();

                var newAccessToken = refreshTokenJson.access_token
                let headers = {
                                Authorization: "Bearer " + newAccessToken,
                                "Accept" : "application/json"
                                }

                let companyUpdatingData = {
                                            system_refresh_token: refreshTokenJson.refresh_token,
                                            "is_fail_system_refresh_token": false
                                        }                            
                //Sync company information
                let urlCompanyInfo = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id
                let companyInfoSystemJson = await requestXeroApi(urlCompanyInfo, headers)

                if(companyInfoSystemJson != null && companyInfoSystemJson.id != null){
                    companyUpdatingData = {
                        ...companyUpdatingData,
                        company_name: companyInfoSystemJson.name,
                        abn: companyInfoSystemJson.abn,
                        email_company: companyInfoSystemJson.contactEmailAddress,
                        phone_company: companyInfoSystemJson.contactPhoneNumber,
                        address: companyInfoSystemJson.addressLine1,
                        state: companyInfoSystemJson.state,
                        region: companyInfoSystemJson.region,
                        postcode: companyInfoSystemJson.postcode
                    }
                }
                //Update company info
                await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                                                    { $set: companyUpdatingData});

                //Get timesheets in current month
                const urlTimesheets = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/timesheet?$filter= StartTime ge '" + firstDayString  +"' and StartTime le '" + lastDayString + "'"
                const timesheetsJsonPromise = requestXeroApi(urlTimesheets, headers)    

                //Get Pay Schedule list 
                const urlPayScheduleList = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/payschedule" 
                const payScheduleListJsonPromise = requestXeroApi(urlPayScheduleList, headers) 
                //Sync deduction category
                const urlDeductionCategoryList = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/deductioncategory" 
                const payDeductionCategoryListJsonPromise = requestXeroApi(urlDeductionCategoryList, headers);
                //Save all locations of company
                const urlLocationsList = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/location" 
                const locationsListJsonPromise = requestXeroApi(urlLocationsList, headers);

                const [timesheetsJson, 
                    payScheduleListJson,
                    payDeductionCategoryListJson,
                    locationsListJson] = await Promise.all([
                        timesheetsJsonPromise, 
                        payScheduleListJsonPromise,
                        payDeductionCategoryListJsonPromise,
                        locationsListJsonPromise
                    ]);

                //Sync pay schedules
                var payScheduleIds = Array()
                if(payScheduleListJson != null) {
                    for(var q = 0; q < payScheduleListJson.length; q++){
                        var paySchedule = payScheduleListJson[q]
                        var conditionSchedule = {
                            "company_id": companyObj._id,
                            "payScheduleId": paySchedule.id
                        }
                        var payScheduleObj = await KeyPayPayScheduleModel.findOne(conditionSchedule)
                        if(payScheduleObj == null){
                            var keypaySchedule = new KeyPayPayScheduleModel();
                            keypaySchedule.company_id = companyObj._id;
                            keypaySchedule.payScheduleId = paySchedule.id;
                            keypaySchedule.name = paySchedule.name;
                            keypaySchedule.frequency = paySchedule.frequency;
                            keypaySchedule.lastPayRun = paySchedule.lastPayRun;
                            keypaySchedule.lastDatePaid = paySchedule.lastDatePaid;
                            payScheduleObj = await keypaySchedule.save()
                        } else {
                            await KeyPayPayScheduleModel.findOneAndUpdate({"_id": payScheduleObj._id}, 
                            { $set: {
                                name : paySchedule.name,
                                frequency : paySchedule.frequency,
                                lastPayRun : paySchedule.lastPayRun,
                                lastDatePaid : paySchedule.lastDatePaid
                                }});
                        }
                        payScheduleIds.push(payScheduleObj._id)
                    }
                }
                //check pay deduction category
                if(payDeductionCategoryListJson != null) {
                    for(var q = 0; q < payDeductionCategoryListJson.length; q++){
                        var deductionCategory = payDeductionCategoryListJson[q]
                        var conditionDeductionCategory = {
                            "company_id": companyObj._id,
                            "deductionId": deductionCategory.id
                        }
                        var deductionCategoryObj = await KeyPayDeductionCategoryModel.findOne(conditionDeductionCategory)
                        if(deductionCategoryObj == null){
                            var deductionCategoryModel = new KeyPayDeductionCategoryModel();
                            deductionCategoryModel.company_id = companyObj._id;
                            deductionCategoryModel.deductionId = deductionCategory.id;
                            deductionCategoryModel.name = deductionCategory.name;
                            deductionCategoryModel.paymentSummaryClassification = deductionCategory.paymentSummaryClassification;
                            deductionCategoryObj = await deductionCategoryModel.save()
                        } else {
                            await KeyPayDeductionCategoryModel.findOneAndUpdate({"_id": deductionCategoryObj._id}, 
                            { $set: {
                                    name : deductionCategory.name,
                                    paymentSummaryClassification : deductionCategory.paymentSummaryClassification
                                }});
                        }
                    }
                }
                //check location list 
                if(locationsListJson != null){
                    for(var k = 0; k < locationsListJson.length; k++){
                        var conditionLocation = {
                            "company_id": companyObj._id,
                            "system_location_id": locationsListJson[k].id,
                            "parent_id": locationsListJson[k].parentId
                        }
                        var locationObj = await KeyPayLocationsModel.findOne(conditionLocation)
                        if(locationObj != null){
                            await KeyPayLocationsModel.findOneAndUpdate({"_id": locationObj._id}, 
                            { $set: {
                                    name: locationsListJson[k].name,
                                    fully_qualified_name: locationsListJson[k].fullyQualifiedName,
                                    is_global: locationsListJson[k].isGlobal
                            }});
                        } else {
                            var keyPayLocation = new KeyPayLocationsModel();
                            keyPayLocation.company_id = companyObj._id;
                            keyPayLocation.system_location_id = locationsListJson[k].id;
                            keyPayLocation.parent_id = locationsListJson[k].parentId;
                            keyPayLocation.name = locationsListJson[k].name;
                            keyPayLocation.fully_qualified_name = locationsListJson[k].fullyQualifiedName;
                            keyPayLocation.is_global = locationsListJson[k].isGlobal;
                            await keyPayLocation.save()
                        }
                    }
                }

                //Sync all employees from KeyPay to CashD
                var lenderOfCompany = null   
                let paymentSystem = null; 
                if(companyObj.payment_system_id != null){
                    paymentSystem = await PaymentSystemModel.findOne({_id: companyObj.payment_system_id})
                } 
                if(!(paymentSystem != null && paymentSystem.code == "MANUAL")){
                    var currentPage = 0;
                    var ITEM_COUNT = 100
                    var hasData = true
                    var lendeLinks = await LenderLinkCompanyModel.aggregate([
                                            {
                                                $match: {
                                                    "company_id": companyObj._id,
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
                    if(lendeLinks.length > 0){
                        lenderOfCompany = lendeLinks[0].lender
                    } 
                }
                var automatcherBSBLive = null
                var automatcherAccountNumberLive = null
                var automatcherBSBTest = null
                var automatcherAccountNumberTest = null
                if(lenderOfCompany != null){
                    var setting = await SettingsModel.findOne({})
                    if(lenderOfCompany.live_receivables_account_number != null){
                        if(setting != null){
                            automatcherBSBLive = await CommonController.decryption(setting.encryption_key, lenderOfCompany.live_receivables_account_bsb)
                            automatcherAccountNumberLive = await CommonController.decryption(setting.encryption_key, lenderOfCompany.live_receivables_account_number)
                        }
                    }
                    if(lenderOfCompany.test_receivables_account_number != null){
                        if(setting != null){
                            automatcherBSBTest = await CommonController.decryption(setting.encryption_key, lenderOfCompany.test_receivables_account_bsb)
                            automatcherAccountNumberTest = await CommonController.decryption(setting.encryption_key, lenderOfCompany.test_receivables_account_number)
                        }
                    }
                }
                //sleep 1s
                await sleep(1000);
                while(hasData){
                    //Get employee list 
                    var urlEmployeesList = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/employee/unstructured?$skip=" + (currentPage*ITEM_COUNT) + "&$top=" +  ITEM_COUNT
                    var employeesListJson = await requestXeroApi(urlEmployeesList, headers)
                    currentPage++;
                    if(employeesListJson == null){
                        break
                    }
                    hasData = employeesListJson.length == ITEM_COUNT

                    
                    //Sync employee (information and payrate)
                    var currentTime = new Date().getTime()
                    for(var k = 0; k < employeesListJson.length; k+=5){
                        var tasks = employeesListJson.slice(k, k + 5).map(async employee => {

                            var locationIds = Array()
                            if(employee.locations != null){
                                var locations = employee.locations.split("|")
                                var locationSystemNames = Array()
                                for(var u = 0; u < locations.length; u++){
                                    locationSystemNames.push(locations[u])
                                }
                            
                                if(locationSystemNames.length > 0){
                                    var locationObjs = await KeyPayLocationsModel.find({
                                        company_id: companyObj._id,
                                        fully_qualified_name: {$in : locationSystemNames}
                                    });
                                    
                                    for(var b = 0; b < locationObjs.length; b++){
                                        locationIds.push(locationObjs[b]._id)
                                    }
                                }
                            }
                            
                            var isSalaryWage = 1
                            if(employee.isEnabledForTimesheets == "Enabled"){
                                isSalaryWage = 2
                            } else if(employee.isEnabledForTimesheets == "Disabled"){
                                isSalaryWage = 1
                            } else if(employee.isEnabledForTimesheets == "EnabledForExceptions"){
                                isSalaryWage = 3
                            }    

                            //Save Pay Schedule to employee
                            var scheduleObjectId = null
                            if(employee.paySchedule != null){
                                for(var q = 0; q < payScheduleListJson.length; q++){
                                    if(payScheduleListJson[q].name === employee.paySchedule){
                                        var scheduleObject = payScheduleListJson[q]
                                        var conditionSchedule = {
                                            "company_id": companyObj._id,
                                            "payScheduleId": scheduleObject.id
                                        }
                                        var payScheduleObj = await KeyPayPayScheduleModel.findOne(conditionSchedule)
                                        scheduleObjectId = payScheduleObj._id
                                        break
                                    }
                                }
                            }

                            var conditionEmployee = {
                                "company_id": companyObj._id,
                                "system_employee_id": employee.id
                            }
                            var employeeObj = await StaffModel.findOne(conditionEmployee)

                            var employeeId = null
                            var tmpEmployeeId = null
                            if(employeeObj != null){
                                employeeId = employeeObj._id
                                
                                //calculate rate per hour
                                var ratePerHour = 0
                                if(employee.rateUnit != null){
                                    if(employee.rateUnit == "Daily"){
                                        ratePerHour = employee.rate/employee.hoursPerDay
                                    } else if(employee.rateUnit == "Hourly"){
                                        ratePerHour = employee.rate
                                    } else if(employee.rateUnit == "Annually"){
                                        ratePerHour = employee.rate/(52*employee.hoursPerWeek)
                                    }
                                }

                                var status = employeeObj.is_active
                                if(employeeObj.is_allow_login_other_system == 0 && employee.status == "Terminated"){
                                    //Only for employee
                                    status = StaffStatus.TERMINATED.value
                                } else {
                                    if(employeeObj.is_active == StaffStatus.TERMINATED.value){
                                        status = StaffStatus.ACTIVE.value
                                    }
                                }
                                
                                //Need to remove this employee on Tmp staff collection
                                const deleteUnregisteredStaff = UnregisteredStaffModel.deleteMany({  "company_id": companyObj._id,
                                                                        "system_employee_id": employee.id});

                                //Update Including Loading Rate
                                var urlPayRateList = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/employee/" + employee.id + "/payrate"
                                var urlPayRateJson = await requestXeroApi(urlPayRateList, headers)
                                
                                var currentRate = employee.rate
                                if(urlPayRateJson != null){
                                    for(var u = 0; u < urlPayRateJson.length; u++){
                                        var payrate = urlPayRateJson[u]
                                        if(payrate != null && payrate.isPrimaryPayCategory == true){
                                            currentRate = payrate.calculatedRate
                                            break
                                        }
                                    }
                                }

                                // //Remove banks which are deleted from KeyPay
                                // const deleteBankAccount = BankAccountModel.deleteMany({staff_id : employeeObj._id, is_from_other_system: true, _id: {$nin: bankIds}})
                                const updateStaff = StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                                    { $set: {
                                            first_name: employee.firstName,
                                            last_name: employee.surname,
                                            fullname: employee.firstName + " " + employee.surname,
                                            keypay_rate_unit: employee.rateUnit,
                                            hours_per_day: employee.hoursPerDay,
                                            hours_per_week: employee.hoursPerWeek,
                                            rate: currentRate,
                                            rate_per_hour: ratePerHour,
                                            salary_wag: isSalaryWage,
                                            automatically_pay_employee: employee.automaticallyPayEmployee,
                                            keypay_pay_schedule_id: scheduleObjectId,
                                            keypay_primary_pay_category: employee.primaryPayCategory,
                                            suburb: employee.postalState,
                                            key_pay_work_types: employee.workTypes,
                                            keypay_location_ids: locationIds,
                                            start_date: employee.startDate,
                                            is_active: status
                                    }});
                                    // is_bank_account_encrypted: true,
                                    // cashd_bank_account_id : cashBankAccountId
                                await Promise.all([updateStaff, deleteUnregisteredStaff])
                            } else {
                                // Add to TMP table
                                var conditionEmployee = {
                                    "company_id": companyObj._id,
                                    "system_employee_id": employee.id
                                }
                                var employeeObj = await UnregisteredStaffModel.findOne(conditionEmployee)
                                if(employeeObj != null){
                                    tmpEmployeeId = employeeObj._id;
                                    await UnregisteredStaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                                    { $set: {
                                            first_name: employee.firstName,
                                            last_name: employee.surname,
                                            fullname: employee.firstName + " " + employee.surname,
                                            email: employee.emailAddress ,
                                            salary_wag: isSalaryWage,
                                            automatically_pay_employee: employee.automaticallyPayEmployee,
                                            keypay_pay_schedule_id: scheduleObjectId,
                                            keypay_primary_pay_category: employee.primaryPayCategory,
                                            suburb: employee.postalState,
                                            key_pay_work_types: employee.workTypes,
                                            keypay_location_ids: locationIds,
                                            start_date: employee.startDate
                                    }});
                                } else {
                                    var keyPayTmpStaff = new UnregisteredStaffModel();
                                    keyPayTmpStaff.company_id = companyObj._id,
                                    keyPayTmpStaff.first_name = employee.firstName,
                                    keyPayTmpStaff.last_name = employee.surname,
                                    keyPayTmpStaff.email = employee.emailAddress,
                                    keyPayTmpStaff.system_user_id = employee.id,
                                    keyPayTmpStaff.system_employee_id = employee.id,
                                    keyPayTmpStaff.fullname = employee.firstName + " " + employee.surname,
                                    keyPayTmpStaff.salary_wag = isSalaryWage,
                                    keyPayTmpStaff.automatically_pay_employee = employee.automaticallyPayEmployee,
                                    keyPayTmpStaff.keypay_pay_schedule_id = scheduleObjectId,
                                    keyPayTmpStaff.keypay_primary_pay_category = employee.primaryPayCategory,
                                    keyPayTmpStaff.suburb = employee.postalState,
                                    keyPayTmpStaff.key_pay_work_types = employee.workTypes,
                                    keyPayTmpStaff.keypay_location_ids = locationIds     
                                    keyPayTmpStaff.start_date = employee.startDate     
                                    var emp = await keyPayTmpStaff.save()
                                    tmpEmployeeId = emp._id
                                }
                            }
                        })
                        await Promise.all(tasks).then( (result) => { });

                        var sub = new Date().getTime() - currentTime;
                        //KeyPay API limit 4 requests/1s
                        if(sub < 1050){
                            await sleep(1050 - sub);
                        }
                        currentTime = new Date().getTime()
                    }
                }

                //Sync bank accounts
                var registeredStaffs = await StaffModel.find({company_id: companyObj._id})
                var curTime = new Date().getTime()
                for(var k = 0; k < registeredStaffs.length; k+=4){
                    var staffTasks = registeredStaffs.slice(k, k + 4).map(async employeeObj => {
                            //Update bank accounts
                            var urlBanksList = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/employee/" + employeeObj.system_employee_id + "/bankaccount"
                            var urlBanksJson = await requestXeroApi(urlBanksList, headers)
                            var bankIds = Array()
                            var cashBankAccountId = null
                            var cashBankAccountTestId = null
                            // if(employeeObj.cashd_bank_account_id != null){
                            //     var b = await BankAccountModel.findOne({_id: employeeObj.cashd_bank_account_id})
                            //     if(b != null){
                            //         cashBankAccountId = b._id
                            //     }
                            // }
                            // if(employeeObj.cashd_bank_account_test_id != null){
                            //     var b = await BankAccountModel.findOne({_id: employeeObj.cashd_bank_account_test_id})
                            //     if(b != null){
                            //         cashBankAccountTestId = b._id
                            //     }
                            // }
                            if(urlBanksJson != null && Array.isArray(urlBanksJson)){
                                for(var u = 0; u < urlBanksJson.length; u++){
                                    var bank = urlBanksJson[u]
                                    if(bank != null && bank.accountNumber != null && bank.accountNumber.length > 0){
                                        var conditionBank = {
                                            "staff_id": employeeObj._id,
                                            "bank_system_id": bank.id
                                        } 
                                        var bankObj = await BankAccountModel.findOne(conditionBank)
                                        var hidenBankNumber = await CommonController.generateBankNumber(bank.accountNumber)
                                        var encryptionBankNumber = await CommonController.encryption(employeeObj.encryption_key, bank.accountNumber)
                                        var encryptionbsbNumber = await CommonController.encryption(employeeObj.encryption_key, bank.bsb)

                                        if(bankObj != null){
                                            await BankAccountModel.findOneAndUpdate({"_id": bankObj._id}, 
                                            { $set: {
                                                    bank_name: "",
                                                    bank_account_name: bank.accountName,
                                                    bank_bsb_number: "",
                                                    bank_bsb_number_encryption: encryptionbsbNumber,
                                                    bank_account_number: hidenBankNumber,
                                                    bank_account_number_encryption: encryptionBankNumber,
                                                    is_from_other_system: true
                                            }});
                                            bankIds.push(bankObj._id)
                                            if(automatcherAccountNumberLive != null 
                                                && automatcherAccountNumberLive == bank.accountNumber
                                                && automatcherBSBLive.replace("-", "") == bank.bsb){
                                                    cashBankAccountId = bankObj._id
                                            }
                                            if(automatcherAccountNumberTest != null 
                                                && automatcherAccountNumberTest == bank.accountNumber
                                                && automatcherBSBTest.replace("-", "") == bank.bsb){
                                                    cashBankAccountTestId = bankObj._id
                                            }
                                        } else {
                                            var bankAccount = new BankAccountModel();
                                            bankAccount.staff_id = employeeObj._id,
                                            bankAccount.bank_system_id = bank.id,
                                            bankAccount.bank_name = "",
                                            bankAccount.bank_account_name = bank.accountName,
                                            bankAccount.bank_bsb_number = "",
                                            bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
                                            bankAccount.bank_account_number = hidenBankNumber,
                                            bankAccount.bank_account_number_encryption = encryptionBankNumber,
                                            bankAccount.is_from_other_system = true,
                                            bankAccount.created_date = new Date()    
                                            var ba = await bankAccount.save()
                                            bankIds.push(ba._id)
                                            if(automatcherAccountNumberLive != null 
                                                && automatcherAccountNumberLive == bank.accountNumber
                                                && automatcherBSBLive.replace("-", "") == bank.bsb){
                                                    cashBankAccountId = ba._id
                                            }
                                            if(automatcherAccountNumberTest != null 
                                                && automatcherAccountNumberTest == bank.accountNumber
                                                && automatcherBSBTest.replace("-", "") == bank.bsb){
                                                    cashBankAccountTestId = ba._id
                                            }
                                        }
                                    }
                                }
                                //Remove banks which are deleted from KeyPay
                                const deleteBankAccount = BankAccountModel.deleteMany({staff_id : employeeObj._id, is_from_other_system: true, _id: {$nin: bankIds}})
                                const updateStaff = StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                                    { $set: {
                                            is_bank_account_encrypted: true,
                                            cashd_bank_account_id : cashBankAccountId,
                                            cashd_bank_account_test_id : cashBankAccountTestId
                                    }});
                                await Promise.all([deleteBankAccount, updateStaff])

                                //Remove double of CashD bank account
                                var removeBanks = await BankInforModel.find({staff_id: employeeObj._id, bank_account_name: new RegExp("CashD", "i"), _id: {$nin: [cashBankAccountId, cashBankAccountTestId]}})
                                if(removeBanks.length > 0){
                                    await sleep(1000);
                                    var timeArrs2 = Array()
                                    for(var b = 0; b < removeBanks.length; b++){
                                        //Use to resolve limitting 5 apis per a second of KeyPay but don't success
                                        if(timeArrs2.length < 4){
                                            timeArrs2.push(new Date().getTime())
                                        } else {
                                            timeArrs2.push(new Date().getTime())
                                            timeArrs2.shift()
                                            var sub = timeArrs2[3] - timeArrs2[0];
                                            if(sub < 1050){
                                                await sleep(1050 - sub);
                                            }
                                        }
                                        var bnk = removeBanks[b]
                                        var url = 'https://api.yourpayroll.com.au/api/v2/business/' + companyObj.system_company_id + '/employee/'+ employeeObj.system_employee_id  +'/bankaccount/' + bnk.bank_system_id
                                        var bankResult = await new Promise((resolve, reject) => {
                                            request({url: url, method: 'DELETE', headers: headers}, function (error, res, body) {
                                                if (error != null) {
                                                    console.log("Server Failed: " + bnk.id)
                                                    resolve(true)
                                                } else {
                                                    console.log("Server Deleted: " + bnk.id)
                                                    reject(false)
                                                }
                                            });
                                        }).catch((error) => {
                                            console.log("Server Failed 2: " + bnk.id)
                                        });
                                        await BankInforModel.findOneAndDelete({_id: bnk._id})                                    
                                    }
                                }
                            }
                    })
                    await Promise.all(staffTasks)
                    var sub = new Date().getTime() - curTime;
                    //KeyPay API limit 4 requests/1s
                    if(sub < 1050){
                        await sleep(1050 - sub);
                    }
                    curTime = new Date().getTime()
                }

                var timesheetExistedOfCurrentMonthConditions = {
                    company_id : companyObj._id,
                    startTime: { $gte: firstDayString },
                    startTime: { $lte: lastDayString }
                }
                var timesheetExistedOfCurrentMonth = await KeyPayTimesheetModel.find(timesheetExistedOfCurrentMonthConditions, {timesheetId: 1});
                var existedTimesheetIds = Array()
                for(var l = 0; l < timesheetExistedOfCurrentMonth.length; l++){
                    existedTimesheetIds.push(timesheetExistedOfCurrentMonth[l].timesheetId)
                }

                if(timesheetsJson != null){
                    for(var m = 0;  m < timesheetsJson.length; m+=10){
                        var timesheeetTasks = timesheetsJson.slice(m, m + 10).map(async timesheet => {
                            var timesheetConditions = {
                                company_id : companyObj._id,
                                timesheetId: timesheet.id
                            }
                            var timesheetExisted = await KeyPayTimesheetModel.findOne(timesheetConditions);
                            
                            if(timesheet.status === "Rejected"){
                                //Update all requests to rejected
                                if(timesheetExisted != null){
                                    await KeyPayTimesheetRequestModel.findOneAndUpdate({"timesheet_id": timesheetExisted._id}, 
                                    { $set: {
                                        status: TimesheetStatus.REJECTED.key
                                    }});
                                }
                            } else {
                                existedTimesheetIds = existedTimesheetIds.filter(function(item) {
                                    return item != timesheet.id
                                })
                                //Calculate:  Total hours and total breaks of each timesheet
                                var startDate = new Date(timesheet.startTime)
                                var endDate = new Date(timesheet.endTime)
                                var workedHours = Math.abs(endDate - startDate) / 36e5

                                var breakHours = 0 
                                if(timesheet.breaks != null && timesheet.breaks.length > 0){
                                    for(var q = 0; q < timesheet.breaks.length; q++){
                                        var bk = timesheet.breaks[q]
                                        var breakStartDate = new Date(bk.startTime)
                                        var breakEndDate = new Date(bk.endTime)
                                        breakHours += Math.abs(breakEndDate - breakStartDate) / 36e5
                                    }
                                }
                                if(workedHours >= 5 && breakHours == 0){
                                    breakHours = 0.5 // default break = 0.5 hour
                                }
                                if(timesheetExisted == null){
                                    var cashDStatus = TimesheetStatus.PENDING.value
                                    if(timesheet.status === "Approved" || timesheet.status === "Processed"){
                                        cashDStatus = TimesheetStatus.APPROVED.value
                                    }
                                    var keypayTimesheet = new KeyPayTimesheetModel();
                                    keypayTimesheet.company_id = companyObj._id;
                                    keypayTimesheet.timesheetId = timesheet.id;
                                    keypayTimesheet.CasdDStatus = cashDStatus;
                                    keypayTimesheet.employeeId = timesheet.employeeId;
                                    keypayTimesheet.startTime = timesheet.startTime;
                                    keypayTimesheet.endTime = timesheet.endTime;
                                    keypayTimesheet.workTypeId = timesheet.workTypeId;
                                    keypayTimesheet.locationId = timesheet.locationId;
                                    keypayTimesheet.breaks = timesheet.breaks;
                                    keypayTimesheet.workedHours = workedHours.toFixed(5),
                                    keypayTimesheet.breakHours = breakHours.toFixed(5),
                                    keypayTimesheet.status = timesheet.status;
                                    keypayTimesheet.fullyQualifiedLocationName = timesheet.fullyQualifiedLocationName;
                                    keypayTimesheet.submittedByUser = timesheet.submittedByUser;
                                    await keypayTimesheet.save()
                                } else {
                                    var cashDStatus = timesheetExisted.CashDStatus
                                    if(timesheet.status === "Approved" || timesheet.status === "Processed"){
                                        if(cashDStatus != TimesheetStatus.APPROVED.value){
                                            cashDStatus = TimesheetStatus.APPROVED.value
                                            //Update all requests with PENDING status of this timesheet to Accepted
                                            await KeyPayTimesheetRequestModel.findOneAndUpdate({"timesheet_id": timesheetExisted._id}, 
                                                { $set: {
                                                    status: TimesheetStatus.ACCEPTED.key
                                                }});
                                        }
                                    } else if (timesheet.status === "Submitted"){
                                        if(cashDStatus != TimesheetStatus.PENDING.value){
                                            cashDStatus = TimesheetStatus.PENDING.value
                                            //Update all requests to PENDING
                                            await KeyPayTimesheetRequestModel.findOneAndUpdate({"timesheet_id": timesheetExisted._id}, 
                                                { $set: {
                                                    status: TimesheetStatus.PENDING.key
                                                }});
                                        }
                                    }
                                    await KeyPayTimesheetModel.findOneAndUpdate({"_id": timesheetExisted._id}, 
                                    { $set: {
                                        CasdDStatus: cashDStatus,
                                        employeeId : timesheet.employeeId,
                                        startTime : timesheet.startTime,
                                        endTime : timesheet.endTime,
                                        workTypeId : timesheet.workTypeId,
                                        locationId : timesheet.locationId,
                                        breaks : timesheet.breaks,
                                        workedHours: workedHours.toFixed(5),
                                        breakHours: breakHours.toFixed(5),
                                        status : timesheet.status,
                                        fullyQualifiedLocationName : timesheet.fullyQualifiedLocationName,
                                        submittedByUser : timesheet.submittedByUser,
                                        }});
                                }
                            }
                        })
                        await Promise.all(timesheeetTasks)
                    }
                }

                if(existedTimesheetIds.length > 0){
                    await KeyPayTimesheetModel.deleteMany({company_id : companyObj._id, timesheetId: {$in: existedTimesheetIds}});
                } 

                const getKeyPayPaySchedules = KeyPayPayScheduleModel.find({company_id: companyObj._id});
                const getStaffs = StaffModel.find({company_id: companyObj._id})
                const getStaffsNotBankAccount = StaffModel.find({company_id: companyObj._id, $or : [
                                                                    {
                                                                        cashd_bank_account_id: null
                                                                    },
                                                                    {
                                                                        cashd_bank_account_test_id: null
                                                                    }
                                                                ]})
                const updateCompany = CompanyModel.findOneAndUpdate({"_id": companyObj._id}, {$set: {last_synced: new Date()}});

                const [
                    keyPayPaySchedules,
                    staffs,
                    staffsNotBankAccount
                ] = await Promise.all([
                    getKeyPayPaySchedules,
                    getStaffs,
                    getStaffsNotBankAccount,
                    updateCompany
                ])
                //General Pay Period default
                for(var h = 0; h < keyPayPaySchedules.length; h++){
                    var schedule = keyPayPaySchedules[h]
                    if(schedule.lastPayRun != null){
                        var lastPayRun = new Date(schedule.lastPayRun)
                        var startDate = lastPayRun.addDays(1)
                        var today = new Date()

                        var diffTime = today.getTime() - startDate.getTime();
                        var diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                        if(diffTime > 0){
                            diffDays = diffDays - 1
                        }

                        var startNewPeriod = null
                        var endNewPeriod = null
                        if(schedule.frequency === "Weekly"){
                            // Week
                            var divDays = parseInt(diffDays/7)
                            if(diffTime < 0){
                                divDays = divDays - 1
                            }
                            startNewPeriod = startDate.addDays(divDays*7).getTime()
                            endNewPeriod = startDate.addDays(divDays*7 + 6).getTime()
                        } else if(schedule.frequency === "Fortnightly"){
                            // 2 Weeks
                            var totalDaysOfPeriod = 7 * 2
                            var divDays = parseInt(diffDays/totalDaysOfPeriod)
                            if(diffTime < 0){
                                divDays = divDays - 1
                            }
                            startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
                            endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
                        } else if(schedule.frequency === "Monthly"){
                            // month
                            var divMonths = monthDiff(today, startDate)
                            
                            startNewPeriod = startDate.addMonths(divMonths).getTime()
                            startDate.addMonths(1)
                            endNewPeriod = startDate.addDays(-1)
                        }
                        
                        if(startNewPeriod != null && endNewPeriod != null){
                            var firstDayString = dateFormat(startNewPeriod, "yyyy-mm-dd")
                            var lastDayString = dateFormat(endNewPeriod, "yyyy-mm-dd")
                            var today = new Date();
                            today.setUTCHours(0, 0, 0, 0)
                            var conditionPeriod = {
                                "company_id": companyObj._id,
                                "start_date":  firstDayString,
                                "end_date":  lastDayString,
                                "keypay_pay_schedule_id": schedule._id
                            }
                            var payPeriod = await PayPeriod.findOne(conditionPeriod)
                            if(payPeriod == null){
                                    var newPayPeriod = new PayPeriod({
                                            company_id: companyObj._id,
                                            start_date: firstDayString,
                                            end_date: lastDayString,
                                            keypay_pay_schedule_id: schedule._id,
                                            pay_calendar_type: schedule.frequency,
                                            type_period: 1,
                                            created_date: new Date()
                                        });
                                    payPeriodObj = await newPayPeriod.save(); 
                            }
                        }
                    }
                }

                //General default periods for each employee
                for(var s = 0; s < staffs.length; s++){
                    var staff = staffs[s]
                    if(staff.keypay_pay_schedule_id == null){
                        continue
                    }
                    var paySchedule = await KeyPayPayScheduleModel.findOne({"_id": staff.keypay_pay_schedule_id})
                    if(paySchedule != null) {
                        //Get current period
                        var today = new Date();
                        today.setUTCHours(0, 0, 0, 0)
                        var conditionPeriod = {
                            "company_id": companyObj._id,
                            "start_date":  {$lte: today},
                            "end_date":  {$gte: today},
                            "keypay_pay_schedule_id": paySchedule._id
                        }
                        //Only get lastest pay period
                        var payPeriods = await PayPeriod.find(conditionPeriod).sort({_id:-1}).limit(1)
                        // var payPeriod =  null
                        if(payPeriods.length > 0){
                            
                            let payPeriod = payPeriods[0]
                            var conditionPayCalculate = {
                                "pay_period_id": payPeriod._id,
                                "staff_id": staff._id
                            }
                            //get pay calculate
                            var payCalculatePromise = PayCalculate.findOne(conditionPayCalculate)
                            //condition period
                            var conditionPeriod = {
                                "_id": {$ne: payPeriod._id},
                                "company_id": companyObj._id,
                                "start_date":  {$lte: today},
                                "end_date":  {$gte: today}
                            }
                            //get pay period
                            var currentPeriodsPromise = PayPeriod.aggregate([
                                {$match : conditionPeriod },
                                {$lookup:
                                {
                                    from: "pay_calculates",
                                    localField: '_id',
                                    foreignField: 'pay_period_id',
                                    as: 'pay_calculate'
                                }
                                },
                                {$unwind : "$pay_calculate"},
                                {$match : {"pay_calculate.staff_id": staff._id}}
                            ]);
                            
                            const [payCalculate, currentPeriods] = await Promise.all([payCalculatePromise, currentPeriodsPromise]);
                            //check null payCalculate
                            if(payCalculate == null){
                                var newPayCalculate = new PayCalculate({
                                    pay_period_id: payPeriod._id,
                                    staff_id: staff._id
                                });
                                await newPayCalculate.save();
                            } 
                            if(currentPeriods.length > 0){
                                for(var v = 0; v < currentPeriods.length; v++){
                                    var p = currentPeriods[v]
                                    if(p.pay_calculate != null && payPeriod != null){
                                        //Update deduction to new pay period, only deductions that are not sent back to the payroll system
                                        await PayDeduction.updateMany({"pay_period_id": p._id, "staff_id": staff._id, is_write_back_system: 0}, 
                                                { $set: {
                                                        "pay_period_id": payPeriod._id
                                                    }
                                                });
                                        const sentDeductionsCountRes = await PayDeduction.countDocuments({"pay_period_id": p._id, "staff_id": staff._id, is_write_back_system: 1})
                                        
                                        if(sentDeductionsCountRes == 0){
                                            //Delete Pay Calculate of that employee when no deductions are sent back to the payroll system
                                            await PayCalculate.deleteMany({_id: p.pay_calculate._id});
                                        }
                                    }
                                }
                            }
                        } 
                        
                    }
                }

                //Set up CashD bank account to KeyPay for employees which don't set up
                if(staffsNotBankAccount.length > 0){
                    var lendeLinks = await LenderLinkCompanyModel.aggregate([
                                                        {
                                                            $match: {
                                                                "company_id": companyObj._id,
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
                    if(lendeLinks.length > 0){
                        var setting = await SettingsModel.findOne({})
                        var lenderOfCompany = lendeLinks[0].lender
                        var bsb = null
                        var bankAccountNumber = null
                        var bsbTest = null
                        var bankAccountNumberTest = null
                        if(lenderOfCompany.live_receivables_account_number != null){
                            if(setting != null){
                                bsb = await CommonController.decryption(setting.encryption_key, lenderOfCompany.live_receivables_account_bsb)
                                bankAccountNumber = await CommonController.decryption(setting.encryption_key, lenderOfCompany.live_receivables_account_number)
                            }
                        }
                        if(lenderOfCompany.test_receivables_account_number != null){
                            if(setting != null){
                                bsbTest = await CommonController.decryption(setting.encryption_key, lenderOfCompany.test_receivables_account_bsb)
                                bankAccountNumberTest = await CommonController.decryption(setting.encryption_key, lenderOfCompany.test_receivables_account_number)
                            }
                        }
                        var bodyJson = null
                        var bodyJsonTest = null
                        if(bankAccountNumber != null){
                            bodyJson = {
                                "accountName": "Live - CashD Transaction Account",//lenderOfCompany.bank_account_name
                                "accountNumber": bankAccountNumber,
                                "accountType": "Electronic",
                                "bsb": bsb.replace("-", ""),
                                "isEmployeeEditable": false,
                                "allocatedPercentage": 0.00000
                            }
                        }
                        if(bankAccountNumberTest != null){
                            bodyJsonTest = {
                                "accountName": "Test - CashD Transaction Account",//lenderOfCompany.bank_account_name
                                "accountNumber": bankAccountNumberTest,
                                "accountType": "Electronic",
                                "bsb": bsbTest.replace("-", ""),
                                "isEmployeeEditable": false,
                                "allocatedPercentage": 0.00000
                            }
                        }
                        for(var z = 0; z < staffsNotBankAccount.length; z++){
                            var staff = staffsNotBankAccount[z]
                            if(bodyJson != null && staff.cashd_bank_account_id == null){
                                //Write ductions back to Xero
                                var urlAddDeduction = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/employee/" + staff.system_employee_id + "/bankaccount"
                                var bankResult = await new Promise((resolve, reject) => {
                                                request({url: urlAddDeduction, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
                                                    if (!error) {
                                                        resolve({statusCode : res.statusCode, body : body});
                                                    } else {
                                                        reject(error);
                                                    }
                                                });
                                        }).catch((error) => {
                                            
                                        });
                                if(bankResult != null && bankResult.statusCode == "200"){
                                    var bank = bankResult.body.result;
                                    var hidenBankNumber = await CommonController.generateBankNumber(bank.accountNumber)
                                    var encryptionBankNumber = await CommonController.encryption(staff.encryption_key, bank.accountNumber)
                                    var encryptionbsbNumber = await CommonController.encryption(staff.encryption_key, bank.bsb)
                                    var bankAccount = new BankAccountModel();
                                            bankAccount.staff_id = staff._id,
                                            bankAccount.bank_system_id = bank.id,
                                            bankAccount.bank_name = "",
                                            bankAccount.bank_account_name = bank.accountName,
                                            bankAccount.bank_bsb_number = "",
                                            bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
                                            bankAccount.bank_account_number = hidenBankNumber,
                                            bankAccount.bank_account_number_encryption = encryptionBankNumber,
                                            bankAccount.is_from_other_system = true ,
                                            bankAccount.created_date = new Date()     
                                    var ba = await bankAccount.save()
                                    await StaffModel.findOneAndUpdate({"_id": staff._id}, 
                                    { $set: {
                                        cashd_bank_account_id: ba._id
                                    }});
                                    staff.cashd_bank_account_id = ba._id
                                }
                            }

                            if(bodyJsonTest != null && staff.cashd_bank_account_test_id == null){
                                //Write ductions back to Xero
                                var urlAddDeduction = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/employee/" + staff.system_employee_id + "/bankaccount"
                                var bankResult = await new Promise((resolve, reject) => {
                                                request({url: urlAddDeduction, method: 'POST', headers: headers, json: bodyJsonTest}, function (error, res, body) {
                                                    if (!error) {
                                                        resolve({statusCode : res.statusCode, body : body});
                                                    } else {
                                                        reject(error);
                                                    }
                                                });
                                        }).catch((error) => {
                                            
                                        });
                                if(bankResult != null && bankResult.statusCode == "200"){
                                    var bank = bankResult.body.result;
                                    var hidenBankNumber = await CommonController.generateBankNumber(bank.accountNumber)
                                    var encryptionBankNumber = await CommonController.encryption(staff.encryption_key, bank.accountNumber)
                                    var encryptionbsbNumber = await CommonController.encryption(staff.encryption_key, bank.bsb)
                                    var bankAccount = new BankAccountModel();
                                            bankAccount.staff_id = staff._id,
                                            bankAccount.bank_system_id = bank.id,
                                            bankAccount.bank_name = "",
                                            bankAccount.bank_account_name = bank.accountName,
                                            bankAccount.bank_bsb_number = "",
                                            bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
                                            bankAccount.bank_account_number = hidenBankNumber,
                                            bankAccount.bank_account_number_encryption = encryptionBankNumber,
                                            bankAccount.is_from_other_system = true,
                                            bankAccount.created_date = new Date()      
                                    var ba = await bankAccount.save()
                                    await StaffModel.findOneAndUpdate({"_id": staff._id}, 
                                    { $set: {
                                        cashd_bank_account_test_id: ba._id
                                    }});
                                    staff.cashd_bank_account_test_id = ba._id
                                }
                            }
                        }
                    }
                }

                //Update payslip history
                var date = new Date();
                //Get history payslip to check Working status of each employee -> go to today
                var endDateStringofPayslip = new Date()

                var hmStartDayPayslipHistoryOfEmployees = {}
                var weeksToCheckPayslipHistory = 4
                for(var k = 0; k < staffs.length; k++){
                    if(staffs[k].weeks_checking_payslip_history > weeksToCheckPayslipHistory){
                        weeksToCheckPayslipHistory = staffs[k].weeks_checking_payslip_history
                    }
                    var dataTmp = new Date()
                    dataTmp = dataTmp.addDays(-1 * staffs[k].weeks_checking_payslip_history * 7)
                    hmStartDayPayslipHistoryOfEmployees[staffs[k].system_employee_id] = dataTmp.getTime()
                } 
                //Decrease number of weeks to get start date
                var startDateP = new Date(date.getFullYear(), date.getMonth(), 1)
                var startDateString = startDateP.addDays(-1 * weeksToCheckPayslipHistory * 7)

                var currentTime = new Date().getTime()

                var urlPayRuns = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/payrun?$filter=DateFinalised+ne+null and ((PayPeriodStarting le datetime'" + startDateString.toISOString().substr(0,19) + "'  and PayPeriodEnding ge datetime'" + startDateString.toISOString().substr(0,19) + "') or (PayPeriodStarting ge datetime'" + startDateString.toISOString().substr(0,19) + "'  and PayPeriodEnding le datetime'" + endDateStringofPayslip.toISOString().substr(0,19) + "') or (PayPeriodStarting le datetime'" + endDateStringofPayslip.toISOString().substr(0,19) + "'  and PayPeriodEnding ge datetime'" + endDateStringofPayslip.toISOString().substr(0,19) + "'))"
                var urlPayRunsJson = await requestXeroApi(urlPayRuns, headers)
                for(var k = 0; k < urlPayRunsJson.length; k+=4){
                        var tasks = urlPayRunsJson.slice(k, k + 4).map(async payrunObj => {
							var payslipIds = Array()
                            //Get Payslip Detail
                            var urlPayslip = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/payrun/" + payrunObj.id + "/payslips"
                            var urlPayslipJson = await requestXeroApi(urlPayslip, headers)
                            if(urlPayslipJson != null){
                                for (employeeId in urlPayslipJson){
                                    if(hmStartDayPayslipHistoryOfEmployees.hasOwnProperty(employeeId)){
                                        var payslip = urlPayslipJson[employeeId]
                                        var payslipObject = await PayslipModel.findOne({company_id: companyObj._id, system_employee_id: employeeId, system_pay_run_id: payrunObj.id, payslip_id: payslip.id});
                                        if(payslipObject == null){
                                            var pl = new PayslipModel();
                                            pl.payslip_id = payslip.id;
                                            pl.company_id = companyObj._id;
                                            pl.system_employee_id = employeeId;
                                            pl.total_hours = payslip.totalHours;
                                            pl.net_earning = payslip.netEarnings;
                                            pl.gross_earnings = payslip.grossEarnings;
                                            pl.system_pay_run_id = payrunObj.id;
                                            pl.system_pay_schedule_id = payrunObj.payScheduleId;
                                            payslipObject = await pl.save()
                                        } else {
                                            await PayslipModel.findOneAndUpdate({"_id": payslipObject._id}, 
                                            { $set: {
                                                total_hours : payslip.totalHours,
                                                net_earning : payslip.netEarnings,
                                                gross_earnings: payslip.grossEarnings,
                                                system_pay_schedule_id : payrunObj.payScheduleId,
                                                modified_at: new Date()
                                            }});
                                        }
                                        payslipIds.push(payslipObject._id)
                                    }
                                }
                            }
                            //Remove other payslips
                            await PayslipModel.deleteMany({company_id: companyObj._id, system_pay_run_id: payrunObj.id, _id: {$nin: payslipIds}})
						})
                        await Promise.all(tasks).then( (result) => { });

                        var sub = new Date().getTime() - currentTime;
                        //KeyPay API limit 4 requests/1s
                        if(sub < 1050){
                            await sleep(1050 - sub);
                        }
                        currentTime = new Date().getTime()
                }
            } else {
                await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                    { $set: {
                            "is_fail_system_refresh_token": true
                    }});
                if(companies != null && companies.length == 1){
                    return false
                }    
            }
        } else {
            await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                    { $set: {
                            "is_fail_system_refresh_token": true
                    }});
            if(companies != null && companies.length == 1){
                    return false
            }        
        }
    }
    return true
}
module.exports.syncDataOfKeyPayServiceMethod = syncDataOfKeyPayServiceMethod;

exports.addDeductionsBackToKeyPay = async function(req, res) {
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    var systemObj = await SystemModel.findOne({code :"KEYPAY"})
    if(systemObj == null){
        return
    }
    
    var arraysEmployeesFail = new Array();
    var company = await CompanyModel.findOne({"_id": new mongoose.Types.ObjectId(req.body.company_id)})
    var keypayDeductionCategoryId = null
    if(company != null){
        if(company.keypay_deduction_category_id != null){
            var deductionCategory = await KeyPayDeductionCategoryModel.findOne({_id: company.keypay_deduction_category_id})
            if(deductionCategory != null){
                keypayDeductionCategoryId = deductionCategory.deductionId;
            } else {
                return res.status(400).json({success: false, result: null, message: 'The field "Deduction Category" is required.', code: 400, errorCode: "REQUIRE_KEYPAY_DEDUCTION_CATEGORY"});
            }
        } else {
            return res.status(400).json({success: false, result: null, message: 'The field "Deduction Category" is required.', code: 400, errorCode: "REQUIRE_KEYPAY_DEDUCTION_CATEGORY"});
        }
    }
    await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, {$set: {is_write_deductions_to_xero: 1}});

    if(company != null && company.system_refresh_token != null){
        let headers = {
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let bodyData = {
            grant_type: "refresh_token",
            client_id: process.env.KEYPAY_CLIENT_ID,
            client_secret: process.env.KEYPAY_CLIENT_SECRET,
            refresh_token: company.system_refresh_token
        }
        var formData = querystring.stringify(bodyData);
        var refreshTokenResult = await new Promise((resolve, reject) => {
                        request({url: process.env.KEYPAY_TOKEN_URL, method: 'POST', headers: headers, body: formData}, function (error, res, body) {
                            if (!error) {
                                resolve(body);
                            } else {
                                reject(error);
                            }
                        });
                }).catch((error) => {
                    
                });
        var refreshTokenJson = null
        try {
            refreshTokenJson = JSON.parse(refreshTokenResult);
        } catch (e) {
            refreshTokenJson = null
        }        
       if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
            //Update new refresh token for company
            const queryUpdateCompany = CompanyModel.findOneAndUpdate({"_id": company._id}, 
                            { $set: {
                                    system_refresh_token: refreshTokenJson.refresh_token
                                }});
            var newAccessToken = refreshTokenJson.access_token

            //Get Payrun
            var urlPayRuns = "https://api.yourpayroll.com.au/api/v2/business/" + company.system_company_id + "/payrun?$filter=DateFinalised+eq+null"
            let headers = {
                Authorization: "Bearer " + newAccessToken,
                "Accept" : "application/json"
            }
            var queryGetPayrun = requestXeroApi(urlPayRuns, headers);

            //Get employees of company
            var queryStaffs = StaffModel.find({company_id: company._id});

            const [payrunResultJson, staffs] = await Promise.all([queryGetPayrun, queryStaffs, queryUpdateCompany]);

            //Create deduction file
            var deductionFile = new DeductionFileModel()
            deductionFile.company_id = company._id
            deductionFile.file_name = "Deduction_File_" + new Date().toISOString().replace(/T/, '_').replace(/\..+/, '') + "_GMT+00"
            deductionFile.deduction_total_amount = 0
            deductionFile.date = new Date()
            var deductionFileObj = await deductionFile.save()  
            var hmDeductionFile = {}

            if(payrunResultJson && payrunResultJson.length > 0){
                for(var i = 0; i < payrunResultJson.length; i++){
                    var payrun = payrunResultJson[i];
                    if(payrun.id != null && payrun.isFinalised == false) {
                        //Get Payrun Detail, has payslips of each employees
                        var urlPayslip = "https://api.yourpayroll.com.au/api/v2/business/" + company.system_company_id + "/payrun/" + payrun.id + "/payslips"
                        var payrunDetailJson = await requestXeroApi(urlPayslip, headers)  
                        
                        if(payrunDetailJson != null){
                            for(var e = 0; e < staffs.length; e++){
                                var staff = staffs[e]
                                var payslip = payrunDetailJson[staff.system_employee_id];
                                if(payslip != null) {
                                    //Get deductions of employee in each pay period
                                    var payrunStartDate = new Date(payrun.payPeriodStarting);
                                    var payrunEndDate = new Date(payrun.payPeriodEnding);
                                    
                                    var midDayTimestamp = (payrunStartDate.getTime() + payrunEndDate.getTime())/2;
                                    var midDay = new Date(midDayTimestamp);
                                    var currentPeriods = await PayPeriod.aggregate([
                                        {$match : { "start_date":  {$lte: midDay},
                                                    "end_date":  {$gte: midDay},
                                                    "company_id" : company._id
                                                }
                                        },
                                        {$lookup:
                                            {
                                            from: "keypay_pay_schedules",
                                            localField: 'keypay_pay_schedule_id',
                                            foreignField: '_id',
                                            as: 'keypay_pay_schedule'
                                            }
                                        },
                                        {$match : {"keypay_pay_schedule.payScheduleId": "" + payrun.payScheduleId}},
                                        {$lookup:
                                        {
                                            from: "pay_calculates",
                                            localField: '_id',
                                            foreignField: 'pay_period_id',
                                            as: 'pay_calculate'
                                        }
                                        },
                                        {$lookup:
                                            {
                                            from: "staffs",
                                            localField: 'pay_calculate.staff_id',
                                            foreignField: '_id',
                                            as: 'staff'
                                            }
                                        },
                                        {$unwind : "$pay_calculate"},
                                        {$unwind : "$staff"},
                                        {$match : {"staff._id": staff._id}},
                                        { $project : {companies: 0} },
                                        { $sort: { type_period: 1} }
                                    ]);

                                    if(currentPeriods.length > 0){
                                        var currentPeriod = currentPeriods[currentPeriods.length - 1];
                                        var payDeductions = await PayDeduction.aggregate([
                                            {$lookup:
                                            {
                                                from: "deductions",
                                                localField: 'deduction_id',
                                                foreignField: '_id',
                                                as: 'deduction'
                                            }
                                            },
                                            {$unwind : "$deduction"},
                                            {$match : { 
                                                        "is_write_back_system" : 0,
                                                        "pay_period_id": currentPeriod._id, 
                                                        "staff_id": currentPeriod.staff._id
                                                    }}         
                                        ]);
                                        
                                        //Get total amount
                                        var totalAmount = 0;
                                        var amount = 0;
                                        var fee = 0;
                                        for(var m = 0; m < payDeductions.length; m++){
                                            totalAmount += payDeductions[m].deduction.total_deduction;
                                            amount += payDeductions[m].deduction.amount
                                            fee += parseFloat(payDeductions[m].deduction.fee_amount.toFixed(2))
                                        }
                                        
                                        if(totalAmount > 0){
                                            var deductionStaff = {}
                                            deductionStaff["" + staff.system_employee_id] = [
                                                {   "amount": totalAmount,
                                                    "deductionCategoryId": keypayDeductionCategoryId,
                                                    "note": "Withdrawals from CashD"
                                                }
                                            ]
                                            var bodyJson = {
                                                "deductions": deductionStaff,
                                                "payRunId": payrun.id,
                                                "replaceExisting": false,
                                                "suppressCalculations": false
                                            }  

                                            //Write ductions back to Xero
                                            headers["Content-Type"] = "application/json";
                                            headers["Accept"] = "application/json";
                                            var urlAddDeduction = "https://api.yourpayroll.com.au/api/v2/business/" + company.system_company_id + "/payrun/" + payrun.id + "/deductions"
                                            var statusCode = await new Promise((resolve, reject) => {
                                                            request({url: urlAddDeduction, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
                                                                if (!error) {
                                                                    resolve(res.statusCode);
                                                                } else {
                                                                    reject(error);
                                                                }
                                                            });
                                                    }).catch((error) => {
                                                        
                                                    });
                                            console.log("mens->" + statusCode)
                                            if(statusCode != null && statusCode == "201"){
                                                //Save to deduction files
                                                var deductionFilePeriods = hmDeductionFile[currentPeriod._id]
                                                if(deductionFilePeriods == null){
                                                    deductionFilePeriods = Array()
                                                }
                                                var deductionFileStaff = new DeductionFileStaffModel()
                                                deductionFileStaff.staff_id = staff._id
                                                deductionFileStaff.staff_fullname = staff.first_name + " " + staff.last_name
                                                deductionFileStaff.deduction_amount = amount
                                                deductionFileStaff.deduction_fee = fee
                                                deductionFileStaff.deduction_total_amount = totalAmount
                                                deductionFileStaff.is_monoova_live_mode = company.is_monoova_live_mode

                                                var ids = new Array();
                                                for(var s=0; s < payDeductions.length; s++){
                                                    ids.push(payDeductions[s]._id);
                                                }
                                                await PayDeduction.updateMany({"_id": {$in: ids}}, 
                                                { $set: {
                                                        is_write_back_system: 1
                                                    }
                                                });

                                                deductionFileStaff.pay_deduction_ids = ids
                                                deductionFilePeriods.push(deductionFileStaff)
                                                hmDeductionFile[currentPeriod._id] = deductionFilePeriods
                                            } else {
                                                arraysEmployeesFail.push(currentPeriod.staff.fullname)
                                            }
                                        }
                                    }
                                }    
                            }
                            
                        }
                    }
                } 
            } else {
                await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, {$set: {is_write_deductions_to_xero: 0}});
                return res.status(400).json({success: false, result: null, message: 'You don\'t have any Payrun to write deductions!', code: 400, errorCode: "REQUIRE_DONT_HAVE_ANY_PAYRUNS"});
            }

            //Add deduction 
            var deductionTotalAmount = 0
            for (var key in hmDeductionFile){
                var deductionFilePeriod = new DeductionFilePeriodModel()
                deductionFilePeriod.deduction_file_id = deductionFileObj._id
                deductionFilePeriod.pay_period_id = key
                deductionFilePeriod.deduction_total_amount = 0
                deductionFilePeriod = await deductionFilePeriod.save()
                
                var deductionFileStaffs = hmDeductionFile[key]
                var totalAmount = 0
                for(var z = 0; z < deductionFileStaffs.length; z++){
                    deductionFileStaff = deductionFileStaffs[z]
                    totalAmount += deductionFileStaff.deduction_total_amount
                    deductionFileStaff.deduction_period_id = deductionFilePeriod._id

                    //update pay_deduction object
                    await PayDeduction.updateMany({"_id": {$in: deductionFileStaff.pay_deduction_ids}}, 
                    { $set: {
                            deduction_file_period_id: deductionFilePeriod._id
                        }
                    });

                    //Save deductionFileStaff
                    deductionFileStaff = await deductionFileStaff.save()
                }
                await DeductionFilePeriodModel.findOneAndUpdate({"_id": deductionFilePeriod._id}, {$set: {deduction_total_amount: totalAmount}});
                deductionTotalAmount += totalAmount
            }
            await DeductionFileModel.findOneAndUpdate({"_id": deductionFileObj._id}, {$set: {deduction_total_amount: deductionTotalAmount}});

        }

        //get employer list and push to each employer
        var employers = await StaffModel.find({company_id: company._id, is_allow_login_other_system: 1}, {_id:1})
        var employerIds = new Array()
        for (var i = 0; i < employers.length; i++){
            employerIds.push(employers[i]._id)
        }
        var tokens = await DeviceModel.find({staff_id: {$in : employerIds}}, {device_token : 1, os: 1, _id : 0})
        var arrayAndroidTokens = new Array()
        var arrayIOSTokens = new Array()
        for (var i = 0; i < tokens.length; i++){
            if(tokens[i].os == 1){
                arrayIOSTokens.push(tokens[i].device_token)
            } else {
                arrayAndroidTokens.push(tokens[i].device_token)
            }
        }    
        await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, {$set: {is_write_deductions_to_xero: 0}});
        if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
            var title = "CashD"
            var body = "Added deductions to back KeyPay successfully"
            await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "KEYPAY", "", "WRITE_DEDUCTIONS", "", "", "", JSON.stringify(arraysEmployeesFail))
        } 
        
        return res.json({success: true, result: {fail_employees_list: arraysEmployeesFail} , message: 'Write deductions successfully.', code: 200});
    } else {
        await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, {$set: {is_write_deductions_to_xero: 0}});
        return res.status(400).json({success: false, result: null, message: 'You don\'t have any Payrun to write deductions!', code: 400, errorCode: "REQUIRE_DONT_HAVE_ANY_PAYRUNS"});
    }   
}

exports.addDeductionsBackToKeyPayOnePayPeriod = async function(req, res) {
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.body.pay_period_id){
        return res.status(400).json({success: false, result: null, message: 'The field "pay period id" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD_ID"});
    }
    if(req.body.is_prevent_withdrawals == null){
        return res.status(400).json({success: false, result: null, message: 'The field "is_prevent_withdrawals" is required.', code: 400, errorCode: "REQUIRE_IS_PREVENT_WITHDRAWALS"});
    } 
    var company = await CompanyModel.findOne({"_id": new mongoose.Types.ObjectId(req.body.company_id)})
    if(company != null){
        var userId = req.user_id
        if(req.is_admin == 0){
            //Don't be admin
            var employer = await StaffModel.findOne({user_id: userId, company_id: company._id})
            if(employer == null || (employer != null && employer.is_allow_login_other_system == 0)){
                return res.status(400).json({success: false, result: null, message: 'You don\'t have permission to make this feature(Only employer).', code: 400, errorCode: "REQUIRE_PERMISSION_EMPLOYER"});
            }
        }
        return await runDeductionsBackToKeyPayOnePayPeriod(res, company, new mongoose.Types.ObjectId(req.body.pay_period_id), req.body.is_prevent_withdrawals)
    }
    return res.status(400).json({success: false, result: null, message: 'The field "company id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
}

exports.addDeductionsBackToKeyPayOnePayPeriodByEmployee = async function(req, res) {
    //type = AUTO / MANUALLY
    if(!req.body.type){
        return res.status(400).json({success: false, result: null, message: 'The field "type" is AUTO or MANUALLY.', code: 400, errorCode: "REQUIRE_TYPE"});
    }
    if(!req.body.deduction_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }
    if(!req.body.pay_period_id){
        return res.status(400).json({success: false, result: null, message: 'The field "pay period id" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD_ID"});
    } 
    var staff = await StaffModel.findOne({"_id": new mongoose.Types.ObjectId(req.body.deduction_staff_id)})
    if(staff != null){
        var company = await CompanyModel.findOne({"_id": staff.company_id})
        var userId = req.user_id
        if(req.is_admin == 0){
            //Don't be admin
            var employer = await StaffModel.findOne({user_id: userId, company_id: company._id})
            if(employer == null || (employer != null && employer.is_allow_login_other_system == 0)){
                return res.status(400).json({success: false, result: null, message: 'You don\'t have permission to make this feature(Only employer).', code: 400, errorCode: "REQUIRE_PERMISSION_EMPLOYER"});
            }
        }
        return await runDeductionsBackToKeyPayOnePayPeriod(res, company, new mongoose.Types.ObjectId(req.body.pay_period_id), false, false, staff._id, req.body.type)
    }
    return res.status(400).json({success: false, result: null, message: 'The field "staff id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
}

async function runDeductionsBackToKeyPayOnePayPeriod(res, company, payPeriodId, isPreventWithdrawals, isRunByScheduler = false, ownerStaffId = null, deductionType = "AUTO") { 
    var arraysEmployeesFail = new Array();
	var systemObj = await SystemModel.findOne({code :"KEYPAY"})
    if(systemObj == null){
        if(isRunByScheduler){
            return
        } else {
            return res.status(400).json({success: false, result: null, message: 'The field "System" is required.', code: 400, errorCode: "REQUIRE_NOT_FOUND_SYSTEM"});
        }
    }
    //await CompanyModel.findOneAndUpdate({"_id": company._id}, {$set: {is_write_deductions_to_xero: 1}});
    var employers = new Array()
    var payPeriodString = ""
    if(isRunByScheduler){
        employers = await StaffModel.aggregate([
                        {$match: {  "company_id": company._id,
                                    "is_allow_login_other_system" : 1
                                }
                        },
                        {$lookup:
                        {
                            from: "users",
                            localField: 'user_id',
                            foreignField: '_id',
                            as: 'user'
                        }
                        },
                        {$unwind : "$user"}
        ]);
        var pp = await PayPeriod.findOne({_id: payPeriodId})
        if(pp != null){
            payPeriodString = '[Pay Period ' + new Date(pp.start_date).toISOString().substr(0,10).replace("-", "/").replace("-", "/") + " - " + new Date(pp.end_date).toISOString().substr(0,10).replace("-", "/").replace("-", "/") + ']'
        }
    }

	if(company.keypay_deduction_category_id != null && company.keypay_deduction_category_fee_id != null){
        var deductionCategory = await KeyPayDeductionCategoryModel.findOne({_id: company.keypay_deduction_category_id})
        if(deductionCategory != null){
            keypayDeductionCategoryId = deductionCategory.deductionId;
        } else {
            if(isRunByScheduler){
                await PayPeriod.findOneAndUpdate({"_id": payPeriodId}, {$set: {is_scheduler_run_deduction: true}});
                //Send mail to employers
                if(employers.length > 0){
                    var subject = payPeriodString + ' URGENT: Deduction Category Type error'
                    var emails = new Array()
                    for(var s = 0; s < employers.length; s++){
                        if(emails.indexOf(employers[s].user.email) == -1){
                            emails.push(employers[s].user.email)
                            await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                        }
                    }
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.system_code = "KEYPAY"
                    alertNotifications.type = "WRITE_DEDUCTIONS_ERROR"
                    alertNotifications.type_name = "Deduction"
                    alertNotifications.entity_name = company.company_name
                    alertNotifications.from = "SYSTEM"
                    alertNotifications.content = subject
                    alertNotifications.created_date = new Date()
                    await alertNotifications.save()
                }
                return
            } else {
                return res.status(400).json({success: false, result: null, message: 'The field "Deduction Category" is required.', code: 400, errorCode: "REQUIRE_KEYPAY_DEDUCTION_CATEGORY"});
            }
        }
        var deductionCategoryFee = await KeyPayDeductionCategoryModel.findOne({_id: company.keypay_deduction_category_fee_id})
        if(deductionCategoryFee != null){
            keypayDeductionCategoryFeeId = deductionCategoryFee.deductionId;
        } else {
            if(isRunByScheduler){
                await PayPeriod.findOneAndUpdate({"_id": payPeriodId}, {$set: {is_scheduler_run_deduction: true}});
                //Send mail to employers
                if(employers.length > 0){
                    var subject = payPeriodString + ' URGENT: Deduction Category Type error'
                    var emails = new Array()
                    for(var s = 0; s < employers.length; s++){
                        if(emails.indexOf(employers[s].user.email) == -1){
                            emails.push(employers[s].user.email)
                            await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                        }
                    }
                }
                return
            } else {
                return res.status(400).json({success: false, result: null, message: 'The field "Deduction Category" is required.', code: 400, errorCode: "REQUIRE_KEYPAY_DEDUCTION_CATEGORY"});
            }
        }
    } else {
        if(isRunByScheduler){
            await PayPeriod.findOneAndUpdate({"_id": payPeriodId}, {$set: {is_scheduler_run_deduction: true}});
            //Send mail to employers
            if(employers.length > 0){
                var subject = payPeriodString + ' URGENT: Deduction Category Type error'
                var emails = new Array()
                for(var s = 0; s < employers.length; s++){
                    if(emails.indexOf(employers[s].user.email) == -1){
                        emails.push(employers[s].user.email)
                        await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                    }
                }
            }
            return
        } else {
            return res.status(400).json({success: false, result: null, message: 'The field "Deduction Category" is required.', code: 400, errorCode: "REQUIRE_KEYPAY_DEDUCTION_CATEGORY"});
        }
    }
		
    if(company != null && company.system_refresh_token != null){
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
        //funding_type = FEE / CAPITAL / BOTH
        var fundingType = "FEE"
        if(lender.monoova_account_type == "SUPPER_LENDER"){
            if(lender.funding_type == "SELF_FINANCED"){
                fundingType = "FEE"
            } else if(lender.funding_type == "CASHD_FINANCED" || lender.funding_type == "EXTERNAL_FINANCED"){
                fundingType = "BOTH"
            }
        }

        // var lenderPay = lender
        // if(lender.parent_id != null){
        //     lenderPay = await LenderModel.findOne({_id: lender.parent_id})
        // }
        // if(!lenderPay.is_cashd){
        //     return res.status(400).json({success: false, result: null, message: 'Lender must be CashD for now.', code: 112, errorCode: "DEDUCTION_REQUIRE_CASHD_LENDER"});
        // }

        let headers = {
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let bodyData = {
            grant_type: "refresh_token",
            client_id: process.env.KEYPAY_CLIENT_ID,
            client_secret: process.env.KEYPAY_CLIENT_SECRET,
            refresh_token: company.system_refresh_token
        }
        var formData = querystring.stringify(bodyData);
        var refreshTokenResult = await new Promise((resolve, reject) => {
                        request({url: process.env.KEYPAY_TOKEN_URL, method: 'POST', headers: headers, body: formData}, function (error, res, body) {
                            if (!error) {
                                resolve(body);
                            } else {
                                reject(error);
                            }
                        });
                }).catch((error) => {
                    
                });
        var refreshTokenJson = null
        try {
            refreshTokenJson = JSON.parse(refreshTokenResult);
        } catch (e) {
            refreshTokenJson = null
        } 
       if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
            //Update new refresh token for company
            await CompanyModel.findOneAndUpdate({"_id": company._id}, 
                                    { $set: {
                                            system_refresh_token: refreshTokenJson.refresh_token
                                        }});
            var newAccessToken = refreshTokenJson.access_token

            //Get Period pay
            var payPeriods = await PayPeriod.aggregate([
                {
                    $match : { "_id": payPeriodId}
                },
                {$lookup:
                    {
                        from: "keypay_pay_schedules",
                        localField: 'keypay_pay_schedule_id',
                        foreignField: '_id',
                        as: 'keypay_pay_schedule'
                    }
                },
                {$unwind : "$keypay_pay_schedule"}
            ]);

            var currentPeriod = null
            if(payPeriods.length > 0){
                currentPeriod = payPeriods[0]
            } else {
                if(isRunByScheduler){
                    return
                } else {
                    return res.status(400).json({success: false, result: null, message: 'The field "pay period" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD"});
                }
            }

            if(isRunByScheduler){
                var isSchedulerRun = currentPeriod.is_scheduler_run_deduction;
                await PayPeriod.findOneAndUpdate({"_id": currentPeriod._id}, {$set: {is_scheduler_run_deduction: true}});
                if(isSchedulerRun == true){
                    return
                }
            }

            //Save status of running deduction, should block until the deduction running complete
            await PayPeriod.findOneAndUpdate({"_id": currentPeriod._id}, {$set: {is_running_deductions: true}});

            var midDate = new Date((new Date(currentPeriod.start_date).getTime() + new Date(currentPeriod.end_date).getTime())/2)
            var startDatePayrun = new Date(currentPeriod.start_date)

            //Get Payrun
            // var urlPayRuns = "https://api.yourpayroll.com.au/api/v2/business/" + company.system_company_id + "/payrun?$filter=DateFinalised+eq+null and PayPeriodStarting le datetime'" + midDate.toISOString().substr(0,19) + "'  and PayPeriodEnding ge datetime'" + midDate.toISOString().substr(0,19) + "' and PayCycle/Id eq " + currentPeriod.keypay_pay_schedule.payScheduleId
            var urlPayRuns = "https://api.yourpayroll.com.au/api/v2/business/" + company.system_company_id + "/payrun?$filter=DateFinalised+eq+null and PayPeriodStarting eq datetime'" + startDatePayrun.toISOString().substr(0,19) + "' and PayCycle/Id eq " + currentPeriod.keypay_pay_schedule.payScheduleId
            let headers = {
                Authorization: "Bearer " + newAccessToken,
                "Accept" : "application/json"
            }
            var payrunResultJson = await requestXeroApi(urlPayRuns, headers)

            //Get employees of company
            var payCalculateConditions = { "pay_period_id" : currentPeriod._id }
            if(ownerStaffId != null){
                payCalculateConditions["staff_id"] = ownerStaffId
            }
            var payCalculates = await PayCalculate.aggregate([
                {$match: payCalculateConditions},
                {$lookup:
                    {
                      from: "staffs",
                      let : {
                          "staff_id": "$staff_id"
                        },
                      pipeline: [
                                      { "$match": { "$expr": { 
                                                        "$and": [
                                                            {
                                                                "$eq": [ "$_id", "$$staff_id" ]
                                                            }
                                                        ]
                                      } } },
                                    {$lookup:
                                        {
                                            from: "bank_infors",
                                            "let": { "cashd_bank_account_id": "$cashd_bank_account_id"},
                                            "pipeline": [
                                                    { "$match": { "$expr": { 
                                                        "$and": [
                                                            {
                                                                "$eq": [ "$_id", "$$cashd_bank_account_id" ]
                                                            }
                                                        ]
                                                    } } }
                                                ],
                                            as: 'bank_infors'
                                        }														
                                    },
                                    {$lookup:
                                        {
                                            from: "bank_infors",
                                            "let": { "cashd_bank_account_test_id": "$cashd_bank_account_test_id"},
                                            "pipeline": [
                                                    { "$match": { "$expr": { 
                                                        "$and": [
                                                            {
                                                                "$eq": [ "$_id", "$$cashd_bank_account_test_id" ]
                                                            }
                                                        ]
                                                    } } }
                                                ],
                                            as: 'bank_test_infors'
                                        }														
                                    }
                                ],
                      as: 'staff'
                    },
                },
                {$unwind: "$staff"},	  
                {$lookup:
                        {
                          from: "pay_deductions",
                          let : {
                              "pay_period_id": "$pay_period_id",
                              "staff_id": "$staff_id"
                            },
                          pipeline: [
                                          {
                                            "$match": {
                                              "$expr": {
                                                "$and": [
                                                  {
                                                    "$eq": ["$pay_period_id", "$$pay_period_id"]
                                                  },
                                                  {
                                                    "$eq": ["$staff_id", "$$staff_id"]
                                                  },
                                                  {
                                                    "$eq": ["$is_write_back_system", 0]
                                                  },
                                                  {
                                                    "$eq": ["$is_monoova_live_mode", company.is_monoova_live_mode]
                                                  }
                                                ]
                                              }
                                            }
                                          },
                                        {$lookup:
                                            {
                                                from: "deductions",
                                                "let": { "deduction_id": "$deduction_id"},
                                                "pipeline": [
                                                        { "$match": { "$expr": { 
                                                            "$and": [
                                                                {
                                                                    "$eq": [ "$_id", "$$deduction_id" ]
                                                                }
                                                            ]
                                                        } } }
                                                    ],
                                                as: 'deduction'
                                            }														
                                        },
                                        {$unwind : "$deduction"}
                                    ],
                          as: 'pay_deductions'
                        },
                    },
                {$addFields: {
                                "total_amount_unsent": {
                                        "$sum": "$pay_deductions.deduction.amount"
                                },
                                "total_fee_unsent": {
                                        "$sum": "$pay_deductions.deduction.fee_amount"
                                },
                                "total_deductions_unsent": {
                                    "$sum": "$pay_deductions.deduction.total_deduction"
                                }
                            }
                },
                {$project : {astute_rate: 0, xero_salary_earnings_rates:0, working_days_of_week:0} },
                {$match : {"total_amount_unsent": {$gt: 0}}}
            ]);

            if(payrunResultJson && payrunResultJson.length > 0){
                var deductionFilePeriod = new DeductionFilePeriodModel()
                deductionFilePeriod.pay_period_id = currentPeriod._id
                deductionFilePeriod.deduction_total_amount = 0
                deductionFilePeriod.created_date = new Date()
                deductionFilePeriod = await deductionFilePeriod.save()

                var deductionTotalAmount = 0
                for(var i = 0; i < payrunResultJson.length; i++){
                    var payrun = payrunResultJson[i];
                    if(payrun.id != null && payrun.isFinalised == false) {
                        var needToRecalculatePayrun = false
                        //Get Payrun Detail, has payslips of each employees
                        var urlPayslip = "https://api.yourpayroll.com.au/api/v2/business/" + company.system_company_id + "/payrun/" + payrun.id + "/payslips"
                        var payrunDetailJson = await requestXeroApi(urlPayslip, headers)  
                        
                        if(payrunDetailJson != null){

                            var payCalculateChunks = new Array()
                            var chunk = 100
                            for (var h = 0; h < payCalculates.length; h += chunk) {
                                payCalculateChunks.push(payCalculates.slice(h, h + chunk));
                            }

                            // var curTime2 = new Date().getTime()
                            for(var e = 0; e < payCalculateChunks.length; e+=2){
                                var ddTasks = payCalculateChunks.slice(e, e + 2).map(async payCalculateChunk => {
                                    
                                    var deductionStaff = {}
                                    var errorEmployeeIds = Array()

                                    for(var h = 0; h < payCalculateChunk.length; h++){
                                        var payCalculate = payCalculateChunk[h]
                                        var staff = payCalculate.staff

                                        var paydeductionIds = Array()
                                        payCalculate.pay_deductions.forEach(it => {
                                            paydeductionIds.push(it._id)
                                        })

                                        var bankInforObjects = null
                                        if(company.is_monoova_live_mode){
                                            bankInforObjects = staff.bank_infors
                                        } else {
                                            bankInforObjects = staff.bank_test_infors
                                        }
                                        if(bankInforObjects != null && bankInforObjects.length > 0){
                                            var bankObject = bankInforObjects[0]
                                            var automatcherBSBLive = null
                                            var automatcherAccountNumberLive = null
                                            if(bankObject != null){
                                                automatcherBSBLive = await CommonController.decryption(staff.encryption_key, bankObject.bank_bsb_number_encryption)
                                                automatcherAccountNumberLive = await CommonController.decryption(staff.encryption_key, bankObject.bank_account_number_encryption)
                                            }

                                            var payslip = payrunDetailJson[staff.system_employee_id];
                                            if(payslip != null) {
                                                //Get total amount
                                                
                                                if(automatcherBSBLive != null && automatcherAccountNumberLive != null){
                                                    var deductionMappingAdvance = null
                                                    var deductionMappingFee = null
                                                    var deductionBody = Array()
                                                    // if(fundingType == "CAPITAL" || fundingType == "BOTH"){
                                                        /*var mappings = await DeductionMappingModel.find({}).sort({ created_date: -1 }).limit(1);
                                                        var mappingNo = 0
                                                        if(mappings.length > 0){
                                                            mappingNo = mappings[0].mapping_no + 1;
                                                        } 
                                                        var deductionMapping = new DeductionMappingModel();
                                                        deductionMapping.mapping_no = mappingNo;
                                                        deductionMapping.reference_code = "DC35"
                                                        deductionMapping.staff_id = staff._id;
                                                        deductionMapping.pay_period_id = currentPeriod._id;
                                                        deductionMapping.pay_deduction_ids = paydeductionIds;
                                                        deductionMapping.created_date = new Date;
                                                        deductionMappingAdvance = await deductionMapping.save();
                                                        payCalculateChunk[h].deduction_mapping_advance_id = deductionMappingAdvance._id
                                                        do {
                                                            var ct = await DeductionMappingModel.countDocuments({mapping_no: mappingNo})
                                                            if(ct > 1){
                                                                mappings = await DeductionMappingModel.find({}).sort({ created_date: -1 }).limit(1);
                                                                if(mappings.length > 0){
                                                                    mappingNo = mappings[0].mapping_no + 1;
                                                                } 
                                                                await DeductionMappingModel.findOneAndUpdate({
                                                                            "_id": deductionMappingAdvance._id
                                                                        }, {
                                                                            $set: {
                                                                                mapping_no: mappingNo
                                                                            }
                                                                })
                                                            }
                                                        } while (ct > 1);

                                                        var serverIdentify = process.env.PORT.toString().charAt(0)*/

                                                        deductionBody.push({  
                                                                "amount": payCalculate.total_amount_unsent,
                                                                "deductionCategoryId": keypayDeductionCategoryId,
                                                                "note": "[CashD] Cash amount drawn",
                                                                "payTo":"BankAccount",
                                                                "payToBankAccountBSB" : automatcherBSBLive.replace("-", ""),
                                                                "payToBankAccountNumber" : automatcherAccountNumberLive
                                                                //"paymentReference": "DC35" + "." + serverIdentify + "." + mappingNo.toString()
                                                        })
                                                    // } else {
                                                    //     deductionBody.push({  
                                                    //             "amount": amount,
                                                    //             "deductionCategoryId": keypayDeductionCategoryId,
                                                    //             "note": "[CashD] Cash amount drawn"
                                                    //     })
                                                    // }
                                                    
                                                    // if(fundingType == "FEE" || fundingType == "BOTH"){
                                                        /*var mappings = await DeductionMappingModel.find({}).sort({ created_date: -1 }).limit(1);
                                                        var mappingNo = 0
                                                        if(mappings.length > 0){
                                                            mappingNo = mappings[0].mapping_no + 1;
                                                        } 
                                                        var deductionMapping = new DeductionMappingModel();
                                                        deductionMapping.mapping_no = mappingNo;
                                                        deductionMapping.reference_code = "DF36"
                                                        deductionMapping.staff_id = staff._id;
                                                        deductionMapping.pay_period_id = currentPeriod._id;
                                                        deductionMapping.pay_deduction_ids = paydeductionIds;
                                                        deductionMapping.created_date = new Date;
                                                        deductionMappingFee = await deductionMapping.save();
                                                        payCalculateChunk[h].deduction_mapping_fee_id = deductionMappingFee._id
                                                        do {
                                                            var ct = await DeductionMappingModel.countDocuments({mapping_no: mappingNo})
                                                            if(ct > 1){
                                                                mappings = await DeductionMappingModel.find({}).sort({ created_date: -1 }).limit(1);
                                                                if(mappings.length > 0){
                                                                    mappingNo = mappings[0].mapping_no + 1;
                                                                } 
                                                                await DeductionMappingModel.findOneAndUpdate({
                                                                            "_id": deductionMappingFee._id
                                                                        }, {
                                                                            $set: {
                                                                                mapping_no: mappingNo
                                                                            }
                                                                })
                                                            }
                                                        } while (ct > 1);

                                                        var serverIdentify = process.env.PORT.toString().charAt(0)*/

                                                        deductionBody.push({   
                                                                "amount": payCalculate.total_fee_unsent,
                                                                "deductionCategoryId": keypayDeductionCategoryFeeId,
                                                                "note": "[CashD] Fee amount charged",
                                                                "payTo":"BankAccount",
                                                                "payToBankAccountBSB" : automatcherBSBLive.replace("-", ""),
                                                                "payToBankAccountNumber" : automatcherAccountNumberLive
                                                                //"paymentReference": "DF36" + "." + serverIdentify + "." + mappingNo.toString()
                                                        })
                                                    // } else {
                                                    //     deductionBody.push({   
                                                    //             "amount": fee,
                                                    //             "deductionCategoryId": keypayDeductionCategoryFeeId,
                                                    //             "note": "[CashD] Fee amount charged"
                                                    //     })
                                                    // }
                                                    
                                                    deductionStaff["" + staff.system_employee_id] = deductionBody

                                                } else {
                                                    arraysEmployeesFail.push(staff.fullname + ": Matching CashD's bank account could not be found")
                                                    errorEmployeeIds.push(staff.system_employee_id)
                                                }  
                                            } else {
                                                arraysEmployeesFail.push(staff.fullname + ": Not this employee found on PayRun")
                                                errorEmployeeIds.push(staff.system_employee_id)
                                            }
                                        } else {
                                            arraysEmployeesFail.push(staff.fullname + ": Matching CashD's bank account could not be found")
                                            errorEmployeeIds.push(staff.system_employee_id)
                                        }
                                    }

                                    var excuteSuccessfully = false
                                    if(Object.keys(deductionStaff).length > 0){
                                        do {
                                            //Write deductions
                                            var bodyJson = {
                                                "deductions": deductionStaff,
                                                "payRunId": payrun.id,
                                                "replaceExisting": false,
                                                "suppressCalculations": true
                                            }
                                            
                                            if(deductionType == "AUTO"){
                                                //Write ductions back to Key
                                                headers["Content-Type"] = "application/json";
                                                headers["Accept"] = "application/json";
                                                var urlAddDeduction = "https://api.yourpayroll.com.au/api/v2/business/" + company.system_company_id + "/payrun/" + payrun.id + "/deductions"
                                                var result = await new Promise((resolve, reject) => {
                                                                request({url: urlAddDeduction, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
                                                                    if (!error) {
                                                                        resolve({code: res.statusCode, body: body});
                                                                    } else {
                                                                        resolve(error);
                                                                    }
                                                                });
                                                        }).catch((error) => {
                                                            
                                                        });
                                            }
                                            if(deductionType != "AUTO" || (result.code != null && result.code == "201")){
                                                excuteSuccessfully = true
                                                needToRecalculatePayrun = true
                                                //Save to deduction staffs
                                                for (const pcElement of payCalculateChunk) {
                                                    if(errorEmployeeIds.indexOf(pcElement.staff.system_employee_id) == -1){
                                                        
                                                        var deductionFileStaff = new DeductionFileStaffModel()
                                                        deductionFileStaff.deduction_period_id = deductionFilePeriod._id
                                                        deductionFileStaff.staff_id = pcElement.staff._id
                                                        deductionFileStaff.staff_fullname = pcElement.staff.first_name + " " + pcElement.staff.last_name
                                                        deductionFileStaff.deduction_amount = pcElement.total_amount_unsent
                                                        deductionFileStaff.deduction_fee = pcElement.total_fee_unsent
                                                        deductionFileStaff.deduction_total_amount = pcElement.total_deductions_unsent
                                                        deductionFileStaff.is_monoova_live_mode = company.is_monoova_live_mode
                                                        const deductionFileStaffQuery = deductionFileStaff.save()

                                                        deductionTotalAmount += pcElement.total_deductions_unsent

                                                        //Update flag which is writen back to xero
                                                        var ids = new Array();
                                                        for(var s=0; s < pcElement.pay_deductions.length; s++){
                                                            ids.push(pcElement.pay_deductions[s]._id);
                                                        }
                                                        const payDeductionQuery =  PayDeduction.updateMany({"_id": {$in: ids}}, 
                                                        { $set: {
                                                                is_write_back_system: 1
                                                            }
                                                        });
                                                        //0: Pending, 1: Success, 2: Failed
                                                        const payCalculateQuery =  PayCalculate.findOneAndUpdate({staff_id: pcElement.staff._id, pay_period_id: currentPeriod._id}, 
                                                        { $set: {
                                                            deduction_status: 1
                                                            }
                                                        });
                                                        await Promise.all([deductionFileStaffQuery, payDeductionQuery, payCalculateQuery])
                                                    }
                                                }
                                            } else {
                                                var cannotDefineError = false
                                                if(result.body != null && result.body.modelState != null){
                                                    var errorModel = result.body.modelState
                                                    var errorDeductions = null
                                                    if(errorModel["deductions"]){
                                                        errorDeductions = errorModel["deductions"]
                                                    } else if(errorModel["payTo"]){
                                                        errorDeductions = errorModel["payTo"]
                                                    } else if(errorModel["payToBankAccountNumber"]){
                                                        errorDeductions = errorModel["payToBankAccountNumber"]
                                                    }
                                                    if(errorDeductions != null && errorDeductions.length > 0){
                                                        for (const element of errorDeductions) {
                                                            if(element.startsWith("Employee[")){
                                                                var systemEmployeeId = element.substring(
                                                                    element.indexOf("[") + 1, 
                                                                    element.indexOf("]")
                                                                );
                                                                var errorMessage = element.substring(
                                                                    element.indexOf(" - ") + 3, 
                                                                    element.length
                                                                );
                                                                if(systemEmployeeId != null){
                                                                    if(errorEmployeeIds.indexOf(systemEmployeeId) == -1){
                                                                        for (const pcElement of payCalculateChunk) {
                                                                            if(pcElement.staff.system_employee_id === systemEmployeeId){
                                                                                arraysEmployeesFail.push(pcElement.staff.fullname + " : " + errorMessage)
                                                                                //Remove from body and then re-write with other persons
                                                                                delete deductionStaff[systemEmployeeId]
                                                                                //Add to tmp array and don't allow to appear double in respond
                                                                                errorEmployeeIds.push(systemEmployeeId)

                                                                                /*if(pcElement.deduction_mapping_advance_id != null){
                                                                                    await DeductionMappingModel.findByIdAndDelete({_id: pcElement.deduction_mapping_advance_id});
                                                                                }
                                                                                if(pcElement.deduction_mapping_fee_id != null){
                                                                                    await DeductionMappingModel.findByIdAndDelete({_id: pcElement.deduction_mapping_fee_id});
                                                                                }*/
                                                                                return;
                                                                            }
                                                                        }
                                                                    }
                                                                } else {
                                                                    cannotDefineError = true
                                                                    return;
                                                                }
                                                            }
                                                        }
                                                    } else {
                                                        cannotDefineError = true
                                                    }
                                                } else if (result.body.message != null){
                                                    var errorMessage = result.body.message
                                                    if(errorMessage.startsWith("Multiple banks accounts matched")){
                                                        var systemEmployeeId = errorMessage.substring(
                                                            errorMessage.indexOf("(") + 1, 
                                                            errorMessage.indexOf(")")
                                                        );
                                                        if(systemEmployeeId != null){
                                                            if(errorEmployeeIds.indexOf(systemEmployeeId) == -1){
                                                                for (const pcElement of payCalculateChunk) {
                                                                    if(pcElement.staff.system_employee_id === systemEmployeeId){
                                                                        arraysEmployeesFail.push(pcElement.staff.fullname + " : Multiple banks accounts matched" )
                                                                        //Remove from body and then re-write with other persons
                                                                        delete deductionStaff[systemEmployeeId]
                                                                        //Add to tmp array and don't allow to appear double in respond
                                                                        errorEmployeeIds.push(systemEmployeeId)

                                                                        /*if(pcElement.deduction_mapping_advance_id != null){
                                                                            await DeductionMappingModel.findByIdAndDelete({_id: pcElement.deduction_mapping_advance_id});
                                                                        }
                                                                        if(pcElement.deduction_mapping_fee_id != null){
                                                                            await DeductionMappingModel.findByIdAndDelete({_id: pcElement.deduction_mapping_fee_id});
                                                                        }*/
                                                                        return;
                                                                    }
                                                                }
                                                            }
                                                        } else {
                                                            cannotDefineError = true
                                                            return;
                                                        }
                                                    } 
                                                }
                                                if(cannotDefineError){
                                                    //stop here
                                                    excuteSuccessfully = true
                                                    
                                                    arraysEmployeesFail.push(JSON.stringify(result.body))
                                                    /*for (const element of payCalculateChunk) {
                                                        if(element.deduction_mapping_advance_id != null){
                                                            await DeductionMappingModel.findByIdAndDelete({_id: element.deduction_mapping_advance_id});
                                                        }
                                                        if(element.deduction_mapping_fee_id != null){
                                                            await DeductionMappingModel.findByIdAndDelete({_id: element.deduction_mapping_fee_id});
                                                        }
                                                    }*/
                                                } else {
                                                    if(Object.keys(deductionStaff).length === 0){
                                                        //stop here
                                                        excuteSuccessfully = true
                                                    }
                                                } 
                                                // var ms = ""
                                                // if(result.code != null && (result.code == "ETIMEDOUT" || result.code == "ESOCKETTIMEDOUT")){
                                                //     ms = ": Request timeout"    
                                                //     //0: Pending, 1: Success, 2: Failed
                                                //     await PayCalculate.findOneAndUpdate({staff_id: staff._id, pay_period_id: currentPeriod._id}, 
                                                //     { $set: {
                                                //         deduction_status: 2
                                                //         }
                                                //     });
                                                // } else {
                                                //     if(result.body != null && result.body.modelState != null && result.body.modelState.payToBankAccountNumber != null && result.body.modelState.payToBankAccountNumber.length > 0){
                                                //         ms = ": Matching CashD's bank account could not be found"
                                                //     } else if(result.body != null && result.body.message != null){
                                                //         ms = ": " + result.body.message
                                                //     }
                                                // }
                                                // arraysEmployeesFail.push(staff.fullname + ms)
                                            }
                                        } while(!excuteSuccessfully)    
                                    }
                                })
                                await Promise.all(ddTasks)
                                // var sub = new Date().getTime() - curTime2;
                                // //KeyPay API limit 4 requests/1s
                                // if(sub < 1050){
                                //     await sleep(1050 - sub);
                                // }
                                // curTime2 = new Date().getTime()
                            }
                        }

                        if(needToRecalculatePayrun){
                            //Need to recalculate payrun on KeyPay
                            var urlAddDeduction = "https://api.yourpayroll.com.au/api/v2/business/" + company.system_company_id + "/payrun/" + payrun.id + "/recalculate"
                            await new Promise((resolve, reject) => {
                                            request({url: urlAddDeduction, method: 'POST', headers: headers, json: ""}, function (error, res, body) {
                                                if (!error) {
                                                    resolve({code: res.statusCode, body: body});
                                                } else {
                                                    resolve(error);
                                                }
                                            });
                                    }).catch((error) => {
                                        
                                    });                    
                        }
                    }
                } 

                await DeductionFilePeriodModel.findOneAndUpdate({"_id": deductionFilePeriod._id}, {$set: {deduction_total_amount: deductionTotalAmount}});
                await PayPeriod.findOneAndUpdate({"_id": currentPeriod._id}, {$set: {is_write_deductions_back_system: true, write_deductions_date: new Date(), is_prevent_withdrawals: isPreventWithdrawals}});
            } else {
                //await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, {$set: {is_write_deductions_to_xero: 0}});
                if(isRunByScheduler){
                    //Send mail to employers
                    if(employers.length > 0){
                        var subject = payPeriodString + ' URGENT: Pay run not setup'
                        var emails = new Array()
                        for(var s = 0; s < employers.length; s++){
                            if(emails.indexOf(employers[s].user.email) == -1){
                                emails.push(employers[s].user.email)
                                await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                            }
                        }
                        var alertNotifications = new AlertNotificationModel()
                        alertNotifications.system_code = "KEYPAY"
                        alertNotifications.type = "WRITE_DEDUCTIONS_ERROR"
                        alertNotifications.type_name = "Deduction"
                        alertNotifications.entity_name = company.company_name
                        alertNotifications.from = "SYSTEM"
                        alertNotifications.content = subject
                        alertNotifications.created_date = new Date()
                        await alertNotifications.save()
                    }
                    return
                } else {
                    return res.status(400).json({success: false, result: null, message: 'You don\'t have any Payrun to write deductions!', code: 400, errorCode: "REQUIRE_DONT_HAVE_ANY_PAYRUNS"});
                }
            }

            //Done running deductions,update status
            await PayPeriod.findOneAndUpdate({"_id": currentPeriod._id}, {$set: {is_running_deductions: false}});
        } else {
            if(isRunByScheduler){
                await PayPeriod.findOneAndUpdate({"_id": payPeriodId}, {$set: {is_scheduler_run_deduction: true}});
            }
        }

        //Check and send DD Repayment alert
        if (company.deduction_repayment_type === "DIRECT_DEBIT_BY_APPROVAL" || company.deduction_repayment_type === "DIRECT_DEBIT_AUTO_PAY") {
            //Only allow sending when pay period prevented employee's withdrawal 
            if(arraysEmployeesFail.length == 0 && isPreventWithdrawals){
                await deductionFileController.sendDDRepaymentAlert(company._id, currentPeriod._id)
            }
        }

        //get employer list and push to each employer
        var pushEmployers = await StaffModel.find({company_id: company._id, is_allow_login_other_system: 1}, {_id:1})
        var employerIds = new Array()
        for (var i = 0; i < pushEmployers.length; i++){
            employerIds.push(pushEmployers[i]._id)
        }
        var tokens = await DeviceModel.find({staff_id: {$in : employerIds}}, {device_token : 1, os: 1, _id : 0})
        var arrayAndroidTokens = new Array()
        var arrayIOSTokens = new Array()
        for (var i = 0; i < tokens.length; i++){
            if(tokens[i].os == 1){
                arrayIOSTokens.push(tokens[i].device_token)
            } else {
                arrayAndroidTokens.push(tokens[i].device_token)
            }
        }    
        //await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, {$set: {is_write_deductions_to_xero: 0}});
        if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
            var title = "CashD"
            var body = "Added deductions to back KeyPay successfully"
            await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "KEYPAY", "", "WRITE_DEDUCTIONS", "", "", "", JSON.stringify(arraysEmployeesFail))
        } 
        if(isRunByScheduler){
            //Send mail to employers
            if(employers.length > 0){
                var subject = payPeriodString + ' Deduction files sent successfully'
                var isSuccess = true
                if(arraysEmployeesFail.length > 0){
                    subject = payPeriodString + ' URGENT: Deduction File error'
                    isSuccess = false
                }
                var emails = new Array()
                for(var s = 0; s < employers.length; s++){
                    if(emails.indexOf(employers[s].user.email) == -1){
                        emails.push(employers[s].user.email)
                        await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, isSuccess, deductionTotalAmount, arraysEmployeesFail)
                    }
                }
                var alertNotifications = new AlertNotificationModel()
                alertNotifications.system_code = "KEYPAY"
                alertNotifications.type = "WRITE_DEDUCTIONS_ERROR"
                alertNotifications.type_name = "Deduction"
                alertNotifications.entity_name = company.company_name
                alertNotifications.from = "SYSTEM"
                alertNotifications.content = subject
                alertNotifications.created_date = new Date()
                await alertNotifications.save()
            }
            return
        } else {
            return res.json({success: true, result: {fail_employees_list: arraysEmployeesFail} , message: 'Write deductions successfully.', code: 200});
        }
    } else {
        //await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, {$set: {is_write_deductions_to_xero: 0}});
        if(isRunByScheduler){
            //Send mail to employers
            if(employers.length > 0){
                var subject = payPeriodString + ' URGENT: Pay run not setup'
                var emails = new Array()
                for(var s = 0; s < employers.length; s++){
                    if(emails.indexOf(employers[s].user.email) == -1){
                        emails.push(employers[s].user.email)
                        await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                    }
                }
                var alertNotifications = new AlertNotificationModel()
                alertNotifications.system_code = "KEYPAY"
                alertNotifications.type = "WRITE_DEDUCTIONS_ERROR"
                alertNotifications.type_name = "Deduction"
                alertNotifications.entity_name = company.company_name
                alertNotifications.from = "SYSTEM"
                alertNotifications.content = subject
                alertNotifications.created_date = new Date()
                await alertNotifications.save()                
            }
            return
        } else {
            return res.status(400).json({success: false, result: null, message: 'You don\'t have any Payrun to write deductions!', code: 400, errorCode: "REQUIRE_DONT_HAVE_ANY_PAYRUNS"});
        }
    }   
}
module.exports.runDeductionsBackToKeyPayOnePayPeriod = runDeductionsBackToKeyPayOnePayPeriod;

async function getAccessToken(systemObj, company) {
    var accessToken = null
    if(company.system_refresh_token != null){
        let headers = {
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let bodyData = {
            grant_type: "refresh_token",
            client_id: process.env.KEYPAY_CLIENT_ID,
            client_secret: process.env.KEYPAY_CLIENT_SECRET,
            refresh_token: company.system_refresh_token
        }
        var formData = querystring.stringify(bodyData);
        var refreshTokenResult = await new Promise((resolve, reject) => {
                        request({url: process.env.KEYPAY_TOKEN_URL, method: 'POST', headers: headers, body: formData}, function (error, res, body) {
                            if (!error) {
                                resolve(body);
                            } else {
                                reject(error);
                            }
                        });
                }).catch((error) => {
                    
                });
        var refreshTokenJson = null
        try {
            refreshTokenJson = JSON.parse(refreshTokenResult);
        } catch (e) {
            refreshTokenJson = null
        } 
        if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
            //Update new refresh token for company
            await CompanyModel.findOneAndUpdate({"_id": company._id}, 
                                    { $set: {
                                            system_refresh_token: refreshTokenJson.refresh_token
                                        }});

            accessToken = "Bearer " + refreshTokenJson.access_token 
        }
    }
    return { access_token: accessToken, end_point_url: null}
}
module.exports.getAccessToken = getAccessToken;

exports.addCashdBankAccountToKeyPay = async function(req, res) {
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    var systemObj = await SystemModel.findOne({code :"KEYPAY"})
    if(systemObj == null){
        return
    }
    
    var arraysEmployeesFail = new Array();
    var company = await CompanyModel.findOne({"_id": new mongoose.Types.ObjectId(req.body.company_id)})
    
    if(company != null && company.system_refresh_token != null){
    //     let headers = {
    //         "Content-Type" : "application/x-www-form-urlencoded"
    //     }
    //     let bodyData = {
    //         grant_type: "refresh_token",
    //         client_id: process.env.KEYPAY_CLIENT_ID,
    //         client_secret: process.env.KEYPAY_CLIENT_SECRET,
    //         refresh_token: company.system_refresh_token
    //     }
    //     var formData = querystring.stringify(bodyData);
    //     var refreshTokenResult = await new Promise((resolve, reject) => {
    //                     request({url: process.env.KEYPAY_TOKEN_URL, method: 'POST', headers: headers, body: formData}, function (error, res, body) {
    //                         if (!error) {
    //                             resolve(body);
    //                         } else {
    //                             reject(error);
    //                         }
    //                     });
    //             }).catch((error) => {
                    
    //             });
    //     var refreshTokenJson = null
    //     try {
    //         refreshTokenJson = JSON.parse(refreshTokenResult);
    //     } catch (e) {
    //         refreshTokenJson = null
    //     }
    //    if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
    //         //Update new refresh token for company
    //         await CompanyModel.findOneAndUpdate({"_id": company._id}, 
    //                                 { $set: {
    //                                         system_refresh_token: refreshTokenJson.refresh_token
    //                                     }});
    //         var newAccessToken = refreshTokenJson.access_token
    //         let headers = {
    //             Authorization: "Bearer " + newAccessToken,
    //             "Accept" : "application/json"
    //         }
    //         var staffs = await StaffModel.find({company_id: company._id, cashd_bank_account_id: null})
    //         if(staffs.length > 0){
    //             var lenderOfCompany = await BankInforModel.findOne({is_cashd_admin: 1})
    //             if(lenderOfCompany != null){
    //                 var bsb = lenderOfCompany.bank_bsb_number
    //                 var bankAccountNumber = lenderOfCompany.bank_account_number
    //                 if(lenderOfCompany.bank_account_number_encryption != null){
    //                     var setting = await SettingsModel.findOne({})
    //                     if(setting != null){
    //                         bsb = await CommonController.decryption(setting.encryption_key, lenderOfCompany.bank_bsb_number_encryption)
    //                         bankAccountNumber = await CommonController.decryption(setting.encryption_key, lenderOfCompany.bank_account_number_encryption)
    //                     }
    //                 }
    //                 var bodyJson = {
    //                     "accountName": lenderOfCompany.bank_account_name,
    //                     "accountNumber": bankAccountNumber,
    //                     "accountType": "Electronic",
    //                     "bsb": bsb.replace("-", ""),
    //                     "isEmployeeEditable": false,
    //                     "allocatedPercentage": 0.00000
    //                 }
    //                 for(var i = 0; i < staffs.length; i++){
    //                     var staff = staffs[i]
    
    //                     //Write ductions back to Xero
    //                     headers["Content-Type"] = "application/json";
    //                     var urlAddDeduction = "https://api.yourpayroll.com.au/api/v2/business/" + company.system_company_id + "/employee/" + staff.system_employee_id + "/bankaccount"
    //                     var bankResult = await new Promise((resolve, reject) => {
    //                                     request({url: urlAddDeduction, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
    //                                         if (!error) {
    //                                             resolve({statusCode : res.statusCode, body : body});
    //                                         } else {
    //                                             reject(error);
    //                                         }
    //                                     });
    //                             }).catch((error) => {
                                    
    //                             });
    //                     if(bankResult != null && bankResult.statusCode == "200"){
    //                         var bank = bankResult.body.result;
    //                         var hidenBankNumber = await CommonController.generateBankNumber(bank.accountNumber)
    //                         var encryptionBankNumber = await CommonController.encryption(staff.encryption_key, bank.accountNumber)
    //                         var encryptionbsbNumber = await CommonController.encryption(staff.encryption_key, bank.bsb)
    //                         var bankAccount = new BankAccountModel();
    //                                 bankAccount.staff_id = staff._id,
    //                                 bankAccount.bank_system_id = bank.id,
    //                                 bankAccount.bank_name = "",
    //                                 bankAccount.bank_account_name = bank.accountName,
    //                                 bankAccount.bank_bsb_number = "",
    //                                 bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
    //                                 bankAccount.bank_account_number = hidenBankNumber,
    //                                 bankAccount.bank_account_number_encryption = encryptionBankNumber,
    //                                 bankAccount.is_from_other_system = true      
    //                         var ba = await bankAccount.save()
    //                         await StaffModel.findOneAndUpdate({"_id": staff._id}, 
    //                         { $set: {
    //                             cashd_bank_account_id: ba._id
    //                         }});
    //                     } else {
    //                         arraysEmployeesFail.push(staff.fullname)
    //                     }
    //                 }
    //             }
    //         }
    //     }

        return res.json({success: true, result: {fail_employees_list: arraysEmployeesFail} , message: 'You added CashD bank account to KeyPay successfully.', code: 200});
    } else {
        return res.status(400).json({success: false, result: null, message: 'You cannot add CashD bank account to KeyPay!', code: 400, errorCode: "REQUIRE_CANNOT_ADD_CASHD_BANK_ACCOUNT"});
    }   
}

exports.getKeyPayDeductionCategory = async function(req, res){
    if(!req.query.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    var deductionCategories = await KeyPayDeductionCategoryModel.find({company_id: new mongoose.Types.ObjectId(req.query.company_id)})
    return res.json({success: true, result: deductionCategories, message: '', code: 200});
};

exports.changeKeyPayDeductionCategory = async function(req, res){
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.body.deduction_category_id){
        return res.status(400).json({success: false, result: null, message: 'The field "deduction_category_id" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_CATEGORY_ID"});
    }
    var deductionCategory = await KeyPayDeductionCategoryModel.findOne({_id: new mongoose.Types.ObjectId(req.body.deduction_category_id)})
    if(deductionCategory != null){
        if(req.body.is_fee != null && req.body.is_fee == true){
            await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, 
            { $set: {
                keypay_deduction_category_fee_id: deductionCategory._id
            }});
        } else {
            await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, 
            { $set: {
                keypay_deduction_category_id: deductionCategory._id
            }});
        }
        return res.json({success: true, result: deductionCategory, message: '', code: 200});   
    } else {
        return res.status(400).json({success: false, result: null, message: '', code: 200});   
    }  
};

async function getKeyPayWalletOfEmployee(companyId, staffId, timeOffset){
    var payPeriods = await getKeyPayPayPeriodsDashboard(companyId, staffId, timeOffset, null, null)
    var payPeriod = null
    if(payPeriods.length > 0) {
        var pos = payPeriods.length - 1
        payPeriod = await calculateWallet(timeOffset, payPeriods[pos].pay_calculates.staff, payPeriods[pos])
    }

    return payPeriod;
}
module.exports.getKeyPayWalletOfEmployee = getKeyPayWalletOfEmployee;

exports.getKeyPayWalletOfEmployees = async function(req, res) {
    if(req.query.time_offset == null){
        return res.status(400).json({success: false, result: null, message: 'The field "time_offset" is required.', code: 400, errorCode: "REQUIRE_TIME_OFFSET"});
    }
    var totalCount = 0
    var companyId = null
    if(req.query.staff_id){
        var staffObject = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.query.staff_id)});
        if(staffObject.is_allow_login_other_system != 1){
            return res.status(400).json({success: false, result: null, message: 'This employee is not employer.', code: 400, errorCode: "REQUIRE_EMPLOYER"});
        }
        companyId = staffObject.company_id
    } else {
        //if(req.is_admin != null && req.is_admin == 1){
            if(!req.query.company_id){
                return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
            }
            companyId = new mongoose.Types.ObjectId(req.query.company_id)
            if(req.query.page == 0){
                totalCount = await getKeyPayPayPeriods(companyId, null, req.query.time_offset, -1, -1, req.query.search_key)
            }
        //}
    }
    var payPeriods = await getKeyPayPayPeriods(companyId, null, req.query.time_offset, req.query.page, req.query.page_size, req.query.search_key)
    for(var i = 0; i < payPeriods.length ; i++){
        payPeriods[i] = await calculateWallet(req.query.time_offset, payPeriods[i].pay_calculates.staff, payPeriods[i])
        payPeriods[i].pay_calculates.pay_deductions = null
    }

    return res.json({success: true, result: payPeriods, totalCount: totalCount, message: 'Get successfully', code: 200});
}

async function getKeyPayPayPeriods(companyId, staffId, timeOffset, prPage, prPageSize, searchKey = ""){
    var nowUtc = new Date();
    var today = new Date(nowUtc.getTime() + parseInt(timeOffset));
    today.setUTCHours(0, 0, 0, 0)

    //  else {
    //     //Only get for employees (not employer)
    //     staffConditions = { "pay_calculates.staff.is_allow_login_other_system": 0 }
    // }

    var page = 0, pageSize = 1000;
    if(prPage != null && prPageSize != null){
        page = parseInt(prPage);
        pageSize = parseInt(prPageSize);
    }

    var conditions = [
        {$match: {
            "company_id": companyId,
            start_date: { $lte: today},
            end_date: { $gte: today}
            }
        },
        {$lookup:
            {
              from: "pay_calculates",
              let : {"pay_period_id": "$_id", "keypay_pay_schedule_id": "$keypay_pay_schedule_id"},
              pipeline: [
                              {
                                "$match": {
                                  "$expr": {
                                    "$and": [
                                      {
                                        "$eq": ["$pay_period_id", "$$pay_period_id"]
                                      }
                                    ]
                                  }
                                }
                              },
                              {$lookup:
                                    {
                                        from: "staffs",
                                        "let": { "staff_id": "$staff_id"},
                                        "pipeline": [
                                            { "$match": { 
                                                "$and": [
                                                    {  "$expr": { 
                                                        "$and": [
                                                            {
                                                                "$eq": [ "$_id", "$$staff_id" ]
                                                            }
                                                        ]
                                                    }},
                                                    {"fullname": new RegExp(searchKey, 'i')}
                                                ]
                                        }}
                                            ],
                                        as: 'staff'
                                    }														
                                },
                                {$unwind : "$staff"},
                                {$lookup: {
                                        from: "payslips",
                                        "let": { "system_employee_id": "$staff.system_employee_id"},
                                        "pipeline": [
                                                 {"$match": { "$expr": { 
                                                      "$and": [{
                                                               "$eq": [ "$system_employee_id", "$$system_employee_id" ]
                                                               }
                                                               ]
                                                            } } },
                                                   {
                                                       $lookup:
                                                             {
                                                               from: "keypay_pay_schedules",
                                                               let: {"payScheduleId":"$system_pay_schedule_id"},
                                                               "pipeline": [
                                                                     {"$match": { "$expr": { 
                                                                          "$and": [{
                                                                                   "$eq": [ "$payScheduleId", "$$payScheduleId" ]
                                                                                   },
                                                                                   {
                                                                                   "$eq": [ "$_id", "$$keypay_pay_schedule_id"]
                                                                                   }
                                                                                   ]
                                                                                } } },
                                                                                ],
                                                               as: "keypay_pay_schedules"
                                                             }
                                                        },
                                                        {$unwind: "$keypay_pay_schedules"},
                                                        {$addFields: {count: 1}},
                                                        ],
                                         as: 'payslips'
                                         },
                                },
                                {$addFields: {totalPayslips: {$sum: "$payslips.count"}}},
                                {$addFields: {totalNetEaring: {$sum: "$payslips.net_earning"}}},
                                {$lookup:
                                            {
                                              from: "pay_deductions",
                                              let : {
                                                  "pay_period_id": "$pay_period_id",
                                                  "staff_id": "$staff_id"
                                                },
                                              pipeline: [
                                                              {
                                                                "$match": {
                                                                  "$expr": {
                                                                    "$and": [
                                                                      {
                                                                        "$eq": ["$pay_period_id", "$$pay_period_id"]
                                                                      },
                                                                      {
                                                                        "$eq": ["$staff_id", "$$staff_id"]
                                                                      }
                                                                    ]
                                                                  }
                                                                }
                                                              },
                                                            {$lookup:
                                                                {
                                                                    from: "deductions",
                                                                    "let": { "deduction_id": "$deduction_id"},
                                                                    "pipeline": [
                                                                            { "$match": { "$expr": { 
                                                                                "$and": [
                                                                                    {
                                                                                        "$eq": [ "$_id", "$$deduction_id" ]
                                                                                    }
                                                                                ]
                                                                            } } }
                                                                        ],
                                                                    as: 'deduction'
                                                                }														
                                                            },
                                                            {$unwind : "$deduction"}																	
                                                        ],
                                              as: 'pay_deductions'
                                            }
                                        }
                        ],
              as: 'pay_calculates'
            }
        },
        {$unwind : "$pay_calculates"}
        ]

    if(staffId != null){
        conditions.push({$match: { "pay_calculates.staff_id": staffId }})
    }
    if(page != -1){
        conditions.push({$skip: page * pageSize})    
        conditions.push({$limit: pageSize})
    } else {
        conditions.push({ $group: { _id: null, count: { $sum: 1 } } })
    }
 
    var payPeriods = [];

    if(page != -1){
        payPeriods = await PayPeriod.aggregate(conditions);
    } else {
        var totalCount = 0
        var count = await PayPeriod.aggregate(conditions);
        if(count != null && count.length > 0){
            totalCount = count[0].count; 
        }
        return totalCount
    }

    return payPeriods;
}

async function getKeyPayPayPeriodsDashboard(companyId, staffId, timeOffset, prPage, prPageSize){
    var nowUtc = new Date();
    var today = new Date(nowUtc.getTime() + parseInt(timeOffset));
    today.setUTCHours(0, 0, 0, 0)

    var page = 0, pageSize = 1000;
    if(prPage != null && prPageSize != null){
        page = parseInt(prPage);
        pageSize = parseInt(prPageSize);
    }

    var conditions = [
        {$match: {
                "company_id": companyId,
                start_date: { $lte: today},
                end_date: { $gte: today}
            }
        },
        {$lookup:
            {
              from: "pay_calculates",
              let : {"pay_period_id": "$_id"},
              pipeline: [
                              {
                                "$match": {
                                  "$expr": {
                                    "$and": [
                                      {
                                        "$eq": ["$pay_period_id", "$$pay_period_id"]
                                      }
                                    ]
                                  }
                                }
                              },
                              {$lookup:
                                    {
                                        from: "staffs",
                                        "let": { "staff_id": "$staff_id"},
                                        "pipeline": [
                                                { "$match": { "$expr": { 
                                                    "$and": [
                                                        {
                                                            "$eq": [ "$_id", "$$staff_id" ]
                                                        }
                                                    ]
                                                } } }
                                            ],
                                        as: 'staff'
                                    }														
                                },
                                {$unwind : "$staff"},
                                {$lookup:
                                            {
                                              from: "pay_deductions",
                                              let : {
                                                  "pay_period_id": "$pay_period_id",
                                                  "staff_id": "$staff_id"
                                                },
                                              pipeline: [
                                                              {
                                                                "$match": {
                                                                  "$expr": {
                                                                    "$and": [
                                                                      {
                                                                        "$eq": ["$pay_period_id", "$$pay_period_id"]
                                                                      },
                                                                      {
                                                                        "$eq": ["$staff_id", "$$staff_id"]
                                                                      }
                                                                    ]
                                                                  }
                                                                }
                                                              },
                                                            {$lookup:
                                                                {
                                                                    from: "deductions",
                                                                    "let": { "deduction_id": "$deduction_id"},
                                                                    "pipeline": [
                                                                            { "$match": { "$expr": { 
                                                                                "$and": [
                                                                                    {
                                                                                        "$eq": [ "$_id", "$$deduction_id" ]
                                                                                    }
                                                                                ]
                                                                            } } }
                                                                        ],
                                                                    as: 'deduction'
                                                                }														
                                                            },
                                                            {$unwind : "$deduction"}																	
                                                        ],
                                              as: 'pay_deductions'
                                            }
                                        }
                        ],
              as: 'pay_calculates'
            }
        },
        {$unwind : "$pay_calculates"}
        ]

    if(staffId != null){
        conditions.push({$match: { "pay_calculates.staff_id": staffId }})
    }
    if(page != -1){
        conditions.push({$skip: page * pageSize})    
        conditions.push({$limit: pageSize})
    } else {
        conditions.push({ $group: { _id: null, count: { $sum: 1 } } })
    }
 
    var payPeriods = [];

    if(page != -1){
        payPeriods = await PayPeriod.aggregate(conditions);
    } else {
        var totalCount = 0
        var count = await PayPeriod.aggregate(conditions);
        if(count != null && count.length > 0){
            totalCount = count[0].count; 
        }
        return totalCount
    }

    return payPeriods;
}

async function calculateWallet(timeOffset, staff, payPeriod){
    var allowanceRatio = 50
    var accuredAmountAvailable = 0
    var limitAmount = 0
    var amountAvailable = 0

    var accuredAmount = 0
    var totalDeductionAmount = 0
    if(staff.salary_wag >= 2){
        //Calculate wage by timesheet
        if(staff.rate_per_hour > 0){
            var endDate = new Date(payPeriod.end_date);
            endDate.setUTCHours(23, 59, 59, 0)
            var timesheetExistedOfPeriodConditions = {
                employeeId: staff.system_employee_id,
                startTime: { $gte: new Date(payPeriod.start_date).toISOString().replace(/\..+/, ''), $lte: endDate.toISOString().replace(/\..+/, '')}
            }
            var timesheetExistedOfPeriods = await KeyPayTimesheetModel.find(timesheetExistedOfPeriodConditions);
            for(var j = 0; j < timesheetExistedOfPeriods.length; j++){
                var ts = timesheetExistedOfPeriods[j]
                if(ts.CasdDStatus == TimesheetStatus.APPROVED.value){
                    var hours = ts.workedHours - ts.breakHours
                    if(hours > 0){
                        accuredAmount += hours * staff.rate_per_hour
                    }
                }
            }
        }
    } else {
        //Calculate salary
        accuredAmount = await calculateSalary(timeOffset, payPeriod.start_date, payPeriod.end_date, staff)
    }
    if(payPeriod.pay_calculates != null && payPeriod.pay_calculates.pay_deductions != null){
        for(var j = 0; j < payPeriod.pay_calculates.pay_deductions.length; j++){
            totalDeductionAmount += payPeriod.pay_calculates.pay_deductions[j].deduction.total_deduction
        }
    }
    if(staff.limit_allowable_percent_drawdown != null){
        allowanceRatio = staff.limit_allowable_percent_drawdown
    }
    if(accuredAmount > 0){
        limitAmount = accuredAmount * allowanceRatio / 100
        amountAvailable = limitAmount - totalDeductionAmount
        if (amountAvailable < 0.0) {
            amountAvailable = 0.0
        }
        accuredAmountAvailable = accuredAmount - totalDeductionAmount
        if (accuredAmountAvailable < 0.0) {
            accuredAmountAvailable = 0.0
        }
    }
    payPeriod.pay_calculates.accured_amount_total = accuredAmount
    payPeriod.pay_calculates.withdrawals_total = totalDeductionAmount
    payPeriod.pay_calculates.accured_amount = accuredAmountAvailable
    payPeriod.pay_calculates.limit_amount = limitAmount
    payPeriod.pay_calculates.current_fee = await CommonController.splitFeeFromAmountAvailable(amountAvailable, staff)
    payPeriod.pay_calculates.amount_available = amountAvailable - payPeriod.pay_calculates.current_fee
    payPeriod.staff_infor = staff
    return payPeriod
}

async function calculateSalary(timeOffset, startDateString, endDateString, staff){

    var startDate = new Date(startDateString)
    var endDate = new Date(endDateString)
    var today = new Date(new Date().getTime() + parseInt(timeOffset));

    //Get Leave days
    var markedWorkingDays = await WorkingDayMark.aggregate([
        {$match: {
            "staff_id" : staff._id,
            "work_date" : {$gte: startDateString, $lte: endDateString, $lte: today}
        }},
        {$lookup:
            {
              from: "staffs",
              localField: 'staff_id',
              foreignField: '_id',
              as: 'staff'
            }
        },
        {$unwind : "$staff"}
    ])

    var numberOfWorkedDayInMonth = 0
    var numberOfWorkingDayInWeek = 0
    var hmWorkingDayInWeek = Array()


    var timeAccrueWages = 61200000 //Default = 5h00 PM
    if(staff.time_accrue_wages != null){
        timeAccrueWages = Number(staff.time_accrue_wages) * 60 * 1000
    }
    
    var workingDayPerWeekOfCompany = staff.working_days_of_week
    if(workingDayPerWeekOfCompany.length == 7) {
        for(var i = 0; i < workingDayPerWeekOfCompany.length; i++){
            switch(workingDayPerWeekOfCompany[i]){
                case 0:
                    hmWorkingDayInWeek[i] = 0
                    numberOfWorkingDayInWeek += 0
                break;
                case 1:
                    hmWorkingDayInWeek[i] = 1
                    numberOfWorkingDayInWeek += 1
                break;
                case 2:
                    hmWorkingDayInWeek[i] = 0.5
                    numberOfWorkingDayInWeek += 0.5
                break;
                case 3:
                    hmWorkingDayInWeek[i] = 0.5
                    numberOfWorkingDayInWeek += 0.5
                break;
            }
        }

        while (startDate.getTime() <= endDate.getTime()) {
            if((startDate.getTime() + timeAccrueWages) >= today.getTime()){
                break
            }
            var isHasData = false
            for(var i = 0; i < markedWorkingDays.length; i++){
                if(markedWorkingDays[i].work_date.toISOString().slice(0,10) === startDate.toISOString().slice(0,10)){
                    isHasData = true
                    switch(markedWorkingDays[i].work_schedule_type){
                        case 0:
                            numberOfWorkedDayInMonth += 0
                        break;
                        case 1:
                            numberOfWorkedDayInMonth += 1
                        break;
                        case 2:
                            numberOfWorkedDayInMonth += 0.5
                        break;
                        case 3:
                            numberOfWorkedDayInMonth += 0.5
                        break;
                    }
                    break
                }
            }
            if(!isHasData){
                var dayofweek = startDate.getDay()
                switch(dayofweek){
                    case 0://Sunday
                        numberOfWorkedDayInMonth += hmWorkingDayInWeek[6]
                    break
                    case 1://Monday
                        numberOfWorkedDayInMonth += hmWorkingDayInWeek[0]
                    break
                    case 2:
                        numberOfWorkedDayInMonth += hmWorkingDayInWeek[1]
                    break
                    case 3:
                        numberOfWorkedDayInMonth += hmWorkingDayInWeek[2]
                    break
                    case 4:
                        numberOfWorkedDayInMonth += hmWorkingDayInWeek[3]
                    break
                    case 5:
                        numberOfWorkedDayInMonth += hmWorkingDayInWeek[4]
                    break
                    case 6:
                        numberOfWorkedDayInMonth += hmWorkingDayInWeek[5]
                    break
                }
            }
            startDate = startDate.addDays(1)
        }
        if(staff.hours_per_week > 0) {
            var hoursPerDays = staff.hours_per_week / numberOfWorkingDayInWeek
            var ratePerDay = staff.rate_per_hour * hoursPerDays
            return numberOfWorkedDayInMonth * ratePerDay
        }
    }
    return 0
}

async function sendMailRequestNewToken(companyId, companyName, systemCompnayId, systemTenantId, limitMailRefreshToken, lastTimeMailRefreshToken){
    var limit = 0
    var lastTime = 0
    if(limitMailRefreshToken != null){
        limit = limitMailRefreshToken
    }
    if(lastTimeMailRefreshToken != null){
        lastTime = lastTimeMailRefreshToken
    }
    var diffTime = new Date().getTime() - lastTime
    //Resend after 2 days + limit = 3
    if(limit <= 3 && diffTime > 2*24*60*60*1000){
        var staffs = await StaffModel.aggregate([
            {$match: {"company_id": companyId,
                    "is_allow_login_other_system" : 1}},
            {$lookup:
            {
                from: "users",
                localField: 'user_id',
                foreignField: '_id',
                as: 'user'
            }
            },
            {$unwind : "$user"}
        ]);

        const sgMail = require('@sendgrid/mail');
        sgMail.setApiKey(configModel.SENDGRID_APIKEY);
        if(staffs.length > 0){
            //update time & limit
            await CompanyModel.findOneAndUpdate({"_id": companyId}, 
                    { $set: {
                        "limit_mail_refresh_token": limit + 1,
                        "last_time_mail_refresh_token" : new Date().getTime()
                    }});

            var arrsIdsSent = new Array()
            for(var i = 0; i < staffs.length; i++){
                if(arrsIdsSent.indexOf(staffs[i].user.email) == -1){
                    arrsIdsSent.push(staffs[i].user.email)
                    var fullname = staffs[i].user.first_name + " " + staffs[i].user.last_name
                    var url = 'https://cashd.co/demo/xero-refresh-token?staff_id=' + staffs[i]._id + '&system_compnay_id=' + systemCompnayId + '&system_tenant_id=' + systemTenantId + "&system_user_id=" + staffs[i].system_user_id
                    
                    var subject = "[CashD] Data synchronization"
                    var body = `<tr>
                    <td align="center" valign="top">
                      <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
                        style="max-width: 600px; padding: 20px 50px 30px 50px;" width="100%">
                        <tbody>
                          <tr>
                            <td>
                              <p><strong>Dear ${fullname},</strong></p>
                              <p style="line-height: 1.5;"> We have lost connection to <strong>${companyName}</strong>
                                company on your XERO system and cannot sync your data to CashD.
                                Please access the link bellow to login your XERO account and
                                link CashD again. <br>
                              </p>
                              <p><a href="${url}">${url}</a></p>
                              <p style="margin-top: 5px;">Note: Your login will be secured by XERO system, we will not store your credential.</p>
                              <p style="margin-top: 30px;">Thanks!</p>
                              <p style="margin-top: 0;"><strong>The CashD Team.</strong></p>
                              <p style="margin-top: 20px; font-size: 11px;"> This email and any attachment is confidential. If you are not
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
      
                    await userController.sendSmtpEmail(staffs[i].user.email, subject, body)
                    
                    // const msg = {
                    // to: staffs[i].user.email,
                    // from: configModel.FROM_EMAIL_SENDGRID,
                    // subject: "[CashD] Data synchronization" ,
                    // html: 'Dear '+'<strong>'+fullname+'</strong>' + ',' +'<hr>'+
                    //         'We have lost connection to <strong>' + companyName + '</strong> company on your XERO system and cannot sync your data to CashD. Please access the link bellow to login your XERO account and link CashD again. <br>'+
                    //         '<a href="' + url + '">' + url + '</a> <br>' +
                    //         'Note: Your login will be secured by XERO system, we will not store your credential.' + 
                    //         '<hr>'+
                    //         'Thanks and Regards.<br><br>' + 
                    //         'The CashD Support Team.<br><br>' + 
                    //         'This email and any attachment is confidential. If you are not the intended recipient, please delete this message. CashD Pty Ltd does not guarantee the integrity of any emails or attachments. For important disclosures and information about the incorporation and regulated status of CashD Pty Ltd please see: https://cashd.com.au/terms-conditions.'
                    // };
                    // await sgMail.send(msg);
                }
            }
        }
    }   
}

async function requestXeroApi(url, headers){
    var result = await new Promise((resolve, reject) => {
        request({url: url, headers: headers}, function (error, res, body) {
            if (!error) {
                resolve(body);
            } else {
                reject(error);
            }
        });
    }).catch((error) => {

    }); 
    if(result != null && result.length > 0){
        // console.log(headers);
        // console.log(result);
        // console.log(url);
        try{
            return JSON.parse(result)
        } catch (e) {
            // Instead of error, return str
            console.log("JSON - TRY CATCH");
            console.log(url);
            console.log(result);
            return null;
        }
    } else {
        return null
    } 
}
module.exports.requestXeroApi = requestXeroApi;

exports.getKeyPayTimesheets = async function(req, res) {
    if(!req.query.staff_id && !req.query.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" or "company_id"  is required.', code: 400, errorCode: "REQUIRE_STAFF_OR_COMPANY_ID"});
    }
    if(req.query.time_offset == null){
        return res.status(400).json({success: false, result: null, message: 'The field "time_offset" is required.', code: 400, errorCode: "REQUIRE_TIME_OFFSET"});
    }
    // if(req.query.pay_period_id == null){
    //     return res.status(400).json({success: false, result: null, message: 'The field "pay_period_id" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD_ID"});
    // }

    var data = new Object();
    data.timesheets = [];
    data.request_timesheets = [];

    var timeOffset = 0
    if(req.query.time_offset != null){
        timeOffset = req.query.time_offset
    }
    var nowUtc = new Date();
    var today = new Date(nowUtc.getTime() + parseInt(timeOffset));

    var staffObject = null
    if(req.query.staff_id != null){
        staffObject = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.query.staff_id)});
    }

    var staffConditions = {}
    var companyId =  null
    if(staffObject != null){
        if(staffObject.is_allow_login_other_system == 0){
            staffConditions = { "pay_calculate.staff_id": staffObject._id }
        }
        companyId = staffObject.company_id
    }
    if(req.query.company_id != null){
        companyId = new mongoose.Types.ObjectId(req.query.company_id)
    }
    today.setUTCHours(0, 0, 0, 0)
    var payPeriods = await PayPeriod.aggregate([
                        {$match: {
                                "company_id": companyId,
                                start_date: { $lte: today},
                                end_date: { $gte: today}
                            }
                        },
                        {$lookup:
                            {
                            from: "pay_calculates",
                            let : {"pay_period_id": "$_id"},
                            pipeline: [
                                            {
                                                "$match": {
                                                "$expr": {
                                                    "$and": [
                                                    {
                                                        "$eq": ["$pay_period_id", "$$pay_period_id"]
                                                    },
                                                    {
                                                        "$ne": ["$keypay_pay_schedule_id", null]
                                                    }
                                                    ]
                                                }
                                                }
                                            },
                                            {$lookup:
                                                    {
                                                        from: "staffs",
                                                        "let": { "staff_id": "$staff_id"},
                                                        "pipeline": [
                                                                { "$match": { "$expr": { 
                                                                    "$and": [
                                                                        {
                                                                            "$eq": [ "$_id", "$$staff_id" ]
                                                                        }
                                                                    ]
                                                                } } }
                                                            ],
                                                        as: 'staff'
                                                    }														
                                                },
                                                {$unwind : "$staff"}
                                        ],
                            as: 'pay_calculate'
                            }
                        },
                        {$unwind : "$pay_calculate"},
                        {$match: staffConditions}
                        ]);

    if(payPeriods.length > 0){
        today.setUTCHours(23, 59, 59, 0)
        var timesheetExistedOfPeriodConditions = new Array()
        for(var j = 0; j < payPeriods.length ; j++){
            var payPeriod = payPeriods[j]
            timesheetExistedOfPeriodConditions.push({employeeId: payPeriod.pay_calculate.staff.system_employee_id, 
                                                    startTime: { $gte: new Date(payPeriod.start_date).toISOString().replace(/\..+/, ''), $lte: today.toISOString().replace(/\..+/, '')}})
        }

        var timesheetExistedOfPeriod = await KeyPayTimesheetModel.aggregate([
            {$match : {$or: timesheetExistedOfPeriodConditions}},
            {$lookup:
            {
                from: "staffs",
                let : {
                    "employeeId": "$employeeId",
                    "company_id": "$company_id"
                  },
                pipeline: [
                                {
                                  "$match": {
                                    "$expr": {
                                      "$and": [
                                        {
                                          "$eq": ["$system_employee_id", "$$employeeId"]
                                        },
                                        {
                                          "$eq": ["$company_id", "$$company_id"]
                                        }
                                      ]
                                    }
                                  }
                                }																	
                          ],
                as: 'employee'
            }
            },
            {$unwind : "$employee"},
            {$sort: {'created_date': -1}}
        ]);

        var timesheetIds = new Array();
        for(var i = 0; i < timesheetExistedOfPeriod.length ; i++) {
            timesheetIds.push(timesheetExistedOfPeriod[i]._id);
        }
            
        var timesheetRequests = await KeyPayTimesheetRequestModel.aggregate([
            {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
            {$match : {timesheet_id: {$in : timesheetIds}}},
            {$lookup:
            {
                from: "keypay_timesheets",
                localField: 'timesheet_id',
                foreignField: '_id',
                as: 'timesheet'
            }
            },
            {$unwind : "$timesheet"},
            {$lookup:
                {
                    from: "staffs",
                    localField: 'staff_id',
                    foreignField: '_id',
                    as: 'employee'
                }
            },
            {$unwind : "$employee"},
            {$sort: {'created_date': -1}}
        ]);  
        data.timesheets = timesheetExistedOfPeriod;
        data.request_timesheets = timesheetRequests;
    }
    return res.json({success: true, result: data, message: 'Get successfully', code: 200});
}

exports.sendKeyPayMultipleTimesheetRequest = async function(req, res) {
    if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }
    if(!req.body.arrs_timesheet_ids){
        return res.status(400).json({success: false, result: null, message: 'The field "arrs_timesheet_ids" is required.', code: 400, errorCode: "REQUIRE_ARRS_TIMESHEETS"});
    }

    var requestObjectIds = new Array();
    
    var sender = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.staff_id)})
    var employerIds = new Array()
    var arrayAndroidTokens = new Array()
    var arrayIOSTokens = new Array()
    if(sender != null) {
        //get employer list and push to each employer
        var employers = await StaffModel.find({company_id: sender.company_id, is_allow_login_other_system: 1}, {_id:1})
        for (var i = 0; i < employers.length; i++){
            employerIds.push(employers[i]._id)
        }
        var tokens = await DeviceModel.find({staff_id: {$in : employerIds}}, {device_token : 1, os: 1, _id : 0})
        for (var i = 0; i < tokens.length; i++){
            if(tokens[i].os == 1){
                arrayIOSTokens.push(tokens[i].device_token)
            } else {
                arrayAndroidTokens.push(tokens[i].device_token)
            }
        }
    }
    
    for(var i = 0; i < req.body.arrs_timesheet_ids.length ; i++) {
        var timesheetId = req.body.arrs_timesheet_ids[i];
        console.log(timesheetId)
        var timesheet = await KeyPayTimesheetModel.findOne({"_id": timesheetId});
        if(timesheet != null){
            var conditionRequest = {
                "staff_id" : req.body.staff_id,
                "timesheet_id" : timesheetId
            }
            var requestObject = await KeyPayTimesheetRequestModel.findOne(conditionRequest);
            if(requestObject == null){
                var newRequestModel = new KeyPayTimesheetRequestModel();
                newRequestModel.staff_id = req.body.staff_id;
                newRequestModel.timesheet_id = timesheetId;
                newRequestModel.status = TimesheetStatus.PENDING.key;
                newRequestModel.created_date = new Date();
                requestObject = await newRequestModel.save();
                requestObjectIds.push(requestObject._id);
            } else {
                requestObjectIds.push(requestObject._id);
            }

            timesheet.CasdDStatus = TimesheetStatus.REQUESTED.value
            await KeyPayTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                    { $set: {
                        CasdDStatus: timesheet.CasdDStatus
                    }});

            //Push notification to employer when employee send request
            if(sender != null){
                var startDate = new Date(timesheet.startTime);
                var dateString = dateFormat(startDate, "dd/mm/yyyy")
                // if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                //     var title = "CashD"
                //     var body = sender.fullname + " sent a request to approve the timesheet on " + dateString
                //     await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "KEYPAY", sender.fullname, "SEND_NEW_TIMESHEET_REQUEST", dateString, "", requestObject.id)
                // }
                for (var j = 0; j < employerIds.length; j++) {
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.sender_staff_id = sender._id
                    alertNotifications.receiver_staff_id = employerIds[j]
                    alertNotifications.system_code = "KEYPAY"
                    alertNotifications.type = "SEND_NEW_TIMESHEET_REQUEST"
                    alertNotifications.type_name = "Timesheet"
                    alertNotifications.entity_name = sender.fullname
                    alertNotifications.from = "COMPANY"
                    alertNotifications.request_date = dateString
                    alertNotifications.reference_timsheet_id = null
                    alertNotifications.reference_request_id = requestObject._id
                    alertNotifications.created_date = new Date()
                    await alertNotifications.save()
                }
            }
        }
        
    }
    var timesheetRequests = await KeyPayTimesheetRequestModel.aggregate([
        {$match : {_id: {$in : requestObjectIds}}},
        {$lookup:
          {
            from: "keypay_timesheets",
            localField: 'timesheet_id',
            foreignField: '_id',
            as: 'timesheet'
          }
        },
        {$unwind : "$timesheet"},
        {$lookup:
            {
                from: "staffs",
                localField: 'staff_id',
                foreignField: '_id',
                as: 'employee'
            }
        },
        {$unwind : "$employee"},
        {$sort: {'created_date': -1}}
    ]); 
    return res.json({success: true, result: timesheetRequests, message: 'Added timesheet request successfully', code: 200});
}

exports.acceptKeyPayMultipleTimesheetRequest = async function(req, res){
    if(!req.body.arrs_timesheet_request_ids){
        return res.status(400).json({success: false, result: null, message: 'The field "arrs_timesheet_request_ids" is required.', code: 400, errorCode: "REQUIRE_ARRS_TIMESHEET_REQUEST_ID"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }
    
    var timesheetRequests = new Array();

    var arrayAndroidTokens = new Array()
    var arrayIOSTokens = new Array()
    var sender = null
    if(!req.body.employer_staff_id){
        sender = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.employer_staff_id)})
    } else {
        if(req.body.arrs_timesheet_request_ids.length > 0){
            var requestObject = await KeyPayTimesheetRequestModel.findOne({"_id": req.body.arrs_timesheet_request_ids[0]});
            var staff = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(requestObject.staff_id)})
            if(staff != null){
                var employers = await StaffModel.find({company_id: staff.company_id, is_allow_login_other_system: 1}, {_id:1, fullname: 1})
                if(employers.length > 0){
                    sender = employers[0]
                }
            }
        }
    }

    var arrayIds = new Array()
    for(var i = 0; i < req.body.arrs_timesheet_request_ids.length ; i++) {
        arrayIds.push(new mongoose.Types.ObjectId(req.body.arrs_timesheet_request_ids[i]))
    }
    var timesheetRequests = await KeyPayTimesheetRequestModel.aggregate([
        {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
        {$match : {_id: {$in : arrayIds}}},
        {$lookup:
        {
            from: "keypay_timesheets",
            localField: 'timesheet_id',
            foreignField: '_id',
            as: 'timesheet'
        }
        },
        {$unwind : "$timesheet"},
        {$lookup:
            {
                from: "staffs",
                localField: 'staff_id',
                foreignField: '_id',
                as: 'employee'
            }
        },
        {$unwind : "$employee"},
        {$sort: {'created_date': -1}}
    ]);

    for(var i = 0; i < timesheetRequests.length ; i++) {
        var requestObject = timesheetRequests[i];  
        requestObject.status = TimesheetStatus.ACCEPTED.key;
        await KeyPayTimesheetRequestModel.findOneAndUpdate({"_id": requestObject._id}, 
                        { $set: {
                            status: requestObject.status
                            }});
                             
        if(requestObject != null) {
            var timesheet = await KeyPayTimesheetModel.findOne({"_id": requestObject.timesheet_id});
            if(timesheet != null) {
                //Approve timesheet at position
                timesheet.CasdDStatus = TimesheetStatus.APPROVED.value;
                await KeyPayTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                    { $set: {
                        CasdDStatus: timesheet.CasdDStatus
                    }});

                //Push notification to employer when employee send request
                var receiver = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(requestObject.staff_id)})
                arrayAndroidTokens = new Array()
                arrayIOSTokens = new Array()
                if(receiver != null) {
                    var tokens = await DeviceModel.find({staff_id: receiver._id}, {device_token : 1, os: 1, _id : 0})
                    for (var m = 0; m < tokens.length; m++){
                        if(tokens[m].os == 1){
                            arrayIOSTokens.push(tokens[m].device_token)
                        } else {
                            arrayAndroidTokens.push(tokens[m].device_token)
                        }
                    }
                }
                var startDate = new Date(timesheet.startTime);
                var dateString = dateFormat(startDate, "dd/mm/yyyy")
                var senderFullname = sender != null ? sender.fullname : ""
                if(receiver != null){
                    if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                        var title = "CashD"
                        var body = senderFullname + " approved your request on " + dateString
                        await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "KEYPAY", senderFullname, "APPROVE_TIMESHEET_REQUEST", dateString, "", requestObject._id.toString())
                    }
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.sender_staff_id = sender != null ? sender._id : null
                    alertNotifications.receiver_staff_id = receiver._id
                    alertNotifications.system_code = "KEYPAY"
                    alertNotifications.type = "APPROVE_TIMESHEET_REQUEST"
                    alertNotifications.type_name = "Timesheet"
                    alertNotifications.entity_name = senderFullname
                    alertNotifications.from = "COMPANY"
                    alertNotifications.request_date = dateString
                    alertNotifications.reference_timsheet_id = null
                    alertNotifications.reference_request_id = requestObject._id
                    alertNotifications.created_date = new Date()
                    await alertNotifications.save()
                }
            }
        }
    }
    return res.json({success: true, result: timesheetRequests, message: '', code: 200});
};

exports.approveKeyPayMultipleTimesheets = async function(req, res){
    if(!req.body.arrs_timesheet_ids){
        return res.status(400).json({success: false, result: null, message: 'The field "arrs_timesheet_ids" is required.', code: 400, errorCode: "REQUIRE_ARRS_TIMESHEET_ID"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }
    var sender = null
    if(!req.body.employer_staff_id){
        sender = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.employer_staff_id)})
    } else {
        if(req.body.arrs_timesheet_ids.length > 0){
            var tsObject = await KeyPayTimesheetModel.findOne({"_id": req.body.arrs_timesheet_ids[0]});
            if(tsObject != null){
                var employers = await StaffModel.find({company_id: tsObject.company_id, is_allow_login_other_system: 1}, {_id:1, fullname: 1})
                if(employers.length > 0){
                    sender = employers[0]
                }
            }
        }
    }
    var senderFullname = sender != null ? sender.fullname : ""

    var timesheetIds = new Array()
    for (var i = 0; i < req.body.arrs_timesheet_ids.length ; i++) {
        var timesheetId = req.body.arrs_timesheet_ids[i];
        var timesheet = await KeyPayTimesheetModel.findOne({"_id": timesheetId});
        if(timesheet != null){
            await KeyPayTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                        { $set: {
                            CasdDStatus: TimesheetStatus.APPROVED.value
                        }});
            timesheetIds.push(timesheet._id)
            //Update all requests with PENDING status of this timesheet to Accepted
            await KeyPayTimesheetRequestModel.findOneAndUpdate({"timesheet_id": timesheet._id, "status" : TimesheetStatus.PENDING.key}, 
                        { $set: {
                            status: TimesheetStatus.ACCEPTED.key
                        }});
                
            //Push notification to employer when employee send request
            var receiver = await StaffModel.findOne({system_employee_id: timesheet.employeeId, company_id: timesheet.company_id})
            arrayAndroidTokens = new Array()
            arrayIOSTokens = new Array()
            if(receiver != null) {
                var tokens = await DeviceModel.find({staff_id: receiver._id}, {device_token : 1, os: 1, _id : 0})
                for (var m = 0; m < tokens.length; m++){
                    if(tokens[m].os == 1){
                        arrayIOSTokens.push(tokens[m].device_token)
                    } else {
                        arrayAndroidTokens.push(tokens[m].device_token)
                    }
                }
            }
            var startDate = new Date(timesheet.startTime);
            var dateString = dateFormat(startDate, "dd/mm/yyyy")
            if(receiver != null){
                if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                    var title = "CashD"
                    var body = senderFullname + " approved your timesheet on " + dateString
                    await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "KEYPAY", senderFullname, "APPROVE_TIMESHEET", dateString, "", timesheetId)
                }
                var alertNotifications = new AlertNotificationModel()
                alertNotifications.sender_staff_id = sender != null ? sender._id : null
                alertNotifications.receiver_staff_id = receiver._id
                alertNotifications.system_code = "KEYPAY"
                alertNotifications.type = "APPROVE_TIMESHEET"
                alertNotifications.type_name = "Timesheet"
                alertNotifications.entity_name = senderFullname
                alertNotifications.from = "COMPANY"
                alertNotifications.request_date = dateString
                alertNotifications.reference_timsheet_id = null
                alertNotifications.reference_request_id = timesheet._id
                alertNotifications.created_date = new Date()
                await alertNotifications.save()
            }
        } 
    }
    var timesheetExistedOfPeriod = await KeyPayTimesheetModel.aggregate([
        {$match : {_id: {$in : timesheetIds}}},
        {$lookup:
        {
            from: "staffs",
            localField: 'employeeId',
            foreignField: 'system_employee_id',
            as: 'employee'
        }
        },
        {$unwind : "$employee"},
        {$sort: {'created_date': -1}}
    ]);
    return res.json({success: true, result: timesheetExistedOfPeriod, message: '', code: 200});
};

exports.rejectKeyPayTimesheetRequest = async function(req, res){
    if(!req.body.timesheet_request_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_request_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_REQUEST_ID"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }
    await KeyPayTimesheetRequestModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.timesheet_request_id)}, 
                    { $set: {
                        status: TimesheetStatus.REJECTED.key
                        }});
    var requestObject = null;
    var timesheetRequests = await KeyPayTimesheetRequestModel.aggregate([
        {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
        {$match : {"_id": new mongoose.Types.ObjectId(req.body.timesheet_request_id)}},
        {$lookup:
        {
            from: "keypay_timesheets",
            localField: 'timesheet_id',
            foreignField: '_id',
            as: 'timesheet'
        }
        },
        {$unwind : "$timesheet"},
        {$lookup:
            {
                from: "staffs",
                localField: 'staff_id',
                foreignField: '_id',
                as: 'employee'
            }
        },
        {$unwind : "$employee"},
        {$sort: {'created_date': -1}}
    ]); 
    if(timesheetRequests.length > 0){
        requestObject = timesheetRequests[0]

        var sender = null
        if(!req.body.employer_staff_id){
            sender = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.employer_staff_id)})
        } else {
            var staff = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(requestObject.staff_id)})
            if(staff != null){
                var employers = await StaffModel.find({company_id: staff.company_id, is_allow_login_other_system: 1}, {_id:1, fullname: 1})
                if(employers.length > 0){
                    sender = employers[0]
                }
            }
        }
        var senderFullname = sender != null ? sender.fullname : ""
        //Push notification to employer when employee send request
        var receiver = await StaffModel.findOne({_id: requestObject.staff_id})
        arrayAndroidTokens = new Array()
        arrayIOSTokens = new Array()
        if(receiver != null) {
            var tokens = await DeviceModel.find({staff_id: receiver._id}, {device_token : 1, os: 1, _id : 0})
            for (var m = 0; m < tokens.length; m++){
                if(tokens[m].os == 1){
                    arrayIOSTokens.push(tokens[m].device_token)
                } else {
                    arrayAndroidTokens.push(tokens[m].device_token)
                }
            }
        }
        var startDate = new Date(requestObject.timesheet.startTime);
        var dateString = dateFormat(startDate, "dd/mm/yyyy")
        if(receiver != null){
            if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                var title = "CashD"
                var body = senderFullname + " rejected your request on " + dateString
                await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "KEYPAY", senderFullname, "REJECTED_TIMESHEET_REQUEST", dateString, "", requestObject._id.toString())
            }
            var alertNotifications = new AlertNotificationModel()
            alertNotifications.sender_staff_id = sender != null ? sender._id : null
            alertNotifications.receiver_staff_id = receiver._id
            alertNotifications.system_code = "KEYPAY"
            alertNotifications.type = "REJECTED_TIMESHEET_REQUEST"
            alertNotifications.type_name = "Timesheet"
            alertNotifications.entity_name = senderFullname
            alertNotifications.from = "COMPANY"
            alertNotifications.request_date = dateString
            alertNotifications.reference_timsheet_id = null
            alertNotifications.reference_request_id = requestObject._id
            alertNotifications.created_date = new Date()
            await alertNotifications.save()
        }
    }
    return res.json({success: true, result: requestObject, message: '', code: 200});
};

exports.getXeroDeductionTypes = async function(req, res){
    if(!req.query.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    var deductionTypes = await DeductionTypeModel.find({company_id: new mongoose.Types.ObjectId(req.query.company_id)})
    return res.json({success: true, result: deductionTypes, message: '', code: 200});
};

exports.changeXeroDeductionType = async function(req, res){
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.body.deduction_type_id){
        return res.status(400).json({success: false, result: null, message: 'The field "deduction_type_id" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_TYPE_ID"});
    }
    var deductionType = await DeductionTypeModel.findOne({_id: new mongoose.Types.ObjectId(req.body.deduction_type_id)})
    if(deductionType != null){
        await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, 
        { $set: {
            deduction_type_xero_id: deductionType._id
        }});
        return res.json({success: true, result: deductionType, message: '', code: 200});   
    } else {
        return res.status(400).json({success: false, result: null, message: '', code: 200});   
    }  
};

exports.changeXeroRefreshToken = async function(req, res){
    if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }
    if(!req.body.system_company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "system_company_id" is required.', code: 400, errorCode: "REQUIRE_SYSTEM_COMPANY_ID"});
    }
    if(!req.body.system_tenant_id){
        return res.status(400).json({success: false, result: null, message: 'The field "system_tenant_id" is required.', code: 400, errorCode: "REQUIRE_SYSTEM_TENANT_ID"});
    }
    if(!req.body.refresh_token){
        return res.status(400).json({success: false, result: null, message: 'The field "refresh_token" is required.', code: 400, errorCode: "REQUIRE_REFRESH_TOKEN"});
    }
    if(!req.body.system_base64_authentication){
        return res.status(400).json({success: false, result: null, message: 'The field "system_base64_authentication" is required.', code: 400, errorCode: "REQUIRE_SYSTEM_BASE64_AUTHEN"});
    }
    var staff = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.staff_id)})
    if(staff != null){
        var company = await CompanyModel.findOne({_id: staff.company_id, system_company_id: req.body.system_company_id})
        if(company != null){
            await CompanyModel.findOneAndUpdate({"_id": company._id}, 
            { $set: {
                system_refresh_token: req.body.refresh_token,
                system_base64_authentication: req.body.system_base64_authentication,
                system_tenant_id: req.body.system_tenant_id,
                limit_mail_refresh_token: 0,
                last_time_mail_refresh_token : 0
            }});
            return res.json({success: true, result: null, message: '', code: 200}); 
        } else {
            return res.status(400).json({success: false, result: null, message: 'Not found company', code: 209, errorCode: "NOT_FOUND_COMPANY"});   
        }
    } else {
        return res.status(400).json({success: false, result: null, message: 'Not found employee', code: 209, errorCode: "NOT_FOUND_EMPLOYEE"});   
    }  
};

async function syncDataForAnEmployee(employee, companyObj){

    //Get new token from refresh token system_refresh_token
    if(companyObj.system_refresh_token != null){
        let headers = {
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let body = {
            grant_type: "refresh_token",
            client_id: process.env.KEYPAY_CLIENT_ID,
            client_secret: process.env.KEYPAY_CLIENT_SECRET,
            refresh_token: companyObj.system_refresh_token
        }
        let formData = querystring.stringify(body);
        let refreshTokenResult = await new Promise((resolve, reject) => {
                        request({url: process.env.KEYPAY_TOKEN_URL, method: 'POST', headers: headers, body: formData}, function (error, res, body) {
                            if (!error) {
                                resolve(body);
                            } else {
                                reject(error);
                            }
                        });
                }).catch((error) => {
                    
                });
        let refreshTokenJson = null
        try {
            refreshTokenJson = JSON.parse(refreshTokenResult);
        } catch (e) {
            refreshTokenJson = null
        }        
       if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
            let date = new Date();
            let firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
            firstDay.addMonths(-1)
            let lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
            //Set to end of day
            lastDay = lastDay.addHours(23)
            let firstDayString = dateFormat(firstDay, "yyyy-mm-dd'T'HH:MM:ss")
            let lastDayString = dateFormat(lastDay, "yyyy-mm-dd'T'HH:MM:ss")

            let newAccessToken = refreshTokenJson.access_token
            let headers = {
                            Authorization: "Bearer " + newAccessToken,
                            "Accept" : "application/json"
                            }

            let companyUpdatingData = {
                                        system_refresh_token: refreshTokenJson.refresh_token,
                                        "is_fail_system_refresh_token": false
                                    }                            

            //Update refresh token
            await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                                                { $set: companyUpdatingData});

            //Get timesheets in current month
            const urlTimesheets = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/timesheet?$filter= StartTime ge '" + firstDayString  +"' and StartTime le '" + lastDayString + "' and EmployeeId eq '" + employee.system_employee_id + "'"
            const timesheetsJsonPromise = requestXeroApi(urlTimesheets, headers)    

            //Get Pay Schedule list 
            const urlPayScheduleList = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/payschedule" 
            const payScheduleListJsonPromise = requestXeroApi(urlPayScheduleList, headers) 
            

            const [timesheetsJson, 
                payScheduleListJson] = await Promise.all([
                    timesheetsJsonPromise, 
                    payScheduleListJsonPromise
                ]);

            //Sync pay schedules
            let payScheduleIds = Array()
            if(payScheduleListJson != null) {
                for(let q = 0; q < payScheduleListJson.length; q++){
                    let paySchedule = payScheduleListJson[q]
                    let conditionSchedule = {
                        "company_id": companyObj._id,
                        "payScheduleId": paySchedule.id
                    }
                    let payScheduleObj = await KeyPayPayScheduleModel.findOne(conditionSchedule)
                    if(payScheduleObj == null){
                        let keypaySchedule = new KeyPayPayScheduleModel();
                        keypaySchedule.company_id = companyObj._id;
                        keypaySchedule.payScheduleId = paySchedule.id;
                        keypaySchedule.name = paySchedule.name;
                        keypaySchedule.frequency = paySchedule.frequency;
                        keypaySchedule.lastPayRun = paySchedule.lastPayRun;
                        keypaySchedule.lastDatePaid = paySchedule.lastDatePaid;
                        payScheduleObj = await keypaySchedule.save()
                    } else {
                        await KeyPayPayScheduleModel.findOneAndUpdate({"_id": payScheduleObj._id}, 
                        { $set: {
                            name : paySchedule.name,
                            frequency : paySchedule.frequency,
                            lastPayRun : paySchedule.lastPayRun,
                            lastDatePaid : paySchedule.lastDatePaid
                            }});
                    }
                    payScheduleIds.push(payScheduleObj._id)
                }
            }

            let lendeLinks = await LenderLinkCompanyModel.aggregate([
                                    {
                                        $match: {
                                            "company_id": companyObj._id,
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
            let lenderOfCompany = null                
            if(lendeLinks.length > 0){
                lenderOfCompany = lendeLinks[0].lender
            } 
            let automatcherBSBLive = null
            let automatcherAccountNumberLive = null
            let automatcherBSBTest = null
            let automatcherAccountNumberTest = null
            if(lenderOfCompany != null){
                let setting = await SettingsModel.findOne({})
                if(lenderOfCompany.live_receivables_account_number != null){
                    if(setting != null){
                        automatcherBSBLive = await CommonController.decryption(setting.encryption_key, lenderOfCompany.live_receivables_account_bsb)
                        automatcherAccountNumberLive = await CommonController.decryption(setting.encryption_key, lenderOfCompany.live_receivables_account_number)
                    }
                }
                if(lenderOfCompany.test_receivables_account_number != null){
                    if(setting != null){
                        automatcherBSBTest = await CommonController.decryption(setting.encryption_key, lenderOfCompany.test_receivables_account_bsb)
                        automatcherAccountNumberTest = await CommonController.decryption(setting.encryption_key, lenderOfCompany.test_receivables_account_number)
                    }
                }
            }
            
            //Get employee detail 
            let urlEmployeesDetail = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/employee/unstructured/" + employee.system_employee_id
            let employeesDetailJson = await requestXeroApi(urlEmployeesDetail, headers)
            
            if(employeesDetailJson == null){
                return false
            }
            //Sync employee (information and payrate)
            let locationIds = Array()
            if(employeesDetailJson.locations != null){
                let locations = employeesDetailJson.locations.split("|")
                let locationSystemNames = Array()
                for(let u = 0; u < locations.length; u++){
                    locationSystemNames.push(locations[u])
                }
            
                if(locationSystemNames.length > 0){
                    let locationObjs = await KeyPayLocationsModel.find({
                        company_id: companyObj._id,
                        fully_qualified_name: {$in : locationSystemNames}
                    });
                    
                    for(let b = 0; b < locationObjs.length; b++){
                        locationIds.push(locationObjs[b]._id)
                    }
                }
            }
            
            let isSalaryWage = 1
            if(employeesDetailJson.isEnabledForTimesheets == "Enabled"){
                isSalaryWage = 2
            } else if(employeesDetailJson.isEnabledForTimesheets == "Disabled"){
                isSalaryWage = 1
            } else if(employeesDetailJson.isEnabledForTimesheets == "EnabledForExceptions"){
                isSalaryWage = 3
            }    

            //Save Pay Schedule to employee
            let scheduleObjectId = null
            if(employeesDetailJson.paySchedule != null){
                for(let q = 0; q < payScheduleListJson.length; q++){
                    if(payScheduleListJson[q].name === employeesDetailJson.paySchedule){
                        let scheduleObject = payScheduleListJson[q]
                        let conditionSchedule = {
                            "company_id": companyObj._id,
                            "payScheduleId": scheduleObject.id
                        }
                        let payScheduleObj = await KeyPayPayScheduleModel.findOne(conditionSchedule)
                        scheduleObjectId = payScheduleObj._id
                        break
                    }
                }
            }

            let conditionEmployee = {
                "company_id": companyObj._id,
                "system_employee_id": employeesDetailJson.id
            }
            let employeeObj = await StaffModel.findOne(conditionEmployee)

            let employeeId = null
            if(employeeObj != null){
                employeeId = employeeObj._id
                
                //calculate rate per hour
                let ratePerHour = 0
                if(employeesDetailJson.rateUnit != null){
                    if(employeesDetailJson.rateUnit == "Daily"){
                        ratePerHour = employeesDetailJson.rate/employeesDetailJson.hoursPerDay
                    } else if(employeesDetailJson.rateUnit == "Hourly"){
                        ratePerHour = employeesDetailJson.rate
                    } else if(employeesDetailJson.rateUnit == "Annually"){
                        ratePerHour = employeesDetailJson.rate/(52*employeesDetailJson.hoursPerWeek)
                    }
                }

                let status = employeeObj.is_active
                if(employeeObj.is_allow_login_other_system == 0 && employeesDetailJson.status == "Terminated"){
                    //Only for employee
                    status = StaffStatus.TERMINATED.value
                } else {
                    if(employeeObj.is_active == StaffStatus.TERMINATED.value){
                        status = StaffStatus.ACTIVE.value
                    }
                }
                
                //Need to remove this employee on Tmp staff collection
                const deleteUnregisteredStaff = UnregisteredStaffModel.deleteMany({  "company_id": companyObj._id,
                                                        "system_employee_id": employeesDetailJson.id});

                //Update Including Loading Rate
                let urlPayRateList = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/employee/" + employeesDetailJson.id + "/payrate"
                let urlPayRateJson = await requestXeroApi(urlPayRateList, headers)
                
                let currentRate = employeesDetailJson.rate
                if(urlPayRateJson != null){
                    for(let u = 0; u < urlPayRateJson.length; u++){
                        let payrate = urlPayRateJson[u]
                        if(payrate != null && payrate.isPrimaryPayCategory == true){
                            currentRate = payrate.calculatedRate
                            break
                        }
                    }
                }

                const updateStaff = StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                    { $set: {
                            first_name: employeesDetailJson.firstName,
                            last_name: employeesDetailJson.surname,
                            fullname: employeesDetailJson.firstName + " " + employeesDetailJson.surname,
                            keypay_rate_unit: employeesDetailJson.rateUnit,
                            hours_per_day: employeesDetailJson.hoursPerDay,
                            hours_per_week: employeesDetailJson.hoursPerWeek,
                            rate: currentRate,
                            rate_per_hour: ratePerHour,
                            salary_wag: isSalaryWage,
                            automatically_pay_employee: employeesDetailJson.automaticallyPayEmployee,
                            keypay_pay_schedule_id: scheduleObjectId,
                            keypay_primary_pay_category: employeesDetailJson.primaryPayCategory,
                            suburb: employeesDetailJson.postalState,
                            key_pay_work_types: employeesDetailJson.workTypes,
                            keypay_location_ids: locationIds,
                            start_date: employeesDetailJson.startDate,
                            is_active: status
                    }});
                await Promise.all([updateStaff, deleteUnregisteredStaff])
            } else {
                return false
            }  

            //Sync bank accounts
            let urlBanksList = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/employee/" + employeeObj.system_employee_id + "/bankaccount"
            let urlBanksJson = await requestXeroApi(urlBanksList, headers)
            let bankIds = Array()
            let cashBankAccountId = null
            let cashBankAccountTestId = null

            if(urlBanksJson != null && Array.isArray(urlBanksJson)){
                for(let u = 0; u < urlBanksJson.length; u++){
                    let bank = urlBanksJson[u]
                    if(bank != null && bank.accountNumber != null && bank.accountNumber.length > 0){
                        let conditionBank = {
                            "staff_id": employeeObj._id,
                            "bank_system_id": bank.id
                        } 
                        let bankObj = await BankAccountModel.findOne(conditionBank)
                        let hidenBankNumber = await CommonController.generateBankNumber(bank.accountNumber)
                        let encryptionBankNumber = await CommonController.encryption(employeeObj.encryption_key, bank.accountNumber)
                        let encryptionbsbNumber = await CommonController.encryption(employeeObj.encryption_key, bank.bsb)

                        if(bankObj != null){
                            await BankAccountModel.findOneAndUpdate({"_id": bankObj._id}, 
                            { $set: {
                                    bank_name: "",
                                    bank_account_name: bank.accountName,
                                    bank_bsb_number: "",
                                    bank_bsb_number_encryption: encryptionbsbNumber,
                                    bank_account_number: hidenBankNumber,
                                    bank_account_number_encryption: encryptionBankNumber,
                                    is_from_other_system: true
                            }});
                            bankIds.push(bankObj._id)
                            if(automatcherAccountNumberLive != null 
                                && automatcherAccountNumberLive == bank.accountNumber
                                && automatcherBSBLive.replace("-", "") == bank.bsb){
                                    cashBankAccountId = bankObj._id
                            }
                            if(automatcherAccountNumberTest != null 
                                && automatcherAccountNumberTest == bank.accountNumber
                                && automatcherBSBTest.replace("-", "") == bank.bsb){
                                    cashBankAccountTestId = bankObj._id
                            }
                        } else {
                            let bankAccount = new BankAccountModel();
                            bankAccount.staff_id = employeeObj._id,
                            bankAccount.bank_system_id = bank.id,
                            bankAccount.bank_name = "",
                            bankAccount.bank_account_name = bank.accountName,
                            bankAccount.bank_bsb_number = "",
                            bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
                            bankAccount.bank_account_number = hidenBankNumber,
                            bankAccount.bank_account_number_encryption = encryptionBankNumber,
                            bankAccount.is_from_other_system = true,
                            bankAccount.created_date = new Date()    
                            let ba = await bankAccount.save()
                            bankIds.push(ba._id)
                            if(automatcherAccountNumberLive != null 
                                && automatcherAccountNumberLive == bank.accountNumber
                                && automatcherBSBLive.replace("-", "") == bank.bsb){
                                    cashBankAccountId = ba._id
                            }
                            if(automatcherAccountNumberTest != null 
                                && automatcherAccountNumberTest == bank.accountNumber
                                && automatcherBSBTest.replace("-", "") == bank.bsb){
                                    cashBankAccountTestId = ba._id
                            }
                        }
                    }
                }
                //Remove banks which are deleted from KeyPay
                const deleteBankAccount = BankAccountModel.deleteMany({staff_id : employeeObj._id, is_from_other_system: true, _id: {$nin: bankIds}})
                const updateStaff = StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                    { $set: {
                            is_bank_account_encrypted: true,
                            cashd_bank_account_id : cashBankAccountId,
                            cashd_bank_account_test_id : cashBankAccountTestId
                    }});
                await Promise.all([deleteBankAccount, updateStaff])

                //Create CashD bank account
                let bodyJson = null
                let bodyJsonTest = null
                if(automatcherAccountNumberLive != null){
                    bodyJson = {
                        "accountName": "Live - CashD Transaction Account",//lenderOfCompany.bank_account_name
                        "accountNumber": automatcherAccountNumberLive,
                        "accountType": "Electronic",
                        "bsb": automatcherBSBLive.replace("-", ""),
                        "isEmployeeEditable": false,
                        "allocatedPercentage": 0.00000
                    }
                }
                if(automatcherAccountNumberTest != null){
                    bodyJsonTest = {
                        "accountName": "Test - CashD Transaction Account",//lenderOfCompany.bank_account_name
                        "accountNumber": automatcherAccountNumberTest,
                        "accountType": "Electronic",
                        "bsb": automatcherBSBTest.replace("-", ""),
                        "isEmployeeEditable": false,
                        "allocatedPercentage": 0.00000
                    }
                }
                
                if(bodyJson != null && cashBankAccountId == null){
                    //Write bank back to Keypay
                    let urlAddDeduction = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/employee/" + employeeObj.system_employee_id + "/bankaccount"
                    let bankResult = await new Promise((resolve, reject) => {
                                    request({url: urlAddDeduction, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
                                        if (!error) {
                                            resolve({statusCode : res.statusCode, body : body});
                                        } else {
                                            reject(error);
                                        }
                                    });
                            }).catch((error) => {
                                
                            });
                    if(bankResult != null && bankResult.statusCode == "200"){
                        let bank = bankResult.body.result;
                        let hidenBankNumber = await CommonController.generateBankNumber(bank.accountNumber)
                        let encryptionBankNumber = await CommonController.encryption(employeeObj.encryption_key, bank.accountNumber)
                        let encryptionbsbNumber = await CommonController.encryption(employeeObj.encryption_key, bank.bsb)
                        let bankAccount = new BankAccountModel();
                                bankAccount.staff_id = employeeObj._id,
                                bankAccount.bank_system_id = bank.id,
                                bankAccount.bank_name = "",
                                bankAccount.bank_account_name = bank.accountName,
                                bankAccount.bank_bsb_number = "",
                                bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
                                bankAccount.bank_account_number = hidenBankNumber,
                                bankAccount.bank_account_number_encryption = encryptionBankNumber,
                                bankAccount.is_from_other_system = true ,
                                bankAccount.created_date = new Date()     
                        let ba = await bankAccount.save()
                        await StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                        { $set: {
                            cashd_bank_account_id: ba._id
                        }});
                    }
                }

                if(bodyJsonTest != null && cashBankAccountTestId == null){
                    //Write ductions back to Keypay
                    let urlAddDeduction = "https://api.yourpayroll.com.au/api/v2/business/" + companyObj.system_company_id + "/employee/" + employeeObj.system_employee_id + "/bankaccount"
                    let bankResult = await new Promise((resolve, reject) => {
                                    request({url: urlAddDeduction, method: 'POST', headers: headers, json: bodyJsonTest}, function (error, res, body) {
                                        if (!error) {
                                            resolve({statusCode : res.statusCode, body : body});
                                        } else {
                                            reject(error);
                                        }
                                    });
                            }).catch((error) => {
                                
                            });
                    if(bankResult != null && bankResult.statusCode == "200"){
                        let bank = bankResult.body.result;
                        let hidenBankNumber = await CommonController.generateBankNumber(bank.accountNumber)
                        let encryptionBankNumber = await CommonController.encryption(employeeObj.encryption_key, bank.accountNumber)
                        let encryptionbsbNumber = await CommonController.encryption(employeeObj.encryption_key, bank.bsb)
                        let bankAccount = new BankAccountModel();
                                bankAccount.staff_id = employeeObj._id,
                                bankAccount.bank_system_id = bank.id,
                                bankAccount.bank_name = "",
                                bankAccount.bank_account_name = bank.accountName,
                                bankAccount.bank_bsb_number = "",
                                bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
                                bankAccount.bank_account_number = hidenBankNumber,
                                bankAccount.bank_account_number_encryption = encryptionBankNumber,
                                bankAccount.is_from_other_system = true,
                                bankAccount.created_date = new Date()      
                        let ba = await bankAccount.save()
                        await StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                        { $set: {
                            cashd_bank_account_test_id: ba._id
                        }});
                    }
                }
            }           

            let timesheetExistedOfCurrentMonthConditions = {
                company_id : companyObj._id,
                employeeId: employee.system_employee_id,
                startTime: { $gte: firstDayString },
                startTime: { $lte: lastDayString }
            }
            let timesheetExistedOfCurrentMonth = await KeyPayTimesheetModel.find(timesheetExistedOfCurrentMonthConditions, {timesheetId: 1});
            let existedTimesheetIds = Array()
            for(let l = 0; l < timesheetExistedOfCurrentMonth.length; l++){
                existedTimesheetIds.push(timesheetExistedOfCurrentMonth[l].timesheetId)
            }

            if(timesheetsJson != null){
                for(let m = 0;  m < timesheetsJson.length; m+=10){
                    let timesheeetTasks = timesheetsJson.slice(m, m + 10).map(async timesheet => {
                        let timesheetConditions = {
                            company_id : companyObj._id,
                            timesheetId: timesheet.id
                        }
                        let timesheetExisted = await KeyPayTimesheetModel.findOne(timesheetConditions);
                        
                        if(timesheet.status === "Rejected"){
                            //Update all requests to rejected
                            if(timesheetExisted != null){
                                await KeyPayTimesheetRequestModel.findOneAndUpdate({"timesheet_id": timesheetExisted._id}, 
                                { $set: {
                                    status: TimesheetStatus.REJECTED.key
                                }});
                            }
                        } else {
                            existedTimesheetIds = existedTimesheetIds.filter(function(item) {
                                return item != timesheet.id
                            })
                            //Calculate:  Total hours and total breaks of each timesheet
                            let startDate = new Date(timesheet.startTime)
                            let endDate = new Date(timesheet.endTime)
                            let workedHours = Math.abs(endDate - startDate) / 36e5

                            let breakHours = 0 
                            if(timesheet.breaks != null && timesheet.breaks.length > 0){
                                for(let q = 0; q < timesheet.breaks.length; q++){
                                    let bk = timesheet.breaks[q]
                                    let breakStartDate = new Date(bk.startTime)
                                    let breakEndDate = new Date(bk.endTime)
                                    breakHours += Math.abs(breakEndDate - breakStartDate) / 36e5
                                }
                            }
                            if(workedHours >= 5 && breakHours == 0){
                                breakHours = 0.5 // default break = 0.5 hour
                            }
                            if(timesheetExisted == null){
                                let cashDStatus = TimesheetStatus.PENDING.value
                                if(timesheet.status === "Approved" || timesheet.status === "Processed"){
                                    cashDStatus = TimesheetStatus.APPROVED.value
                                }
                                let keypayTimesheet = new KeyPayTimesheetModel();
                                keypayTimesheet.company_id = companyObj._id;
                                keypayTimesheet.timesheetId = timesheet.id;
                                keypayTimesheet.CasdDStatus = cashDStatus;
                                keypayTimesheet.employeeId = timesheet.employeeId;
                                keypayTimesheet.startTime = timesheet.startTime;
                                keypayTimesheet.endTime = timesheet.endTime;
                                keypayTimesheet.workTypeId = timesheet.workTypeId;
                                keypayTimesheet.locationId = timesheet.locationId;
                                keypayTimesheet.breaks = timesheet.breaks;
                                keypayTimesheet.workedHours = workedHours.toFixed(5),
                                keypayTimesheet.breakHours = breakHours.toFixed(5),
                                keypayTimesheet.status = timesheet.status;
                                keypayTimesheet.fullyQualifiedLocationName = timesheet.fullyQualifiedLocationName;
                                keypayTimesheet.submittedByUser = timesheet.submittedByUser;
                                await keypayTimesheet.save()
                            } else {
                                let cashDStatus = timesheetExisted.CashDStatus
                                if(timesheet.status === "Approved" || timesheet.status === "Processed"){
                                    if(cashDStatus != TimesheetStatus.APPROVED.value){
                                        cashDStatus = TimesheetStatus.APPROVED.value
                                        //Update all requests with PENDING status of this timesheet to Accepted
                                        await KeyPayTimesheetRequestModel.findOneAndUpdate({"timesheet_id": timesheetExisted._id}, 
                                            { $set: {
                                                status: TimesheetStatus.ACCEPTED.key
                                            }});
                                    }
                                } else if (timesheet.status === "Submitted"){
                                    if(cashDStatus != TimesheetStatus.PENDING.value){
                                        cashDStatus = TimesheetStatus.PENDING.value
                                        //Update all requests to PENDING
                                        await KeyPayTimesheetRequestModel.findOneAndUpdate({"timesheet_id": timesheetExisted._id}, 
                                            { $set: {
                                                status: TimesheetStatus.PENDING.key
                                            }});
                                    }
                                }
                                await KeyPayTimesheetModel.findOneAndUpdate({"_id": timesheetExisted._id}, 
                                { $set: {
                                    CasdDStatus: cashDStatus,
                                    employeeId : timesheet.employeeId,
                                    startTime : timesheet.startTime,
                                    endTime : timesheet.endTime,
                                    workTypeId : timesheet.workTypeId,
                                    locationId : timesheet.locationId,
                                    breaks : timesheet.breaks,
                                    workedHours: workedHours.toFixed(5),
                                    breakHours: breakHours.toFixed(5),
                                    status : timesheet.status,
                                    fullyQualifiedLocationName : timesheet.fullyQualifiedLocationName,
                                    submittedByUser : timesheet.submittedByUser,
                                    }});
                            }
                        }
                    })
                    await Promise.all(timesheeetTasks)
                }
            }

            if(existedTimesheetIds.length > 0){
                await KeyPayTimesheetModel.deleteMany({company_id : companyObj._id, timesheetId: {$in: existedTimesheetIds}});
            } 

            const getKeyPayPaySchedules = KeyPayPayScheduleModel.find({company_id: companyObj._id});
            const updateCompany = CompanyModel.findOneAndUpdate({"_id": companyObj._id}, {$set: {last_synced: new Date()}});

            const [
                keyPayPaySchedules
            ] = await Promise.all([
                getKeyPayPaySchedules,
                updateCompany
            ])
            //General Pay Period default
            for(let h = 0; h < keyPayPaySchedules.length; h++){
                let schedule = keyPayPaySchedules[h]
                if(schedule.lastPayRun != null){
                    let lastPayRun = new Date(schedule.lastPayRun)
                    let startDate = lastPayRun.addDays(1)
                    let today = new Date()

                    let diffTime = today.getTime() - startDate.getTime();
                    let diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                    if(diffTime > 0){
                        diffDays = diffDays - 1
                    }

                    let startNewPeriod = null
                    let endNewPeriod = null
                    if(schedule.frequency === "Weekly"){
                        // Week
                        let divDays = parseInt(diffDays/7)
                        if(diffTime < 0){
                            divDays = divDays - 1
                        }
                        startNewPeriod = startDate.addDays(divDays*7).getTime()
                        endNewPeriod = startDate.addDays(divDays*7 + 6).getTime()
                    } else if(schedule.frequency === "Fortnightly"){
                        // 2 Weeks
                        let totalDaysOfPeriod = 7 * 2
                        let divDays = parseInt(diffDays/totalDaysOfPeriod)
                        if(diffTime < 0){
                            divDays = divDays - 1
                        }
                        startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
                        endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
                    } else if(schedule.frequency === "Monthly"){
                        // month
                        let divMonths = monthDiff(today, startDate)
                        
                        startNewPeriod = startDate.addMonths(divMonths).getTime()
                        startDate.addMonths(1)
                        endNewPeriod = startDate.addDays(-1)
                    }
                    
                    if(startNewPeriod != null && endNewPeriod != null){
                        let firstDayString = dateFormat(startNewPeriod, "yyyy-mm-dd")
                        let lastDayString = dateFormat(endNewPeriod, "yyyy-mm-dd")
                        let today = new Date();
                        today.setUTCHours(0, 0, 0, 0)
                        let conditionPeriod = {
                            "company_id": companyObj._id,
                            "start_date":  firstDayString,
                            "end_date":  lastDayString,
                            "keypay_pay_schedule_id": schedule._id
                        }
                        let payPeriod = await PayPeriod.findOne(conditionPeriod)
                        if(payPeriod == null){
                                let newPayPeriod = new PayPeriod({
                                        company_id: companyObj._id,
                                        start_date: firstDayString,
                                        end_date: lastDayString,
                                        keypay_pay_schedule_id: schedule._id,
                                        pay_calendar_type: schedule.frequency,
                                        type_period: 1,
                                        created_date: new Date()
                                    });
                                payPeriodObj = await newPayPeriod.save(); 
                        }
                    }
                }
            }

            //General default periods for each employee
            if(scheduleObjectId != null){
                let paySchedule = await KeyPayPayScheduleModel.findOne({"_id": scheduleObjectId})
                if(paySchedule != null) {
                    //Get current period
                    let today = new Date();
                    today.setUTCHours(0, 0, 0, 0)
                    let conditionPeriod = {
                        "company_id": companyObj._id,
                        "start_date":  {$lte: today},
                        "end_date":  {$gte: today},
                        "keypay_pay_schedule_id": paySchedule._id
                    }
                    //Only get lastest pay period
                    let payPeriods = await PayPeriod.find(conditionPeriod).sort({_id:-1}).limit(1)
                    if(payPeriods.length > 0){
                        
                        let payPeriod = payPeriods[0]
                        let conditionPayCalculate = {
                            "pay_period_id": payPeriod._id,
                            "staff_id": employee._id
                        }
                        //get pay calculate
                        let payCalculatePromise = PayCalculate.findOne(conditionPayCalculate)
                        //condition period
                        let conditionPeriod = {
                            "_id": {$ne: payPeriod._id},
                            "company_id": companyObj._id,
                            "start_date":  {$lte: today},
                            "end_date":  {$gte: today}
                        }
                        //get pay period
                        let currentPeriodsPromise = PayPeriod.aggregate([
                            {$match : conditionPeriod },
                            {$lookup:
                            {
                                from: "pay_calculates",
                                localField: '_id',
                                foreignField: 'pay_period_id',
                                as: 'pay_calculate'
                            }
                            },
                            {$unwind : "$pay_calculate"},
                            {$match : {"pay_calculate.staff_id": employee._id}}
                        ]);
                        
                        const [payCalculate, currentPeriods] = await Promise.all([payCalculatePromise, currentPeriodsPromise]);
                        //check null payCalculate
                        if(payCalculate == null){
                            let newPayCalculate = new PayCalculate({
                                pay_period_id: payPeriod._id,
                                staff_id: employee._id
                            });
                            await newPayCalculate.save();
                        } 
                        if(currentPeriods.length > 0){
                            for(let v = 0; v < currentPeriods.length; v++){
                                let p = currentPeriods[v]
                                if(p.pay_calculate != null && payPeriod != null){
                                    //Update deduction to new pay period, only deductions that are not sent back to the payroll system
                                    await PayDeduction.updateMany({"pay_period_id": p._id, "staff_id": employee._id, is_write_back_system: 0}, 
                                            { $set: {
                                                    "pay_period_id": payPeriod._id
                                                }
                                            });
                                    const sentDeductionsCountRes = await PayDeduction.countDocuments({"pay_period_id": p._id, "staff_id": employee._id, is_write_back_system: 1})
                                        
                                    if(sentDeductionsCountRes == 0){
                                        //Delete Pay Calculate of that employee when no deductions are sent back to the payroll system
                                        await PayCalculate.deleteMany({_id: p.pay_calculate._id});
                                    }
                                }
                            }
                        }
                    } 
                    
                }
            }
        } else {
            await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                { $set: {
                        "is_fail_system_refresh_token": true
                }});
            if(companies != null && companies.length == 1){
                return false
            }    
        }
    } else {
        await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                { $set: {
                        "is_fail_system_refresh_token": true
                }});
        if(companies != null && companies.length == 1){
                return false
        }        
    }
    return true
}
module.exports.syncDataForAnEmployee = syncDataForAnEmployee;

function monthDiff(d1, d2) {
    var months = d1.getMonth() - d2.getMonth() 
    + (12 * (d1.getFullYear() - d2.getFullYear()));

    if(d1.getDate() < d2.getDate()){
        months--;
    }
    return months;
}

Date.prototype.addDays = function (num) {
  var value = this.valueOf();
  value += 86400000 * num;
  return new Date(value);
}

Date.prototype.addHours = function (num) {
    var value = this.valueOf();
    value += 3600000 * num;
    return new Date(value);
  }

Date.isLeapYear = function (year) { 
  return (((year % 4 === 0) && (year % 100 !== 0)) || (year % 400 === 0)); 
};

Date.getDaysInMonth = function (year, month) {
    return [31, (Date.isLeapYear(year) ? 29 : 28), 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month];
};

Date.prototype.isLeapYear = function () { 
    return Date.isLeapYear(this.getFullYear()); 
};

Date.prototype.getDaysInMonth = function () { 
    return Date.getDaysInMonth(this.getFullYear(), this.getMonth());
};

Date.prototype.addMonths = function (value) {
    var n = this.getDate();
    this.setDate(1);
    this.setMonth(this.getMonth() + value);
    this.setDate(Math.min(n, this.getDaysInMonth()));
    return this;
};