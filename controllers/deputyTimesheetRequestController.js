require('dotenv').config();
var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
var Enum = require('enum');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var DeputyTimesheetRequestModel = require("../models/deputy_timesheet_request");
let fs = require("fs")
var StaffModel = require("../models/staff");
var DeductionTypeModel = require("../models/xero/xero_deduction_type");
var SystemModel = require("../models/system");
var CompanyModel = require("../models/company");
var PayPeriod = require("../models/pay_period");
var Deduction = require("../models/deduction");
var PayDeduction = require("../models/pay_deduction");
var PayCalculate = require("../models/pay_calculate");
var DeviceModel = require("../models/device");
var querystring = require('querystring');
var request = require('request');
var dateFormat = require('dateformat');
var DeputyTimesheetModel = require("../models/deputy_timesheet");
var AlertNotificationModel = require("../models/alert_notification");
var pushNotification = require("../config/pushNotification");
var DeputyPayRuleModel = require("../models/deputy_pay_rule");
var UnregisteredStaffModel = require("../models/keypay/unregistered_staff");
var DeductionFileModel = require("../models/deduction_file");
var DeductionFilePeriodModel = require("../models/deduction_file_period");
var DeductionFileStaffModel = require("../models/deduction_file_staff");
var PayCalculateModel = require("../models/pay_calculate");
var PayPeriodOriginationModel = require("../models/pay_period_origination");
var CompanyBrandModel = require("../models/company_brand");
var CycleModel = require("../models/cycle");
var deductionFileController = require("../controllers/deductionFileController");
const { PRIVATE_SHARED_FILES_URL } = require('../config/config')
const path = require('path');

var TimesheetStatus = new Enum({'PENDING': 0, 'APPROVED': 1, 'ACCEPTED': 2, 'REJECTED': 3, 'REQUESTED': 4});
var StaffStatus = new Enum({'SUSPEND': 0, 'ACTIVE': 1, 'UNINVITE': 2, 'TERMINATED': 3});
const CommonController = require("./commonController");
const moment = require('moment'); 

exports.syncDataOfDeputyService = async function(req, res) {
    //Inrease timeout to 2 hours
    if(req != null){
        req.setTimeout(7200000)
    }
    var systemObj = await SystemModel.findOne({code :"DEPUTY"})
    if(systemObj == null){
        return
    }
    
    var companies = await CompanyModel.find({system_id: systemObj._id})
    await syncDataOfDeputyServiceMethod(req, systemObj, companies)
    return res.json({success: true, data: true, result: "Synced Deputy."});
}

async function syncDataOfDeputyServiceMethod(req, systemObj, companies){
    for(var i =0; i < companies.length; i++){
        var companyObj = companies[i]
        //0 = Pending, 1 = Active, 2 Inactive
        if(companyObj.is_active != 1){
            continue
        }
        //Sync timesheet
        //Get new token from refresh token system_refresh_token
        if(companyObj.system_refresh_token){
            let headersToken = {
                "Content-Type" : "application/x-www-form-urlencoded"
            }
            let body = {
                grant_type: "refresh_token",
                client_id: process.env.DEPUTY_CLIENT_ID,
                client_secret: process.env.DEPUTY_CLIENT_SECRET,
                refresh_token: companyObj.system_refresh_token,
                scope: "longlife_refresh_token",
                redirect_uri: companyObj.redirect_url
            }
            var formData = querystring.stringify(body);
            let urlRefreshToken = "https://" + companyObj.system_company_id + "/oauth/access_token";
            var refreshTokenResult = await new Promise((resolve, reject) => {
                request({url: urlRefreshToken, method: 'POST', headers: headersToken, body: formData}, function (error, res, body) {
                    if (!error) {
                        resolve(body);
                    } else {
                        reject(-1);
                    }
                });
            }).catch((error) => {
                console.log(-1)
            });
            var refreshTokenJson = null
            try {
                 refreshTokenJson = JSON.parse(refreshTokenResult);
            } catch (e) {
                refreshTokenJson = null
            }
            if(refreshTokenJson != null && !refreshTokenJson.error || refreshTokenJson != -1) {
                var date = new Date();
                var firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
                var lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
                //Set to end of day
                lastDay = lastDay.addHours(23)

                var firstDayStringCashD = dateFormat(firstDay, "yyyy-mm-dd")
                var lastDayStringCashD = dateFormat(lastDay, "yyyy-mm-dd")
                if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
                    //Update new refresh token for company
                    await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                    { $set: {
                            system_refresh_token: refreshTokenJson.refresh_token,
                            "is_fail_system_refresh_token": false
                        }});
                } else {
                    await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                    { $set: {
                            "is_fail_system_refresh_token": true
                    }});
                    if(companies != null && companies.length == 1){
                        return false
                    } else {
                        continue;
                    }
                }
                var newAccessToken = refreshTokenJson.access_token
                let headers = {
                    Authorization: "OAuth " + newAccessToken,
                    "Accept" : "application/json"
                }
                
                var isEnterprise = false;
                if(companyObj.is_enterprise != null){
                    isEnterprise = companyObj.is_enterprise;
                }
                const payRunJson = await checkIsEnterprise(isEnterprise, companyObj, headers);  

                // }

                //Sync employee information
                var currentPage = 0;
                var ITEM_COUNT = 1000
                var hasData = true
                while(hasData){
                    var urlEmployeeList = "https://" + companyObj.system_company_id + "/api/v1/resource/Employee/QUERY"
                    var employeeCondition = {
                                                "start" : currentPage*ITEM_COUNT,
                                                "max" : ITEM_COUNT
                                            }
                    // var employeeListJson = await requestXeroApi({url: urlEmployeeList, method: 'POST', headers: headers, json: employeeCondition});
                    var employeeListJson = await new Promise((resolve, reject) => {
                                                                        request({url: urlEmployeeList, method: 'POST', headers: headers, json: employeeCondition}, function (error, res, body) {
                                                                            if (!error) {
                                                                                resolve(body);
                                                                            } else {
                                                                                reject(error);
                                                                            }
                                                                        });
                                                                }).catch((error) => {
                                                                });
                    if(employeeListJson == null){
                        break
                    }
                    hasData = employeeListJson.length == ITEM_COUNT

                    if(employeeListJson.length > 0){
                        for(var q = 0; q < employeeListJson.length; q+=300){
                            var startDateOfTimesheet = new Date()
                            var employeeIdsOfTimesheet = []

                            await Promise.all(employeeListJson.slice(q, q + 300).map(async (employeeBase) => {
                                    var urlEmployee = "https://" + companyObj.system_company_id + "/api/v1/supervise/employee/" + employeeBase.Id
                                    var employee = await requestXeroApi({url: urlEmployee, headers: headers});
                                    if (employee != null) {
                                        var conditionEmployee = {
                                            "company_id": companyObj._id,
                                            "system_employee_id": employee.Id
                                        };
                                        var employeeObj = await StaffModel.findOne(conditionEmployee);
                                        if(employeeObj != null) {
                                            //Get location
                                            var brandId = null
                                            if(companyObj.is_enterprise != null && !isEnterprise){
                                                if(employee.Company != null){
                                                    var brandObj = await CompanyBrandModel.findOne({company_id: companyObj._id, system_brand_id: employee.Company.toString()})
                                                    if(brandObj != null){
                                                        brandId = brandObj._id
                                                    }
                                                }
                                            }

                                            var status = employeeObj.is_active
                                            if(employeeObj.is_allow_login_other_system == 0 && employee.Active == false){
                                                //Only for employee
                                                status = StaffStatus.TERMINATED.value
                                            } else {
                                                if(employeeObj.is_active == StaffStatus.TERMINATED.value){
                                                    status = StaffStatus.ACTIVE.value
                                                }
                                            }
                                            var startDateEmployee = null;
                                            if(employee.StartDate != null){
                                                startDateEmployee = new Date(employee.StartDate.substr(0, 10)).toISOString()
                                            }                         
                                            const updateStaff = StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                                            { $set: {
                                                    first_name: employee.FirstName,
                                                    last_name: employee.LastName,
                                                    fullname: employee.FirstName + " " + employee.LastName,
                                                    mobile: employee.Mobile,
                                                    start_date: startDateEmployee,
                                                    deputy_payroll_id: employee.PayrollId,
                                                    company_brand_id: brandId,
                                                    is_active: status

                                            }});
                                            //Need to remove this employee on Tmp staff collection
                                            const deleteCompanyInKeypayTmpStaff = UnregisteredStaffModel.deleteMany({  "company_id": companyObj._id,
                                                                                    "system_employee_id": employee.Id});   

                                            await Promise.all([updateStaff, deleteCompanyInKeypayTmpStaff])                                            
                                            // if(employee.AllowAppraisal != null && employee.AllowAppraisal){
                                            //     isEnterprise = true
                                            // }        

                                            //Gererate pay period from Deputy if account is enterprise
                                            var today = new Date();
                                            var payPeriod = null;
                                            if(isEnterprise){
                                                //Get pay runs from Deputy
                                                var urlEmployeePaycycleList = "https://" + companyObj.system_company_id + "/api/v1/resource/EmployeePaycycle/QUERY"
                                                var bodyJson = {"search":{"s1":{"field":"EmployeeId", "type":"in", "data": [employeeObj.system_employee_id]}},
                                                                    "sort" : {"PeriodId" : "desc"}}
                                                var employeePaycycleJson = await new Promise((resolve, reject) => {
                                                                request({url: urlEmployeePaycycleList, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
                                                                    if (!error) {
                                                                        resolve(body);
                                                                    } else {
                                                                        reject(error);
                                                                    }
                                                                });
                                                        }).catch((error) => {
                                                        });
                                                if(payRunJson != null && employeePaycycleJson != null && employeePaycycleJson.length >0){
                                                    var employeePaycycle = employeePaycycleJson[0]
                                                    if(payRunJson[employeePaycycle.PeriodId] != null){
                                                        //Convert today to timezone of Payroll system
                                                        let startDateTz = moment.parseZone(payRunJson[employeePaycycle.PeriodId].DateStart)
                                                        let offset = startDateTz.utcOffset()
                                                        today = new Date(today.getTime() + (60000*(today.getTimezoneOffset() + offset)));
                                                        today.setUTCHours(0, 0, 0, 0)

                                                        payPeriod = await PayPeriod.findOne({company_id: companyObj._id, system_payroll_id: employeePaycycle.PeriodId})
                                                    }
                                                }        
                                            } else {
                                                today.setUTCHours(0, 0, 0, 0)
                                                if(employeeObj.pay_period_origination_id == null){
                                                    return false;
                                                }
                                                var paySchedule = await PayPeriodOriginationModel.findOne({"_id": employeeObj.pay_period_origination_id})
                                                if(paySchedule != null) {
                                                    //Get current period
                                                    var conditionPeriod = {
                                                        "company_id": companyObj._id,
                                                        "start_date":  {$lte: today},
                                                        "end_date":  {$gte: today},
                                                        "pay_period_origination_id": paySchedule._id
                                                    }
                                                    //Only get lastest pay period
                                                    var payPeriods = await PayPeriod.find(conditionPeriod).sort({_id:-1}).limit(1)
                                                    if(payPeriods.length > 0){
                                                        payPeriod = payPeriods[0]
                                                    } 
                                                }   
                                            }

                                            if(payPeriod != null){
                                                var conditionPayCalculate = {
                                                    "pay_period_id": payPeriod._id,
                                                    "staff_id": employeeObj._id
                                                }
                                                var payCalculate = await PayCalculate.findOne(conditionPayCalculate)
                                                if(payCalculate == null){
                                                    var newPayCalculate = new PayCalculate({
                                                        pay_period_id: payPeriod._id,
                                                        staff_id: employeeObj._id
                                                    });
                                                    await newPayCalculate.save();
                                                } 

                                                //Update last pay_period_origination_id to each employee for enterprise
                                                if(isEnterprise){
                                                        await StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                                                                    { $set: {
                                                                            pay_period_origination_id: payPeriod.pay_period_origination_id
                                                                    }});
                                                }
                                                var conditionPeriod = {
                                                    "_id": {$ne: payPeriod._id},
                                                    "company_id": companyObj._id,
                                                    "start_date":  {$lte: today},
                                                    "end_date":  {$gte: today}
                                                }
                                                var currentPeriods = await PayPeriod.aggregate([
                                                    {$match : conditionPeriod },
                                                    {
                                                        $lookup: {
                                                        from: "pay_calculates",
                                                        let: {"pay_period_id": "$_id"},
                                                        pipeline: [
                                                            {
                                                                "$match": {
                                                                    "$expr": {
                                                                        "$and": [
                                                                            {
                                                                            "$eq": ["$pay_period_id", "$$pay_period_id"]
                                                                            },
                                                                            {
                                                                            "$eq": ["$staff_id", employeeObj._id]
                                                                            }
                                                                        ]
                                                                    }
                                                                }
                                                            }
                                                        ],
                                                        as: 'pay_calculate'
                                                        }
                                                    },
                                                    {$unwind : "$pay_calculate"}
                                                ]);
                                                
                                                let isNewCurrentPayPeriod = new Date(payPeriod.start_date) <= today && today <= new Date(payPeriod.end_date)
                                                if(currentPeriods.length > 0 && isNewCurrentPayPeriod){
                                                    for(var v = 0; v < currentPeriods.length; v++){
                                                        var p = currentPeriods[v]
                                                        if(p.pay_calculate != null && payPeriod != null){
                                                            //Update deduction to new pay period, only deductions that are not sent back to the payroll system
                                                            await PayDeduction.updateMany({"pay_period_id": p._id, "staff_id": employeeObj._id, is_write_back_system: 0}, 
                                                                    { $set: {
                                                                            "pay_period_id": payPeriod._id
                                                                        }
                                                                    });
                                                            const sentDeductionsCountRes = await PayDeduction.countDocuments({"pay_period_id": p._id, "staff_id": employeeObj._id, is_write_back_system: 1})
                                                            
                                                            if(sentDeductionsCountRes == 0){
                                                                //Delete Pay Calculate of that employee when no deductions are sent back to the payroll system
                                                                await PayCalculate.deleteMany({_id: p.pay_calculate._id});
                                                            }

                                                            if(companyObj.is_enterprise != null && isEnterprise){
                                                                var payCalculateCount = await PayCalculate.countDocuments({pay_period_id: p._id})
                                                                if(payCalculateCount == 0){
                                                                    //Remove this pay period if don't mapp to any Pay calculates
                                                                    await PayPeriod.deleteOne({_id: p._id});
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                                /* Sync timesheet/roster for each employee */
                                                //Get timesheets Payrun in current pay period
                                                var startDatePayPeriodString = dateFormat(payPeriod.start_date, "yyyy-mm-dd")
                                                var endDatePayPeriodString = dateFormat(payPeriod.end_date, "yyyy-mm-dd")
                                                if(startDateOfTimesheet >  new Date(payPeriod.start_date)){
                                                    startDateOfTimesheet = new Date(payPeriod.start_date)
                                                }
                                                employeeIdsOfTimesheet.push(employeeObj.system_employee_id)
                                                /*var urlPayrunTimesheets = "https://" + companyObj.system_company_id + "/api/v1/resource/TimesheetPayReturn/QUERY"
                                                                        
                                                var bodyPayrunJson = {"search":
                                                        {   "s1":{"field":"Date","type":"ge","data": startDatePayPeriodString,"join":"TimesheetObject"},
                                                                "s2":{"field":"Date","type":"le","data": endDatePayPeriodString,"join":"TimesheetObject"},
                                                                "s3":{"field":"Employee","type":"eq","data": employeeObj.system_employee_id,"join":"TimesheetObject"},
                                                                "PayRuleApproved":{"field":"PayRuleApproved","type":"eq","data":true,"join":"TimesheetObject"}
                                                        }
                                                ,   "join":["PayRuleObject","TimesheetObject"]}

                                                var timesheetListJsonPayrunPromise = new Promise((resolve, reject) => {
                                                        request({url: urlPayrunTimesheets, method: 'POST', headers: headers, json: bodyPayrunJson}, function (error, res, body) {
                                                                if (!error) {
                                                                    resolve(body);
                                                                } else {
                                                                    reject(error);
                                                                }
                                                            });
                                                    }).catch((error) => {
                                                });  

                                                //Get approve timesheets in current month
                                                var urlTimesheets = "https://" + companyObj.system_company_id + "/api/v1/resource/Timesheet/QUERY"
                                                var bodyJson = {"search":
                                                        {
                                                            "mdFrom":{"field":"Date","type":"ge","data": startDatePayPeriodString},
                                                            "mdTo":{"field":"Date","type":"le","data": endDatePayPeriodString},
                                                            "mdEm":{"field":"Employee","type":"eq","data": employeeObj.system_employee_id},
                                                            "PayRuleApproved":{"field":"PayRuleApproved","type":"ne","data":true}
                                                        }, "join":["RosterObject"]
                                                }
                                                var timesheetListJsonPromise = new Promise((resolve, reject) => {
                                                    request({url: urlTimesheets, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
                                                                if (!error) {
                                                                    resolve(body);
                                                                } else {
                                                                    reject(error);
                                                                }
                                                            });
                                                    }).catch((error) => {
                                                }); 
                                                const [timesheetListJsonPayrun, timesheetListJson] = await Promise.all([timesheetListJsonPayrunPromise, timesheetListJsonPromise])
                                                if(timesheetListJsonPayrun !=null && timesheetListJsonPayrun.length >= 0){
                                                    console.log(companyObj.company_name + "- PositionEmpTimesheet #: " + ++positionEmpTimesheet + " - " + employee.DisplayName + ": " + timesheetListJsonPayrun.length + ", " + timesheetListJson.length)
                                                } else {
                                                    console.log(companyObj.company_name + "- PositionEmpTimesheet22 #: " + ++positionEmpTimesheet2 + " - " + employee.DisplayName + ": " + timesheetListJsonPayrun.length + ", " + timesheetListJson.length)
                                                }
                                                const addTSListJsonPayrun = addTimesheetByPayRun(companyObj._id, null, timesheetListJsonPayrun);           
                                                const addTSListJson = addTimesheetByPayRun(companyObj._id, timesheetListJson, null);
                                                await Promise.all([addTSListJsonPayrun, addTSListJson]);*/
                                            }    
                                        } else {
                                            if(employee.Active){
                                                // Add to TMP table
                                                var conditionEmployee = {
                                                    "company_id": companyObj._id,
                                                    "system_employee_id": employee.Id
                                                }

                                                //Salary:1, Timesheet/Wage: 2
                                                var salaryWageType = 2
                                                
                                                var startDateEmployee = null;
                                                if(employee.StartDate != null){
                                                    startDateEmployee = new Date(employee.StartDate.substr(0, 10)).toISOString()
                                                }            
                                                var employeeObj = await UnregisteredStaffModel.findOne(conditionEmployee)
                                                if(employeeObj != null){
                                                    await UnregisteredStaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                                                    { $set: {
                                                            first_name: employee.FirstName,
                                                            last_name: employee.LastName,
                                                            fullname: employee.FirstName + " " + employee.LastName,
                                                            email: employee.Email ,
                                                            salary_wag: salaryWageType,
                                                            start_date: startDateEmployee,
                                                            mobile: employee.Mobile
                                                    }});
                                                } else {
                                                    var keyPayTmpStaff = new UnregisteredStaffModel();
                                                    keyPayTmpStaff.company_id = companyObj._id,
                                                    keyPayTmpStaff.first_name = employee.FirstName,
                                                    keyPayTmpStaff.last_name = employee.LastName,
                                                    keyPayTmpStaff.email = employee.Email,
                                                    keyPayTmpStaff.system_user_id = employee.Id,
                                                    keyPayTmpStaff.system_employee_id = employee.Id,
                                                    keyPayTmpStaff.fullname = employee.FirstName + " " + employee.LastName,
                                                    keyPayTmpStaff.salary_wag = salaryWageType,
                                                    keyPayTmpStaff.start_date = startDateEmployee,
                                                    keyPayTmpStaff.mobile = employee.Mobile       
                                                    await keyPayTmpStaff.save()
                                                }
                                            } else {
                                                //Delete employees which are inactived in Deputy
                                                await UnregisteredStaffModel.deleteMany({  "company_id": companyObj._id,
                                                                                        "system_employee_id": employee.Id});
                                            }
                                        }
                                    }
                            }))
                            
                            //Sync timesheets of EmployeeIds
                            var endDateOfTimesheet = new Date()
                            endDateOfTimesheet.setDate(endDateOfTimesheet.getDate()+1)// end day is tomorrow
                            if(employeeIdsOfTimesheet.length > 0){
                                var currentPageOfTimesheet = 0;
                                var ITEM_COUNT_OF_TIMESHEET = 100
                                var hasTimesheetData = true, hasPayrunTimesheetData = true
                                while(hasTimesheetData || hasPayrunTimesheetData){
                                    var urlPayrunTimesheets = "https://" + companyObj.system_company_id + "/api/v1/resource/TimesheetPayReturn/QUERY"
                                                                        
                                    var bodyPayrunJson = {"search":
                                            {   "s1":{"field":"Date","type":"ge","data": dateFormat(startDateOfTimesheet, "yyyy-mm-dd"),"join":"TimesheetObject"},
                                                    "s2":{"field":"Date","type":"le","data": dateFormat(endDateOfTimesheet, "yyyy-mm-dd"),"join":"TimesheetObject"},
                                                    "s3":{"field":"Employee","type":"in","data": employeeIdsOfTimesheet,"join":"TimesheetObject"},
                                                    "PayRuleApproved":{"field":"PayRuleApproved","type":"eq","data":true,"join":"TimesheetObject"}
                                            }, "join":["PayRuleObject","TimesheetObject"],
                                            "start" : currentPageOfTimesheet * ITEM_COUNT_OF_TIMESHEET,
                                            "max" : ITEM_COUNT_OF_TIMESHEET
                                        }

                                    var timesheetListJsonPayrunPromise = new Promise((resolve, reject) => {
                                            request({url: urlPayrunTimesheets, method: 'POST', headers: headers, json: bodyPayrunJson}, function (error, res, body) {
                                                    if (!error) {
                                                        resolve(body);
                                                    } else {
                                                        reject(error);
                                                    }
                                                });
                                        }).catch((error) => {});  

                                    //Get approve timesheets in current month
                                    var urlTimesheets = "https://" + companyObj.system_company_id + "/api/v1/resource/Timesheet/QUERY"
                                    var bodyJson = {"search":
                                            {
                                                "mdFrom":{"field":"Date","type":"ge","data": dateFormat(startDateOfTimesheet, "yyyy-mm-dd")},
                                                "mdTo":{"field":"Date","type":"le","data": dateFormat(endDateOfTimesheet, "yyyy-mm-dd")},
                                                "mdEm":{"field":"Employee","type":"in","data": employeeIdsOfTimesheet},
                                                "PayRuleApproved":{"field":"PayRuleApproved","type":"ne","data":true}
                                            }, "join":["RosterObject"],
                                            "start" : currentPageOfTimesheet * ITEM_COUNT_OF_TIMESHEET,
                                            "max" : ITEM_COUNT_OF_TIMESHEET
                                    }
                                    var timesheetListJsonPromise = new Promise((resolve, reject) => {
                                        request({url: urlTimesheets, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
                                                    if (!error) {
                                                        resolve(body);
                                                    } else {
                                                        reject(error);
                                                    }
                                                });
                                        }).catch((error) => {}); 
                                    var timesheetListJsonPayrun = [], timesheetListJson = []
                                    if(hasTimesheetData && hasPayrunTimesheetData){
                                        [timesheetListJsonPayrun, timesheetListJson] = await Promise.all([timesheetListJsonPayrunPromise, timesheetListJsonPromise])
                                    } else if(hasTimesheetData){
                                        [timesheetListJson] = await Promise.all([timesheetListJsonPromise])
                                    } else if(hasPayrunTimesheetData){
                                        [timesheetListJsonPayrun] = await Promise.all([timesheetListJsonPayrunPromise])
                                    }
                                    
                                    const addTSListJsonPayrun = addTimesheetByPayRun(companyObj._id, null, timesheetListJsonPayrun);           
                                    const addTSListJson = addTimesheetByPayRun(companyObj._id, timesheetListJson, null);
                                    await Promise.all([addTSListJsonPayrun, addTSListJson]);   

                                    hasTimesheetData = timesheetListJson.length == ITEM_COUNT_OF_TIMESHEET
                                    hasPayrunTimesheetData = timesheetListJsonPayrun.length == ITEM_COUNT_OF_TIMESHEET
                                    currentPageOfTimesheet++;
                                }
                            }
                        }
                    }
                    currentPage++;
                }
                // if(companyObj.is_enterprise != null){
                //Sync all Rosters for all accounts(Trial/Premium/Enterprise)
                var date = new Date();
                var firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
                var lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
                var rosterIds = Array()
                const firstDayArr = [];
                const urlRosterListArr = [];
                while (firstDay.getTime() <= lastDay.getTime()) {
                    firstDayArr.push(firstDay);
                    firstDay = firstDay.addDays(1);
                }
                for (let day of firstDayArr) {
                    const urlRosterList = "https://" + companyObj.system_company_id + "/api/v1/supervise/roster/" + dateFormat(day, "yyyy-mm-dd")
                    urlRosterListArr.push(urlRosterList)
                }
                //call api parallel
                await Promise.all(urlRosterListArr.map(async (urlRosterList) => {
                    let rosterListJson = await requestXeroApi({url: urlRosterList, headers: headers});
                    //update DB parallel
                    if(rosterListJson != null){
                        await Promise.all(rosterListJson.filter(timesheet => {
                            if(timesheet.MatchedByTimesheet > 0){
                                //Remove roster is timesheet
                                return false;
                            }
                            return true;
                        }).map(async (timesheet) => {
                            var deputyTimesheetObj = await DeputyTimesheetModel.findOne({company_id: companyObj._id, Type: "ROSTER", TimesheetId: timesheet.Id})
                            var date = req.body.Date;
                            
                            if(timesheet.Date.length > 10){
                                date = timesheet.Date.substring(0, 10);
                            }
                            if(Array.isArray(timesheet._DPMetaData.EmployeeInfo)){
                                if(timesheet._DPMetaData.EmployeeInfo.length > 0){
                                    timesheet._DPMetaData.EmployeeInfo = timesheet._DPMetaData.EmployeeInfo[0]
                                } else {
                                    timesheet._DPMetaData.EmployeeInfo = null
                                }
                            }    
                            if(deputyTimesheetObj == null){
                                var deputyTimesheetModel = new DeputyTimesheetModel();
                                deputyTimesheetModel.company_id = companyObj._id;
                                deputyTimesheetModel.Type = "ROSTER";
                                deputyTimesheetModel.TimesheetId = timesheet.Id;
                                deputyTimesheetModel.System = timesheet._DPMetaData.System
                                deputyTimesheetModel.Employee = timesheet.Employee
                                deputyTimesheetModel.StartTimeLocalized = timesheet.StartTimeLocalized.slice(0, -6) + '+00:00'
                                deputyTimesheetModel.EndTimeLocalized = timesheet.EndTimeLocalized.slice(0, -6) + '+00:00'
                                deputyTimesheetModel.ComparingDate = date
                                deputyTimesheetModel.Date = timesheet.Date.slice(0, -6) + '+00:00'
                                deputyTimesheetModel.Mealbreak = timesheet.Mealbreak
                                deputyTimesheetModel.OperationalUnit = timesheet.OperationalUnit
                                deputyTimesheetModel.OperationalUnitObject = timesheet.OperationalUnitObject
                                deputyTimesheetModel.MatchedByTimesheet = timesheet.MatchedByTimesheet
                                deputyTimesheetModel.Slots = timesheet.Slots
                                deputyTimesheetModel.TotalTime = timesheet.TotalTime
                                deputyTimesheetModel.Roster = timesheet.Roster
                                deputyTimesheetModel.TimeApproved = timesheet.TimeApproved
                                deputyTimesheetModel.Discarded = timesheet.Discarded
                                deputyTimesheetModel.PayRuleApproved = timesheet.PayRuleApproved
                                deputyTimesheetModel.PayStaged = timesheet.PayStaged
                                deputyTimesheetModel.AutoTimeApproved = timesheet.AutoTimeApproved
                                deputyTimesheetModel.AutoPayRuleApproved = timesheet.AutoPayRuleApproved
                                deputyTimesheetModel._DPMetaData = timesheet._DPMetaData
                                deputyTimesheetObj = await deputyTimesheetModel.save()
                            } else {
                                await DeputyTimesheetModel.findOneAndUpdate({"_id": deputyTimesheetObj._id}, 
                                    { $set: {
                                        System: timesheet._DPMetaData.System,
                                        Employee: timesheet.Employee,
                                        StartTimeLocalized: timesheet.StartTimeLocalized.slice(0, -6) + '+00:00',
                                        EndTimeLocalized: timesheet.EndTimeLocalized.slice(0, -6) + '+00:00',
                                        ComparingDate: date,
                                        Date: timesheet.Date.slice(0, -6) + '+00:00',
                                        Mealbreak: timesheet.Mealbreak,
                                        OperationalUnit: timesheet.OperationalUnit,
                                        OperationalUnitObject: timesheet.OperationalUnitObject,
                                        MatchedByTimesheet: timesheet.MatchedByTimesheet,
                                        Slots: timesheet.Slots,
                                        TotalTime: timesheet.TotalTime,
                                        Roster: timesheet.Roster,
                                        TimeApproved: timesheet.TimeApproved,
                                        Discarded: timesheet.Discarded,
                                        PayRuleApproved: timesheet.PayRuleApproved,
                                        PayStaged: timesheet.PayStaged,
                                        AutoTimeApproved: timesheet.AutoTimeApproved,
                                        AutoPayRuleApproved: timesheet.AutoPayRuleApproved,
                                        _DPMetaData: timesheet._DPMetaData
                                    }
                                });

                                if(deputyTimesheetObj.CashDStatus == TimesheetStatus.APPROVED.value){
                                    const deputyTimesheet = DeputyTimesheetModel.findOneAndUpdate({"_id": deputyTimesheetObj._id}, 
                                    { $set: {
                                        CashDStatus: TimesheetStatus.PENDING.value
                                    }});
                                    //Update all requests with ACCEPTED status of this timesheet to Pending
                                    const deputyTimesheetRequest = DeputyTimesheetRequestModel.findOneAndUpdate({"timesheet_id": deputyTimesheetObj._id, "status" : TimesheetStatus.ACCEPTED.key}, 
                                    { $set: {
                                        status: TimesheetStatus.PENDING.key
                                    }});
                                    await Promise.all([deputyTimesheet, deputyTimesheetRequest]);
                                }
                            }   
                            rosterIds.push(deputyTimesheetObj._id);
                        }));
                    }
                }))
                    //Get Roster list 
                    // var urlRosterList = "https://" + companyObj.system_company_id + "/api/v1/supervise/roster/" + dateFormat(firstDay, "yyyy-mm-dd")
                    // var rosterListJson = await requestXeroApi(urlRosterList, headers)
                    // console.log(rosterListJson.length);
                    // await Promise.all(rosterListJson.map(async(timesheet) => {
                    //     // var timesheet = rosterListJson[q]
                    //     // if(timesheet.MatchedByTimesheet > 0){
                    //     //     //Remove roster is timesheet
                    //     //     continue;
                    //     // }
                    //     var deputyTimesheetObj = await DeputyTimesheetModel.findOne({company_id: companyObj._id, Type: "ROSTER", TimesheetId: timesheet.Id})
                    //     var date = req.body.Date;
                    //     if(timesheet.Date.length > 10){
                    //         date = timesheet.Date.substring(0, 10);
                    //     }
                    //     if(Array.isArray(timesheet._DPMetaData.EmployeeInfo)){
                    //         if(timesheet._DPMetaData.EmployeeInfo.length > 0){
                    //             timesheet._DPMetaData.EmployeeInfo = timesheet._DPMetaData.EmployeeInfo[0]
                    //         } else {
                    //             timesheet._DPMetaData.EmployeeInfo = null
                    //         }
                    //     }    
                    //     if(deputyTimesheetObj == null){
                    //         var deputyTimesheetModel = new DeputyTimesheetModel();
                    //         deputyTimesheetModel.company_id = companyObj._id;
                    //         deputyTimesheetModel.Type = "ROSTER";
                    //         deputyTimesheetModel.TimesheetId = timesheet.Id;
                    //         deputyTimesheetModel.System = timesheet._DPMetaData.System
                    //         deputyTimesheetModel.Employee = timesheet.Employee
                    //         deputyTimesheetModel.StartTimeLocalized = timesheet.StartTimeLocalized.slice(0, -6) + '+00:00'
                    //         deputyTimesheetModel.EndTimeLocalized = timesheet.EndTimeLocalized.slice(0, -6) + '+00:00'
                    //         deputyTimesheetModel.ComparingDate = date
                    //         deputyTimesheetModel.Date = timesheet.Date.slice(0, -6) + '+00:00'
                    //         deputyTimesheetModel.Mealbreak = timesheet.Mealbreak
                    //         deputyTimesheetModel.OperationalUnit = timesheet.OperationalUnit
                    //         deputyTimesheetModel.OperationalUnitObject = timesheet.OperationalUnitObject
                    //         deputyTimesheetModel.MatchedByTimesheet = timesheet.MatchedByTimesheet
                    //         deputyTimesheetModel.Slots = timesheet.Slots
                    //         deputyTimesheetModel.TotalTime = timesheet.TotalTime
                    //         deputyTimesheetModel.Roster = timesheet.Roster
                    //         deputyTimesheetModel.TimeApproved = timesheet.TimeApproved
                    //         deputyTimesheetModel.Discarded = timesheet.Discarded
                    //         deputyTimesheetModel.PayRuleApproved = timesheet.PayRuleApproved
                    //         deputyTimesheetModel.PayStaged = timesheet.PayStaged
                    //         deputyTimesheetModel.AutoTimeApproved = timesheet.AutoTimeApproved
                    //         deputyTimesheetModel.AutoPayRuleApproved = timesheet.AutoPayRuleApproved
                    //         deputyTimesheetModel._DPMetaData = timesheet._DPMetaData
                    //         deputyTimesheetObj = await deputyTimesheetModel.save()
                    //     } else {
                    //         await DeputyTimesheetModel.findOneAndUpdate({"_id": deputyTimesheetObj._id}, 
                    //             { $set: {
                    //                 System: timesheet._DPMetaData.System,
                    //                 Employee: timesheet.Employee,
                    //                 StartTimeLocalized: timesheet.StartTimeLocalized.slice(0, -6) + '+00:00',
                    //                 EndTimeLocalized: timesheet.EndTimeLocalized.slice(0, -6) + '+00:00',
                    //                 ComparingDate: date,
                    //                 Date: timesheet.Date.slice(0, -6) + '+00:00',
                    //                 Mealbreak: timesheet.Mealbreak,
                    //                 OperationalUnit: timesheet.OperationalUnit,
                    //                 OperationalUnitObject: timesheet.OperationalUnitObject,
                    //                 MatchedByTimesheet: timesheet.MatchedByTimesheet,
                    //                 Slots: timesheet.Slots,
                    //                 TotalTime: timesheet.TotalTime,
                    //                 Roster: timesheet.Roster,
                    //                 TimeApproved: timesheet.TimeApproved,
                    //                 Discarded: timesheet.Discarded,
                    //                 PayRuleApproved: timesheet.PayRuleApproved,
                    //                 PayStaged: timesheet.PayStaged,
                    //                 AutoTimeApproved: timesheet.AutoTimeApproved,
                    //                 AutoPayRuleApproved: timesheet.AutoPayRuleApproved,
                    //                 _DPMetaData: timesheet._DPMetaData
                    //             }});

                    //         if(deputyTimesheetObj.CashDStatus == TimesheetStatus.APPROVED.value){
                    //             const deputyTimesheet = DeputyTimesheetModel.findOneAndUpdate({"_id": deputyTimesheetObj._id}, 
                    //             { $set: {
                    //                 CashDStatus: TimesheetStatus.PENDING.value
                    //             }});
                    //             //Update all requests with ACCEPTED status of this timesheet to Pending
                    //             const deputyTimesheetRequest = DeputyTimesheetRequestModel.findOneAndUpdate({"timesheet_id": deputyTimesheetObj._id, "status" : TimesheetStatus.ACCEPTED.key}, 
                    //             { $set: {
                    //                 status: TimesheetStatus.PENDING.key
                    //             }});
                    //             await Promise.all([deputyTimesheet, deputyTimesheetRequest]);
                    //         }
                    //     }   
                    //     rosterIds.push(deputyTimesheetObj._id);      
                    // }));
                    
                    // firstDay = firstDay.addDays(1)
                // }
                //Remove timesheets from roster api
                const deleteDeputyTimesheet =  DeputyTimesheetModel.deleteMany({"company_id" : companyObj._id, Type : "ROSTER", _id: {$nin: rosterIds}, ComparingDate: { $gte: firstDayStringCashD, $lte: lastDayStringCashD}});
                // }
                const updateLastsynced = CompanyModel.findOneAndUpdate({"_id": companyObj._id}, {$set: {last_synced: new Date()}});

                await Promise.all([deleteDeputyTimesheet, updateLastsynced]);
            } else {
                await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                    { $set: {
                        "is_fail_system_refresh_token": true
                    }});
                if(companies != null && companies.length == 1){
                    return false;
                }    
            }
        } else {
            await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                { $set: {
                    "is_fail_system_refresh_token": true
                }});
            if(companies != null && companies.length == 1){
                return false;
            }        
        }
    }
    return true;
}

async function checkIsEnterprise(isEnterprise, companyObj, headers) {
    var today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    if(!isEnterprise){
        var urlLocationList = "https://" + companyObj.system_company_id + "/api/v1/resource/Company"
        var locationListJson = await requestXeroApi({url: urlLocationList, headers: headers})
        if(locationListJson != null){
            for(var k = 0; k < locationListJson.length; k++){
                var brandObject = locationListJson[k]
                var brand = await CompanyBrandModel.findOne({company_id: companyObj._id, system_brand_id: brandObject.Id.toString()})
                if(brand == null){
                    var companyBrand = new CompanyBrandModel();
                    companyBrand.company_id = companyObj._id;
                    companyBrand.system_brand_id = brandObject.Id.toString();
                    companyBrand.brand_name = brandObject.CompanyName;
                    companyBrand.code = brandObject.Code;
                    companyBrand.address = brandObject.Address;
                    await companyBrand.save()
                }
            }
        }
        // if(companyObj.is_enterprise){
            //General Pay Period default
            var periodOriginations = await PayPeriodOriginationModel.aggregate([
                {$match : {company_id: companyObj._id} },
                {$lookup:
                    {
                        from: "cycles",
                        localField: 'cycle_id',
                        foreignField: '_id',
                        as: 'cycle'
                    }
                },
                {$unwind : "$cycle"}
            ]);
            for(var h = 0; h < periodOriginations.length; h++){
                var periodOrigination = periodOriginations[h]
                if(periodOrigination.cycle != null){
                    var cycle = periodOrigination.cycle
                    await generatePayPeriodFromPayCycle(companyObj._id, periodOrigination.start_date, periodOrigination._id, cycle.cycle_type, cycle.name, null)
                }
            }
        // }
    } else {
        //Get pay runs from Deputy
        var urlPayRunList = "https://" + companyObj.system_company_id + "/api/v1/payroll"
        var payRunJsonPromise = requestXeroApi({url: urlPayRunList, headers: headers})
        /* Get employee which don't have current pay period */
        //Get employee ids which have current pay period
        var staffIdsPromise = StaffModel.aggregate([
            {$match: {
                    "company_id": companyObj._id,
                    "pay_period_origination_id" : { $ne: null }
                }
            },
            {$lookup:
                {
                  from: "pay_calculates",
                  let : {"staff_id": "$_id"},
                  pipeline: [
                                  {
                                    "$match": {
                                      "$expr": {
                                        "$and": [
                                          {
                                            "$eq": ["$staff_id", "$$staff_id"]
                                          }
                                        ]
                                      }
                                    }
                                  },
                                  {$lookup:
                                        {
                                            from: "pay_periods",
                                            "let": { "pay_period_id": "$pay_period_id"},
                                            "pipeline": [
                                                    { "$match": { "$expr": { 
                                                        "$and": [
                                                            {
                                                                "$eq": [ "$_id", "$$pay_period_id" ]
                                                            },
                                                            {
                                                                "$lte": [ "$start_date", today ]
                                                            },
                                                            {
                                                                "$gte": [ "$end_date", today ]
                                                            }
                                                        ]
                                                    } } }
                                                ],
                                            as: 'pay_period'
                                        }														
                                    },
                                    {$unwind : "$pay_period"}
                            ],
                  as: 'pay_calculate'
                }
            },
            {$unwind : "$pay_calculate"},
            {$group:{_id:null, ids:{$push:"$_id"}}},
            {$project:{ids:true,_id:false}}
        ]);

        var [payRunJson, staffIds] = await Promise.all([payRunJsonPromise, staffIdsPromise]);
        
        //Sync PayRun, Pay Period to cashd
        if(payRunJson != null){
            for (var key in payRunJson) {
                var payroll = payRunJson[key]
                var brandObject = payroll.CompanyObject
                var brand = null
                var payperiodOrigination = null
                if(brandObject != null){
                    brand = await CompanyBrandModel.findOne({company_id: companyObj._id, system_brand_id: brandObject.Id.toString()})
                    if(brand == null){
                        var companyBrand = new CompanyBrandModel();
                        companyBrand.company_id = companyObj._id;
                        companyBrand.system_brand_id = brandObject.Id.toString();
                        companyBrand.brand_name = brandObject.CompanyName;
                        companyBrand.code = brandObject.Code;
                        companyBrand.address = brandObject.Address;
                        brand = await companyBrand.save()
                    }
                }
                var periodObject = payroll.PayPeriodObject
                if(periodObject != null){
                    payperiodOrigination = await PayPeriodOriginationModel.findOne({company_id: companyObj._id, pay_period_system_id: periodObject.Id})
                    if(payperiodOrigination == null){
                        var cycle = await CycleModel.findOne({cycle_system_id: periodObject.Cycle})
                        var payPeriodOriginationModel = new PayPeriodOriginationModel();
                        payPeriodOriginationModel.company_id = companyObj._id;
                        payPeriodOriginationModel.pay_period_system_id = periodObject.Id;
                        payPeriodOriginationModel.name = periodObject.Name;
                        payPeriodOriginationModel.start_date = periodObject.StartDate.substring(0, 10);
                        payPeriodOriginationModel.cycle_system_id = periodObject.Cycle;
                        payPeriodOriginationModel.cycle_id = cycle ? cycle._id : null;

                        payperiodOrigination = await payPeriodOriginationModel.save()
                    }
                }
                if(brand != null && payperiodOrigination != null){
                    var payperiodMain = await PayPeriod.findOne({company_id: companyObj._id, system_payroll_id: payroll.Id})
                    if(payperiodMain == null){
                        var payPeriodModel = new PayPeriod();
                        payPeriodModel.company_id = companyObj._id;
                        payPeriodModel.start_date = payroll.DateStart.substring(0, 10);
                        payPeriodModel.end_date = payroll.DateEnd.substring(0, 10);
                        payPeriodModel.system_payroll_id = payroll.Id;
                        payPeriodModel.company_brand_id = brand._id;
                        payPeriodModel.pay_period_origination_id = payperiodOrigination._id;
                        payPeriodModel.created_date = new Date();
                        await payPeriodModel.save()
                    } else {
                        //Update pay period detail
                        await PayPeriod.findOneAndUpdate({"_id": payperiodMain._id}, 
                                        { $set: {
                                            "start_date": payroll.DateStart.substring(0, 10),
                                            "end_date" : payroll.DateEnd.substring(0, 10),
                                            "company_brand_id" : brand._id,
                                            "pay_period_origination_id" : payperiodOrigination._id
                                        }});
                    }
                }

            }
        }
        if(staffIds != null){
            //Generate pay period for employees which don't have current pay period
            var ids = []
            if(staffIds.length > 0){
                ids = staffIds[0].ids
            }
            var periodStaffs = await StaffModel.find({"company_id": companyObj._id,
                                                        _id: {$nin: ids},
                                                        "pay_period_origination_id" : { $ne: null }})
            if(periodStaffs.length > 0){
                for(var l = 0; l < periodStaffs.length; l++){
                    var sff = periodStaffs[l]
                    //Get last pay period
                    var lastPayPeriods = await PayPeriod.aggregate([
                        {$match : { "company_id":  companyObj._id,
                                     "pay_period_origination_id" : {$ne : null},
                                     "company_brand_id" : {$ne : null}  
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
                        {$match : {"pay_calculates.staff_id": sff._id}},
                        { $sort: { start_date : -1} },
                        {$skip: 0},
                        {$limit: 1}
                    ]);

                    //Generate tmp pay period from last pay period
                    if(lastPayPeriods.length > 0){
                        var lastPayPeriod = lastPayPeriods[0]
                        var payPeriodOrigination = await PayPeriodOriginationModel.findOne({_id: lastPayPeriod.pay_period_origination_id})
                        if(payPeriodOrigination != null){
                            var cycle = await CycleModel.findOne({cycle_system_id: payPeriodOrigination.cycle_system_id})
                            if(cycle != null){
                                var tmpPayPeriod = await generatePayPeriodFromPayCycle(companyObj._id, payPeriodOrigination.start_date, payPeriodOrigination._id, cycle.cycle_type, cycle.name, lastPayPeriod.company_brand_id)
                                if(tmpPayPeriod != null){
                                    var conditionPayCalculate = {
                                        "pay_period_id": tmpPayPeriod._id,
                                        "staff_id": sff._id
                                    }
                                    var payCalculate = await PayCalculate.findOne(conditionPayCalculate)
                                    if(payCalculate == null){
                                        var newPayCalculate = new PayCalculate({
                                            pay_period_id: tmpPayPeriod._id,
                                            staff_id: sff._id
                                        });
                                        await newPayCalculate.save();
                                    }
                                }
                            }
                        }
                    }
                }
            }                                            
        }  

    }
    
    return payRunJson;
}

async function generatePayPeriodFromPayCycle(companyId, startDateString, periodOriginationId, cycleType, cycleName, companyBrandId){
        
        var startDate = new Date(startDateString)
        var today = new Date()

        var diffTime = today.getTime() - startDate.getTime();
        var diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        if(diffTime > 0){
            diffDays = diffDays - 1
        }

        var startNewPeriod = null
        var endNewPeriod = null
        if(cycleType === "WEEKLY"){
            // Week
            var divDays = parseInt(diffDays/7)
            if(diffTime < 0){
                divDays = divDays - 1
            }
            startNewPeriod = startDate.addDays(divDays*7).getTime()
            endNewPeriod = startDate.addDays(divDays*7 + 6).getTime()
        } else if(cycleType === "FORTNIGHTLY"){
            // 2 Weeks
            var totalDaysOfPeriod = 7 * 2
            var divDays = parseInt(diffDays/totalDaysOfPeriod)
            if(diffTime < 0){
                divDays = divDays - 1
            }
            startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
            endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
        } else if(cycleType === "EVERY_3WEEKS"){
            // 2 Weeks
            var totalDaysOfPeriod = 7 * 3
            var divDays = parseInt(diffDays/totalDaysOfPeriod)
            if(diffTime < 0){
                divDays = divDays - 1
            }
            startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
            endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
        } else if(cycleType === "EVERY_4WEEKS"){
            // 2 Weeks
            var totalDaysOfPeriod = 7 * 4
            var divDays = parseInt(diffDays/totalDaysOfPeriod)
            if(diffTime < 0){
                divDays = divDays - 1
            }
            startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
            endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
        } else if(cycleType === "MONTHLY"){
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
                "company_id": companyId,
                "start_date":  firstDayString,
                "end_date":  lastDayString,
                "pay_period_origination_id": periodOriginationId
            }
            var payPeriod = await PayPeriod.findOne(conditionPeriod)
            if(payPeriod == null){
                    var newPayPeriod = new PayPeriod({
                            company_id: companyId,
                            start_date: firstDayString,
                            end_date: lastDayString,
                            pay_period_origination_id: periodOriginationId,
                            pay_calendar_type: cycleName,
                            company_brand_id: companyBrandId,
                            type_period: 1,
                            created_date: new Date()
                        });
                        payPeriod = await newPayPeriod.save(); 
            }
            return payPeriod
        }  
    return null      
}

function monthDiff(d1, d2) {
    var months = d1.getMonth() - d2.getMonth() 
    + (12 * (d1.getFullYear() - d2.getFullYear()));

    if(d1.getDate() < d2.getDate()){
        months--;
    }
    return months;
}

async function addTimesheetByPayRun(companyId, timesheets, payruns){
    if(timesheets != null){
        for(var q = 0; q < timesheets.length; q++){
            var timesheet = timesheets[q]

            var deputyTimesheetObj = await DeputyTimesheetModel.findOne({company_id: companyId, Type: "TIMESHEET", TimesheetId: timesheet.Id})
            let date = null
            if(timesheet.Date.length > 10){
                date = timesheet.Date.substring(0, 10);
            }
            if(Array.isArray(timesheet._DPMetaData.EmployeeInfo)){
                if(timesheet._DPMetaData.EmployeeInfo.length > 0){
                    timesheet._DPMetaData.EmployeeInfo = timesheet._DPMetaData.EmployeeInfo[0]
                } else {
                    timesheet._DPMetaData.EmployeeInfo = null
                }
            }
           if(deputyTimesheetObj == null){
                var deputyTimesheetModel = new DeputyTimesheetModel();
                deputyTimesheetModel.company_id = companyId;
                deputyTimesheetModel.Type = "TIMESHEET";
                deputyTimesheetModel.TimesheetId = timesheet.Id;
                deputyTimesheetModel.System = timesheet._DPMetaData.System
                deputyTimesheetModel.Employee = timesheet.Employee
                deputyTimesheetModel.StartTimeLocalized = timesheet.StartTimeLocalized.slice(0, -6) + '+00:00'
                deputyTimesheetModel.EndTimeLocalized = timesheet.EndTimeLocalized.slice(0, -6) + '+00:00'
                deputyTimesheetModel.ComparingDate = date
                deputyTimesheetModel.Date = timesheet.Date.slice(0, -6) + '+00:00'
                deputyTimesheetModel.Mealbreak = timesheet.Mealbreak
                deputyTimesheetModel.OperationalUnit = timesheet.OperationalUnit
                deputyTimesheetModel.OperationalUnitObject = timesheet.OperationalUnitObject
                deputyTimesheetModel.MatchedByTimesheet = timesheet.MatchedByTimesheet
                deputyTimesheetModel.Slots = timesheet.Slots
                deputyTimesheetModel.TotalTime = timesheet.TotalTime
                deputyTimesheetModel.Roster = timesheet.Roster
                deputyTimesheetModel.Cost = timesheet.Cost
                deputyTimesheetModel.TimeApproved = timesheet.TimeApproved
                deputyTimesheetModel.Discarded = timesheet.Discarded
                deputyTimesheetModel.PayRuleApproved = timesheet.PayRuleApproved
                deputyTimesheetModel.PayStaged = timesheet.PayStaged
                deputyTimesheetModel.AutoTimeApproved = timesheet.AutoTimeApproved
                deputyTimesheetModel.AutoPayRuleApproved = timesheet.AutoPayRuleApproved
                deputyTimesheetModel._DPMetaData = timesheet._DPMetaData
                deputyTimesheetObj = await deputyTimesheetModel.save()
            } else { 
                await DeputyTimesheetModel.findOneAndUpdate({"_id": deputyTimesheetObj._id}, 
                            { $set: {
                                System: timesheet._DPMetaData.System,
                                Employee: timesheet.Employee,
                                StartTimeLocalized: timesheet.StartTimeLocalized.slice(0, -6) + '+00:00',
                                EndTimeLocalized: timesheet.EndTimeLocalized.slice(0, -6) + '+00:00',
                                ComparingDate: date,
                                Date: timesheet.Date.slice(0, -6) + '+00:00',
                                Mealbreak: timesheet.Mealbreak,
                                OperationalUnit: timesheet.OperationalUnit,
                                OperationalUnitObject: timesheet.OperationalUnitObject,
                                MatchedByTimesheet: timesheet.MatchedByTimesheet,
                                Slots: timesheet.Slots,
                                TotalTime: timesheet.TotalTime,
                                Roster: timesheet.Roster,
                                Cost: timesheet.Cost,
                                TimeApproved: timesheet.TimeApproved,
                                Discarded: timesheet.Discarded,
                                PayRuleApproved: timesheet.PayRuleApproved,
                                PayStaged: timesheet.PayStaged,
                                AutoTimeApproved: timesheet.AutoTimeApproved,
                                AutoPayRuleApproved: timesheet.AutoPayRuleApproved,
                                _DPMetaData: timesheet._DPMetaData
                                }});

                if(deputyTimesheetObj.CashDStatus == TimesheetStatus.APPROVED.value){
                    const updateDeputyTimesheet = DeputyTimesheetModel.findOneAndUpdate({"_id": deputyTimesheetObj._id}, 
                    { $set: {
                        CashDStatus: TimesheetStatus.PENDING.value
                    }});
                    //Update all requests with ACCEPTED status of this timesheet to Pending
                    const updateDeputyTimesheetRequest = DeputyTimesheetRequestModel.findOneAndUpdate({"timesheet_id": deputyTimesheetObj._id, "status" : TimesheetStatus.ACCEPTED.key}, 
                    { $set: {
                        status: TimesheetStatus.PENDING.key
                    }});

                    await Promise.all([updateDeputyTimesheet, updateDeputyTimesheetRequest]);
                }
            }                               
       }
    }
    if(payruns != null){
        for(var q = 0; q < payruns.length; q++){
            var tsPayrun = payruns[q]
            var timesheet = tsPayrun.TimesheetObject

            var deputyTimesheetObj = await DeputyTimesheetModel.findOne({company_id: companyId, Type: "TIMESHEET", TimesheetId: timesheet.Id})
            if(timesheet.Date.length > 10){
                date = timesheet.Date.substring(0, 10);
            }

            var deputyPayRuleModel = null
            if(tsPayrun.PayRuleObject != null){
                deputyPayRuleModel = new DeputyPayRuleModel()
                deputyPayRuleModel.Id = tsPayrun.PayRuleObject.Id
                deputyPayRuleModel.PayTitle = tsPayrun.PayRuleObject.PayTitle
                var hourlyRate = 0
                if(tsPayrun.PayRuleObject.HourlyRate != null){
                    hourlyRate = tsPayrun.PayRuleObject.HourlyRate
                }
                deputyPayRuleModel.HourlyRate = hourlyRate
                deputyPayRuleModel.PayrollCategory = tsPayrun.PayRuleObject.PayrollCategory
                deputyPayRuleModel.Comment = tsPayrun.PayRuleObject.Comment
            }
            if(Array.isArray(timesheet._DPMetaData.EmployeeInfo)){
                if(timesheet._DPMetaData.EmployeeInfo.length > 0){
                    timesheet._DPMetaData.EmployeeInfo = timesheet._DPMetaData.EmployeeInfo[0]
                } else {
                    timesheet._DPMetaData.EmployeeInfo = null
                }
            }
           if(deputyTimesheetObj == null){
                var deputyTimesheetModel = new DeputyTimesheetModel();
                deputyTimesheetModel.company_id = companyId;
                deputyTimesheetModel.Type = "TIMESHEET";
                deputyTimesheetModel.CashDStatus = TimesheetStatus.APPROVED.value;
                deputyTimesheetModel.TimesheetId = timesheet.Id;
                deputyTimesheetModel.System = timesheet._DPMetaData.System
                deputyTimesheetModel.Employee = timesheet.Employee
                deputyTimesheetModel.StartTimeLocalized = timesheet.StartTimeLocalized.slice(0, -6) + '+00:00'
                deputyTimesheetModel.EndTimeLocalized = timesheet.EndTimeLocalized.slice(0, -6) + '+00:00'
                deputyTimesheetModel.ComparingDate = date
                deputyTimesheetModel.Date = timesheet.Date.slice(0, -6) + '+00:00'
                deputyTimesheetModel.Mealbreak = timesheet.Mealbreak
                deputyTimesheetModel.OperationalUnit = timesheet.OperationalUnit
                deputyTimesheetModel.OperationalUnitObject = timesheet.OperationalUnitObject
                deputyTimesheetModel.MatchedByTimesheet = timesheet.MatchedByTimesheet
                deputyTimesheetModel.Slots = timesheet.Slots
                deputyTimesheetModel.TotalTime = timesheet.TotalTime
                deputyTimesheetModel.Roster = timesheet.Roster
                deputyTimesheetModel.Cost = timesheet.Cost
                deputyTimesheetModel.TimeApproved = timesheet.TimeApproved
                deputyTimesheetModel.Discarded = timesheet.Discarded
                deputyTimesheetModel.PayRuleApproved = timesheet.PayRuleApproved
                deputyTimesheetModel.PayStaged = timesheet.PayStaged
                deputyTimesheetModel.AutoTimeApproved = timesheet.AutoTimeApproved
                deputyTimesheetModel.AutoPayRuleApproved = timesheet.AutoPayRuleApproved
                deputyTimesheetModel._DPMetaData = timesheet._DPMetaData
                deputyTimesheetModel.PayRuleObject = deputyPayRuleModel
                deputyTimesheetObj = await deputyTimesheetModel.save()
            } else {
                const updateDeputyTimesheet = DeputyTimesheetModel.findOneAndUpdate({"_id": deputyTimesheetObj._id}, 
                            { $set: {
                                CashDStatus: TimesheetStatus.APPROVED.value,
                                System: timesheet._DPMetaData.System,
                                Employee: timesheet.Employee,
                                StartTimeLocalized: timesheet.StartTimeLocalized.slice(0, -6) + '+00:00',
                                EndTimeLocalized: timesheet.EndTimeLocalized.slice(0, -6) + '+00:00',
                                ComparingDate: date,
                                Date: timesheet.Date.slice(0, -6) + '+00:00',
                                Mealbreak: timesheet.Mealbreak,
                                OperationalUnit: timesheet.OperationalUnit,
                                OperationalUnitObject: timesheet.OperationalUnitObject,
                                MatchedByTimesheet: timesheet.MatchedByTimesheet,
                                Slots: timesheet.Slots,
                                TotalTime: timesheet.TotalTime,
                                Roster: timesheet.Roster,
                                Cost: timesheet.Cost,
                                TimeApproved: timesheet.TimeApproved,
                                Discarded: timesheet.Discarded,
                                PayRuleApproved: timesheet.PayRuleApproved,
                                PayStaged: timesheet.PayStaged,
                                AutoTimeApproved: timesheet.AutoTimeApproved,
                                AutoPayRuleApproved: timesheet.AutoPayRuleApproved,
                                _DPMetaData: timesheet._DPMetaData,
                                PayRuleObject: deputyPayRuleModel
                                }});
                
                //Update all requests with PENDING status of this timesheet to Accepted
                const updateDeputyTimesheetRequest = DeputyTimesheetRequestModel.findOneAndUpdate({"timesheet_id": deputyTimesheetObj._id}, 
                    { $set: {
                        status: TimesheetStatus.ACCEPTED.key
                    }});

                await Promise.all([updateDeputyTimesheet, updateDeputyTimesheetRequest])
            }                               
       }
    }
}

module.exports.syncDataOfDeputyServiceMethod = syncDataOfDeputyServiceMethod;

exports.saveDeputyTimesheetRequest = async function(req, res) {

    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }
    var conditionRequest = {
        "company_id": req.body.company_id,
        "staff_id" : req.body.staff_id,
        "Id" : req.body.Id
      }
    var requestObject = await DeputyTimesheetRequestModel.findOne(conditionRequest);
    var date = req.body.Date;
    if(req.body.Date.length > 10){
        date = req.body.Date.substring(0, 10);
    }
    if(requestObject == null){
        var deputyTimesheetRequestModel = new DeputyTimesheetRequestModel();
        deputyTimesheetRequestModel.company_id = req.body.company_id;
        deputyTimesheetRequestModel.staff_id = req.body.staff_id;
        deputyTimesheetRequestModel.Id = req.body.Id;
        deputyTimesheetRequestModel.System = req.body._DPMetaData.System
        deputyTimesheetRequestModel.Creator = req.body.Creator
        deputyTimesheetRequestModel.Employee = req.body.Employee
        deputyTimesheetRequestModel.StartTimeLocalized = req.body.StartTimeLocalized
        deputyTimesheetRequestModel.EndTimeLocalized = req.body.EndTimeLocalized
        deputyTimesheetRequestModel.ComparingDate = date
        deputyTimesheetRequestModel.Date = req.body.Date
        deputyTimesheetRequestModel.Mealbreak = req.body.Mealbreak
        deputyTimesheetRequestModel.OperationalUnit = req.body.OperationalUnit
        deputyTimesheetRequestModel.OperationalUnitObject = req.body.OperationalUnitObject
        deputyTimesheetRequestModel.MatchedByTimesheet = req.body.MatchedByTimesheet
        deputyTimesheetRequestModel.Slots = req.body.Slots
        deputyTimesheetRequestModel.TotalTime = req.body.TotalTime
        deputyTimesheetRequestModel.Roster = req.body.Roster
        deputyTimesheetRequestModel.TimeApproved = req.body.TimeApproved
        deputyTimesheetRequestModel.Discarded = req.body.Discarded
        deputyTimesheetRequestModel.PayRuleApproved = req.body.PayRuleApproved
        deputyTimesheetRequestModel.PayStaged = req.body.PayStaged
        deputyTimesheetRequestModel.AutoTimeApproved = req.body.AutoTimeApproved
        deputyTimesheetRequestModel.AutoPayRuleApproved = req.body.AutoPayRuleApproved
        deputyTimesheetRequestModel._DPMetaData = req.body._DPMetaData
        requestObject = await deputyTimesheetRequestModel.save()
    } else {
        if(requestObject.CashDStatus == 0) {
            await DeputyTimesheetRequestModel.findOneAndUpdate({"_id": requestObject._id}, 
                    { $set: {
                        System: req.body._DPMetaData.System,
                        Creator: req.body.Creator,
                        Employee: req.body.Employee,
                        StartTimeLocalized: req.body.StartTimeLocalized,
                        EndTimeLocalized: req.body.EndTimeLocalized,
                        ComparingDate: date,
                        Date: req.body.Date,
                        Mealbreak: req.body.Mealbreak,
                        OperationalUnit: req.body.OperationalUnit,
                        OperationalUnitObject: req.body.OperationalUnitObject,
                        MatchedByTimesheet: req.body.MatchedByTimesheet,
                        Slots: req.body.Slots,
                        TotalTime: req.body.TotalTime,
                        Roster: req.body.Roster,
                        TimeApproved: req.body.TimeApproved,
                        Discarded: req.body.Discarded,
                        PayRuleApproved: req.body.PayRuleApproved,
                        PayStaged: req.body.PayStaged,
                        AutoTimeApproved: req.body.AutoTimeApproved,
                        AutoPayRuleApproved: req.body.AutoPayRuleApproved,
                        _DPMetaData: req.body._DPMetaData
                        }});
            requestObject = await DeputyTimesheetRequestModel.findOne({"_id": requestObject._id})
        }
    }
    return res.json({success: true, result: requestObject, message: '', code: 200});
};

exports.getDeputyTimesheetRequest = async function(req, res) {
    if(!req.query.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.query.start_date){
        return res.status(400).json({success: false, result: null, message: 'The field "start_date" is required.', code: 400, errorCode: "REQUIRE_START_DATE"});
    }
    if(!req.query.end_date){
        return res.status(400).json({success: false, result: null, message: 'The field "end_date" is required.', code: 400, errorCode: "REQUIRE_END_DATE"});
    }

    var conditions = {  "company_id":  new mongoose.Types.ObjectId(req.query.company_id),
                        "ComparingDate":  {$gte: req.query.start_date, $lte: req.query.end_date}
         }
    if(req.query.staff_id && req.query.staff_id.length > 0){
        conditions = {   "company_id":  new mongoose.Types.ObjectId(req.query.company_id),
                         "staff_id": new mongoose.Types.ObjectId(req.query.staff_id),
                         "ComparingDate":  {$gte: req.query.start_date, $lte: req.query.end_date}
         }
    }
    var requests = await DeputyTimesheetRequestModel.aggregate([
        {$match : conditions
        },
        {$lookup:
          {
            from: "staffs",
            localField: 'staff_id',
            foreignField: '_id',
            as: 'staff'
          }
        },
        {$unwind : "$staff"}
    ]);
    return res.json({success: true, result: requests, message: '', code: 200});
};

exports.approvedTimesheetRequest = async function(req, res){
    if(!req.body.timesheet_request_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_request_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_REQUEST_ID"});
    }
    await DeputyTimesheetRequestModel.findOneAndUpdate({"_id": req.body.timesheet_request_id}, 
                    { $set: {
                        CashDStatus: 1
                        }});
    var requestObject = await DeputyTimesheetRequestModel.findOne({"_id": req.body.timesheet_request_id})
    return res.json({success: true, result: requestObject, message: '', code: 200});
};

exports.rejectTimesheetRequest = async function(req, res){
    if(!req.body.timesheet_request_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_request_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_REQUEST_ID"});
    }
    await DeputyTimesheetRequestModel.findOneAndUpdate({"_id": req.body.timesheet_request_id}, 
                    { $set: {
                        CashDStatus: 2
                        }});
    var requestObject = await DeputyTimesheetRequestModel.findOne({"_id": req.body.timesheet_request_id})
    return res.json({success: true, result: requestObject, message: '', code: 200});
};

//================ NEW APIs ==================================//

async function getDeputyWalletOfEmployee(companyId, staffId, timeOffset){
    var payPeriods = await getDeputyPayPeriods(companyId, staffId, timeOffset, null, null)
    var payPeriod = null
    if(payPeriods.length > 0) {
        var pos = payPeriods.length - 1
        payPeriod = await calculateWallet(timeOffset, payPeriods[pos].pay_calculates.staff, payPeriods[pos])
    }

    return payPeriod;
}
module.exports.getDeputyWalletOfEmployee = getDeputyWalletOfEmployee;

exports.getDeputyWalletOfEmployees = async function(req, res) {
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
                totalCount = await getDeputyPayPeriods(companyId, null, req.query.time_offset, -1, -1, req.query.search_key)
            }
        //}
    }
    var payPeriods = await getDeputyPayPeriods(companyId, null, req.query.time_offset, req.query.page, req.query.page_size, req.query.search_key)
    for(var i = 0; i < payPeriods.length ; i++){
        payPeriods[i] = await calculateWallet(req.query.time_offset, payPeriods[i].pay_calculates.staff, payPeriods[i])
        payPeriods[i].pay_calculates.pay_deductions = null
    }

    return res.json({success: true, result: payPeriods, totalCount: totalCount, message: 'Get successfully', code: 200});
}

async function getDeputyPayPeriods(companyId, staffId, timeOffset, prPage, prPageSize, searchKey = ""){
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
    
    //Calculate wage by timesheet
    var endDate = new Date(payPeriod.end_date);
    endDate.setUTCHours(23, 59, 59, 0)
    var timesheetExistedOfPeriodConditions = {
        company_id: payPeriod.company_id,
        Employee: staff.system_employee_id,
        ComparingDate: { $gte: new Date(payPeriod.start_date).toISOString().replace(/\..+/, '').substring(0, 10), $lte: endDate.toISOString().replace(/\..+/, '').substring(0, 10)}
    }

    var timesheetExistedOfPeriods = await DeputyTimesheetModel.find(timesheetExistedOfPeriodConditions);
    for(var j = 0; j < timesheetExistedOfPeriods.length; j++){
        var ts = timesheetExistedOfPeriods[j]
        if(ts.CashDStatus == TimesheetStatus.APPROVED.value && ts.PayRuleObject != null){
            if(ts.Cost != null){
                accuredAmount += ts.Cost
            } else {
                accuredAmount += ts.TotalTime * ts.PayRuleObject.HourlyRate
            }
        }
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

exports.addDeductionsDeputyBackToHR3 = async function(req, res){
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    var company = await CompanyModel.findOne({"_id": new mongoose.Types.ObjectId(req.body.company_id)})
    if(company != null){
        //Create deduction file
        var deductionFile = new DeductionFileModel()
        deductionFile.company_id = company._id
        deductionFile.file_name = "Deduction_File_" + new Date().toISOString().replace(/T/, '_').replace(/\..+/, '') + "_GMT+00"
        deductionFile.deduction_total_amount = 0
        deductionFile.date = new Date()
        var deductionFileObj = await deductionFile.save()  
        var hmDeductionFile = {}

        var today = new Date()
        var currentPeriods = await PayPeriod.aggregate([
            {$match : { "start_date":  {$lte: today},
                        "end_date":  {$gte: today},
                        "company_id" : company._id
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
            { $sort: { type_period: 1} }
        ]);
        if(currentPeriods.length > 0){
            var currentPeriod = currentPeriods[currentPeriods.length - 1];
            for(var i = 0; i < currentPeriod.pay_calculates.length; i++){
                var currentPayCalculate = currentPeriod.pay_calculates[i]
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
                                "staff_id": currentPayCalculate.staff_id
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
                var staff = await StaffModel.findOne({"_id": currentPayCalculate.staff_id})

                if(totalAmount > 0 && staff.deputy_payroll_id != null && staff.deputy_payroll_id.length > 0){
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
                    deductionFileStaff.deputy_payroll_id = staff.deputy_payroll_id
                    deductionFileStaff.pay_period_string = new Date(currentPeriod.start_date).toISOString().substr(0,10).replace("-", "").replace("-", "") + " to " + new Date(currentPeriod.end_date).toISOString().substr(0,10).replace("-", "").replace("-", "")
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
                }
            }
            
        }

        //Add deduction 
        var parentFolder = "/files/csv/deductions/" + company.id
        let sharedFolderPath = path.resolve("./", PRIVATE_SHARED_FILES_URL)
        if (!fs.existsSync(`${sharedFolderPath}${parentFolder}`)){
            fs.mkdirSync(`${sharedFolderPath}${parentFolder}`, { recursive: true });
        }
        var csvPath = parentFolder + "/" + deductionFileObj.file_name.replace(":", "").replace(":", "") + ".csv";
        let writeStream = fs.createWriteStream(`${sharedFolderPath}${csvPath}`)
        //Add header
        let headers = []
        headers.push("StandardImportFile")
        headers.push("V1.0")
        headers.push(new Date().toISOString().substr(0,10).replace("-", "").replace("-", ""))
        await new Promise((resolve, reject) => {
            writeStream.write(headers.join(',')+ '\n', () => {
                // a line was written to stream
                resolve(true)
            })
        }).catch((error) => {
            
        });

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

                var payPeriodString = deductionFileStaff.pay_period_string
                //Save deductionFileStaff
                deductionFileStaff = await deductionFileStaff.save()

                //Add csv file of HR3
                let newLine = []
                newLine.push(deductionFileStaff.deputy_payroll_id)
                newLine.push("D06")
                newLine.push("")
                newLine.push("1")
                newLine.push(parseFloat(deductionFileStaff.deduction_total_amount.toFixed(2)))
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push(payPeriodString)
                await new Promise((resolve, reject) => {
                    writeStream.write(newLine.join(',')+ '\n', () => {
                        // a line was written to stream
                        resolve(true)
                    })
                }).catch((error) => {
                    
                });
            }
            await DeductionFilePeriodModel.findOneAndUpdate({"_id": deductionFilePeriod._id}, {$set: {deduction_total_amount: totalAmount}});
            deductionTotalAmount += totalAmount
        }
        //End csv file
        writeStream.end()
        await new Promise((resolve, reject) => {
            writeStream.on('finish', () => {
                resolve(true)
            }).on('error', (err) => {
                reject(false)
            })
        }).catch((error) => {
            
        });

        await DeductionFileModel.findOneAndUpdate({"_id": deductionFileObj._id}, {$set: {deduction_total_amount: deductionTotalAmount, file_path : csvPath}});
    }
    return res.json({success: true, result: null, message: '', code: 200});
};

exports.addDeductionsDeputyBackToHR3OnePayPeriod = async function(req, res){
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
    var arraysEmployeesFail = new Array()
    if(company != null){
        var userId = req.user_id
        if(req.is_admin == 0){
            //Don't be admin
            var employer = await StaffModel.findOne({user_id: userId, company_id: company._id})
            if(employer == null || (employer != null && employer.is_allow_login_other_system == 0)){
                return res.status(400).json({success: false, result: null, message: 'You don\'t have permission to make this feature(Only employer).', code: 400, errorCode: "REQUIRE_PERMISSION_EMPLOYER"});
            }
        }
        
        arraysEmployeesFail = await runDeductionsDeputyBackToHR3OnePayPeriod(company, new mongoose.Types.ObjectId(req.body.pay_period_id), req.body.is_prevent_withdrawals)
    }
    return res.json({success: true, result: {fail_employees_list: arraysEmployeesFail}, message: 'Create Deductions File successfully.', code: 200});
};

async function runDeductionsDeputyBackToHR3OnePayPeriod(company, payPeriodId, isPreventWithdrawals, isRunByScheduler = false){
    var arraysEmployeesFail = new Array()
    if(company != null){
        var currentPeriods = await PayPeriod.aggregate([
            {$match : { "_id": payPeriodId}},
            {$lookup:
                {
                    from: "pay_calculates",
                    localField: '_id',
                    foreignField: 'pay_period_id',
                    as: 'pay_calculates'
                }
            },
            { $sort: { type_period: 1} }
        ]);
        if(currentPeriods.length > 0){
            var currentPeriod = currentPeriods[currentPeriods.length - 1];
            if(isRunByScheduler){
                var isSchedulerRun = currentPeriod.is_scheduler_run_deduction;
                await PayPeriod.findOneAndUpdate({"_id": currentPeriod._id}, {$set: {is_scheduler_run_deduction: true}});
                if(isSchedulerRun == true){
                    return
                }
            }
            var deductionFilePeriod = new DeductionFilePeriodModel()
            deductionFilePeriod.pay_period_id = currentPeriod._id
            deductionFilePeriod.deduction_total_amount = 0
            deductionFilePeriod.created_date = new Date()
            deductionFilePeriod = await deductionFilePeriod.save()

            var deductionTotalAmount = 0
                        
            for(var i = 0; i < currentPeriod.pay_calculates.length; i++){
                var currentPayCalculate = currentPeriod.pay_calculates[i]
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
                                "staff_id": currentPayCalculate.staff_id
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
                var staff = await StaffModel.findOne({"_id": currentPayCalculate.staff_id})

                if(totalAmount > 0 && staff.deputy_payroll_id != null && staff.deputy_payroll_id.length > 0){
                    //Save to deduction staffs
                    var deductionFileStaff = new DeductionFileStaffModel()
                    deductionFileStaff.deduction_period_id = deductionFilePeriod._id
                    deductionFileStaff.staff_id = staff._id
                    deductionFileStaff.staff_fullname = staff.first_name + " " + staff.last_name
                    deductionFileStaff.deduction_amount = amount
                    deductionFileStaff.deduction_fee = fee
                    deductionFileStaff.deduction_total_amount = totalAmount
                    deductionFileStaff.is_monoova_live_mode = company.is_monoova_live_mode
                    deductionFileStaff = await deductionFileStaff.save()

                    deductionTotalAmount += totalAmount

                    //Update flag which is writen back to xero
                    var ids = new Array();
                    for(var s=0; s < payDeductions.length; s++){
                        ids.push(payDeductions[s]._id);
                    }
                    await PayDeduction.updateMany({"_id": {$in: ids}}, 
                    { $set: {
                            is_write_back_system: 1
                        }
                    });
                } else {
                    if(totalAmount > 0){
                        arraysEmployeesFail.push(staff.fullname + ": Missing PayrollId")
                    }
                }
            }

            await DeductionFilePeriodModel.findOneAndUpdate({"_id": deductionFilePeriod._id}, {$set: {deduction_total_amount: deductionTotalAmount}});
          
            //Create Deduction File
            let sharedFolderPath = path.resolve("./", PRIVATE_SHARED_FILES_URL)
            let parentFolder = `/files/csv/deductions/` + company.id
            if (!fs.existsSync(`${sharedFolderPath}${parentFolder}`)){
                fs.mkdirSync(`${sharedFolderPath}${parentFolder}`, { recursive: true });
            }
            var fileName = "Deduction_File_" + currentPeriod.id + "_" + new Date().toISOString().replace(/T/, '_').replace(/\..+/, '') + "_GMT+00"
            var csvPath = parentFolder + "/" + fileName.replace(":", "").replace(":", "") + ".csv";
            let writeStream = fs.createWriteStream(`${sharedFolderPath}${csvPath}`)
            //Add header
            let headers = []
            headers.push("StandardImportFile")
            headers.push("V1.0")
            headers.push(new Date().toISOString().substr(0,10).replace("-", "").replace("-", ""))
            await new Promise((resolve, reject) => {
                writeStream.write(headers.join(',')+ '\n', () => {
                    // a line was written to stream
                    resolve(true)
                })
            }).catch((error) => {
                
            });
            var payCalculates = await PayCalculateModel.aggregate([
                {$match: { "pay_period_id" : currentPeriod._id }},
                {$lookup:
                {
                    from: "staffs",
                    localField: 'staff_id',
                    foreignField: '_id',
                    as: 'staff'
                }
                },
                {$unwind: "$staff"},
                {$lookup:
                        {
                        from: "deduction_file_periods",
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
                                                }
                                                ]
                                            }
                                            }
                                        },
                                        {$lookup:
                                            {
                                                from: "deduction_file_staffs",
                                                "let": { 
                                                "staff_id": "$$staff_id",
                                                "deduction_period_id" : "$_id"
                                                },
                                                "pipeline": [
                                                        { "$match": { "$expr": { 
                                                            "$and": [
                                                                {
                                                                    "$eq": [ "$deduction_period_id", "$$deduction_period_id" ]
                                                                },
                                    {
                                                                    "$eq": [ "$staff_id", "$$staff_id" ]
                                                                }
                                                            ]
                                                        } } }
                                                    ],
                                                as: 'deduction_file_staff'
                                            }														
                                        },
                                        {$unwind : "$deduction_file_staff"}
                                    ],
                        as: 'deduction_file_periods'
                        },
                    },
                {$addFields: {
                                "amount_deductions_sent": {
                                    "$sum": "$deduction_file_periods.deduction_file_staff.deduction_amount"
                                },
                                "fee_deductions_sent": {
                                    "$sum": "$deduction_file_periods.deduction_file_staff.deduction_fee"
                                }
                            }
                },
                {$match: { "amount_deductions_sent" : {$gt: 0}}},
                {$project : {deduction_file_periods: 0, pay_deductions: 0, astute_rate: 0, xero_salary_earnings_rates:0, working_days_of_week:0} },
                {$sort: { 'staff.fullname' : -1 }}
                ])        

            for(var j = 0; j < payCalculates.length; j++){
                var payCalculate = payCalculates[j]
                //Add amont csv file of HR3
                var newLine = []
                newLine.push(payCalculate.staff.deputy_payroll_id)
                newLine.push("D06")
                newLine.push("")
                newLine.push("1")
                newLine.push(parseFloat(payCalculate.amount_deductions_sent.toFixed(2)))
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push(new Date(currentPeriod.start_date).toISOString().substr(0,10).replace("-", "").replace("-", "") + " to " + new Date(currentPeriod.end_date).toISOString().substr(0,10).replace("-", "").replace("-", ""))
                await new Promise((resolve, reject) => {
                    writeStream.write(newLine.join(',')+ '\n', () => {
                        // a line was written to stream
                        resolve(true)
                    })
                }).catch((error) => {
                    
                });

                //Add fee
                newLine = []
                newLine.push(payCalculate.staff.deputy_payroll_id)
                newLine.push("D07")
                newLine.push("")
                newLine.push("1")
                newLine.push(parseFloat(payCalculate.fee_deductions_sent.toFixed(2)))
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push("")
                newLine.push(new Date(currentPeriod.start_date).toISOString().substr(0,10).replace("-", "").replace("-", "") + " to " + new Date(currentPeriod.end_date).toISOString().substr(0,10).replace("-", "").replace("-", ""))
                await new Promise((resolve, reject) => {
                    writeStream.write(newLine.join(',')+ '\n', () => {
                        // a line was written to stream
                        resolve(true)
                    })
                }).catch((error) => {
                    
                });
            }

            //End csv file
            writeStream.end()
            await new Promise((resolve, reject) => {
                writeStream.on('finish', () => {
                    resolve(true)
                }).on('error', (err) => {
                    reject(false)
                })
            }).catch((error) => {
                
            });

            if(currentPeriod.deduction_file_path != null){
                if (fs.existsSync(`${sharedFolderPath}${currentPeriod.deduction_file_path}`)){
                    fs.unlinkSync(`${sharedFolderPath}${currentPeriod.deduction_file_path}`);
                }
            }
            //Send mail by Scheduler
            if(isRunByScheduler){
                var employers = await StaffModel.aggregate([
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
                if(employers.length > 0){
                    //Send mail to employers
                    var payPeriodString = '[Pay Period ' + new Date(currentPeriod.start_date).toISOString().substr(0,10).replace("-", "/").replace("-", "/") + " - " + new Date(currentPeriod.end_date).toISOString().substr(0,10).replace("-", "/").replace("-", "/") + ']'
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
                }
            }
            //Check and send DD Repayment alert
            if (company.deduction_repayment_type === "DIRECT_DEBIT_BY_APPROVAL" || company.deduction_repayment_type === "DIRECT_DEBIT_AUTO_PAY") {
                //Only allow sending when pay period prevented employee's withdrawal 
                if(arraysEmployeesFail.length == 0 && isPreventWithdrawals){
                    await deductionFileController.sendDDRepaymentAlert(company._id, currentPeriod._id)
                }
            }
            await PayPeriod.findOneAndUpdate({"_id": currentPeriod._id}, {$set: {deduction_file_path: csvPath, is_write_deductions_back_system: true, write_deductions_date: new Date(), is_prevent_withdrawals: isPreventWithdrawals}});
        }
    }
    return arraysEmployeesFail;
};
module.exports.runDeductionsDeputyBackToHR3OnePayPeriod = runDeductionsDeputyBackToHR3OnePayPeriod;

async function getAccessToken(systemObj, company) {
    var accessToken = null
    if(company.system_refresh_token){
        let headersToken = {
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let body = {
            grant_type: "refresh_token",
            client_id: process.env.DEPUTY_CLIENT_ID,
            client_secret: process.env.DEPUTY_CLIENT_SECRET,
            refresh_token: company.system_refresh_token,
            scope: "longlife_refresh_token",
            redirect_uri: company.redirect_url
        }
        var formData = querystring.stringify(body);
        let urlRefreshToken = "https://" + company.system_company_id + "/oauth/access_token";
        var refreshTokenResult = await new Promise((resolve, reject) => {
            request({url: urlRefreshToken, method: 'POST', headers: headersToken, body: formData}, function (error, res, body) {
                if (!error) {
                    resolve(body);
                } else {
                    reject(-1);
                }
            });
        }).catch((error) => {
            console.log(-1)
        });
        var refreshTokenJson = null
        try {
             refreshTokenJson = JSON.parse(refreshTokenResult);
        } catch (e) {
            refreshTokenJson = null
        }
        if(refreshTokenJson != null && !refreshTokenJson.error || refreshTokenJson != -1) {
            if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
                //Update new refresh token for company
                await CompanyModel.findOneAndUpdate({"_id": company._id}, 
                { $set: {
                        system_refresh_token: refreshTokenJson.refresh_token
                    }});

                accessToken = "OAuth " + refreshTokenJson.access_token
            }
        }
    }
    return { access_token: accessToken, end_point_url:  company.system_company_id}
}
module.exports.getAccessToken = getAccessToken;

exports.getDeputyTimesheets = async function(req, res) {
    if(!req.query.staff_id && !req.query.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" or "company_id"  is required.', code: 400, errorCode: "REQUIRE_STAFF_OR_COMPANY_ID"});
    }
    if(req.query.time_offset == null){
        return res.status(400).json({success: false, result: null, message: 'The field "time_offset" is required.', code: 400, errorCode: "REQUIRE_TIME_OFFSET"});
    }
    // if(req.query.pay_period_id == null){
    //     return res.status(400).json({success: false, result: null, message: 'The field "pay_period_id" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD_ID"});
    // }
    // var staffObject = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.query.staff_id)});
    var data = new Object();
    data.timesheets = [];
    data.request_timesheets = [];

    var nowUtc = new Date();
    var today = new Date(nowUtc.getTime() + parseInt(req.query.time_offset));
    today.setUTCHours(0, 0, 0, 0)   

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
        var timesheetExistedOfPeriodConditions = new Array()
        for(var j = 0; j < payPeriods.length ; j++){
            var payPeriod = payPeriods[j]
            timesheetExistedOfPeriodConditions.push({Employee: payPeriod.pay_calculate.staff.system_employee_id, 
                                                    ComparingDate: { $gte: new Date(payPeriod.start_date).toISOString().substring(0, 10), $lte: today.toISOString().substring(0, 10)}})
        }

        var timesheetExistedOfPeriod = await DeputyTimesheetModel.aggregate([
            {$match : {
                company_id: companyId,
                $or: timesheetExistedOfPeriodConditions
            }},
            {$lookup:
            {
                from: "staffs",
                let : {
                    "systemEmployeeId": "$Employee",
                    "company_id": "$company_id"
                  },
                pipeline: [
                                {
                                  "$match": {
                                    "$expr": {
                                      "$and": [
                                        {
                                          "$eq": ["$system_employee_id", "$$systemEmployeeId"]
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
            {$group : { 
                _id:"$_id", 
                company_id : { $first: '$company_id' },
                CashDStatus : { $first: '$CashDStatus' },
                created_date : { $first: '$created_date' },
                Slots : { $first: '$Slots' },
                Type : { $first: '$Type' },
                TimesheetId : { $first: '$TimesheetId' },
                Employee : { $first: '$Employee' },
                StartTimeLocalized : { $first: '$StartTimeLocalized' },
                EndTimeLocalized : { $first: '$EndTimeLocalized' },
                ComparingDate : { $first: '$ComparingDate' },
                Date : { $first: '$Date' },
                Mealbreak : { $first: '$Mealbreak' },
                OperationalUnit : { $first: '$OperationalUnit' },
                TotalTime : { $first: '$TotalTime' },
                Roster : { $first: '$Roster' },
                TimeApproved : { $first: '$TimeApproved' },
                Discarded : { $first: '$Discarded' },
                PayRuleApproved : { $first: '$PayRuleApproved' },
                PayStaged : { $first: '$PayStaged' },
                AutoTimeApproved : { $first: '$AutoTimeApproved' },
                AutoPayRuleApproved : { $first: '$AutoPayRuleApproved' },
                _DPMetaData : { $first: '$_DPMetaData' },
                PayRuleObject : { $first: '$PayRuleObject' },
                MatchedByTimesheet : { $first: '$MatchedByTimesheet' },
                OperationalUnitObject : { $first: '$OperationalUnitObject' },
                employee : { $first: '$employee' }
            }},
            {$sort: {'StartTimeLocalized': -1}}
        ]);

        var timesheetIds = new Array();
        for(var i = 0; i < timesheetExistedOfPeriod.length ; i++) {
            timesheetIds.push(timesheetExistedOfPeriod[i]._id);
        }
            
        var timesheetRequests = await DeputyTimesheetRequestModel.aggregate([
            {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
            {$match : {timesheet_id: {$in : timesheetIds}}},
            {$lookup:
            {
                from: "deputy_timesheets",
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


    // if(staffObject != null) {
    //     var currentPeriods = await PayPeriod.findOne({_id: new mongoose.Types.ObjectId(req.query.pay_period_id)});
    //     if(currentPeriods  != null){         
            
    //         var staffSystemIds = new Array();
    //         if(staffObject.is_allow_login_other_system == 1){
    //             //[Employer] Get all timesheets of their employees
    //             var staffs = await StaffModel.find({company_id: staffObject.company_id}, {"system_employee_id": 1, "_id" : 0})
    //             for(var i = 0; i < staffs.length ; i++) {
    //                 if(staffSystemIds.indexOf(staffs[i].system_employee_id) == -1){
    //                     staffSystemIds.push(staffs[i].system_employee_id);
    //                 }
    //             }
    //         } else {
    //             staffSystemIds.push(staffObject.system_employee_id);
    //         }

    //         var timesheetExistedOfPeriodConditions = {
    //             company_id: staffObject.company_id,
    //             Employee: {$in : staffSystemIds},
    //             ComparingDate: { $gte: new Date(currentPeriods.start_date).toISOString().substring(0, 10), $lte: today.toISOString().substring(0, 10)}
    //         }
    //        var timesheetExistedOfPeriod = await DeputyTimesheetModel.aggregate([
    //             {$match : timesheetExistedOfPeriodConditions},
    //             {$lookup:
    //             {
    //                 from: "staffs",
    //                 let : {
    //                     "systemEmployeeId": "$Employee",
    //                     "company_id": "$company_id"
    //                   },
    //                 pipeline: [
    //                                 {
    //                                   "$match": {
    //                                     "$expr": {
    //                                       "$and": [
    //                                         {
    //                                           "$eq": ["$system_employee_id", "$$systemEmployeeId"]
    //                                         },
    //                                         {
    //                                           "$eq": ["$company_id", "$$company_id"]
    //                                         }
    //                                       ]
    //                                     }
    //                                   }
    //                                 }																	
    //                           ],
    //                 as: 'employee'
    //             }
    //             },
    //             {$unwind : "$employee"},
    //             {$group : { 
    //                 _id:"$_id", 
    //                 company_id : { $first: '$company_id' },
    //                 CashDStatus : { $first: '$CashDStatus' },
    //                 created_date : { $first: '$created_date' },
    //                 Slots : { $first: '$Slots' },
    //                 Type : { $first: '$Type' },
    //                 TimesheetId : { $first: '$TimesheetId' },
    //                 Employee : { $first: '$Employee' },
    //                 StartTimeLocalized : { $first: '$StartTimeLocalized' },
    //                 EndTimeLocalized : { $first: '$EndTimeLocalized' },
    //                 ComparingDate : { $first: '$ComparingDate' },
    //                 Date : { $first: '$Date' },
    //                 Mealbreak : { $first: '$Mealbreak' },
    //                 OperationalUnit : { $first: '$OperationalUnit' },
    //                 TotalTime : { $first: '$TotalTime' },
    //                 Roster : { $first: '$Roster' },
    //                 TimeApproved : { $first: '$TimeApproved' },
    //                 Discarded : { $first: '$Discarded' },
    //                 PayRuleApproved : { $first: '$PayRuleApproved' },
    //                 PayStaged : { $first: '$PayStaged' },
    //                 AutoTimeApproved : { $first: '$AutoTimeApproved' },
    //                 AutoPayRuleApproved : { $first: '$AutoPayRuleApproved' },
    //                 _DPMetaData : { $first: '$_DPMetaData' },
    //                 PayRuleObject : { $first: '$PayRuleObject' },
    //                 MatchedByTimesheet : { $first: '$MatchedByTimesheet' },
    //                 OperationalUnitObject : { $first: '$OperationalUnitObject' },
    //                 employee : { $first: '$employee' }
    //             }},
    //             {$sort: {'StartTimeLocalized': -1}}
    //         ]);

    //         var timesheetIds = new Array();
    //         for(var i = 0; i < timesheetExistedOfPeriod.length ; i++) {
    //             timesheetIds.push(timesheetExistedOfPeriod[i]._id);
    //         }
                
    //         var timesheetRequests = await DeputyTimesheetRequestModel.aggregate([
    //             {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
    //             {$match : {timesheet_id: {$in : timesheetIds}}},
    //             {$lookup:
    //             {
    //                 from: "deputy_timesheets",
    //                 localField: 'timesheet_id',
    //                 foreignField: '_id',
    //                 as: 'timesheet'
    //             }
    //             },
    //             {$unwind : "$timesheet"},
    //             {$lookup:
    //                 {
    //                     from: "staffs",
    //                     localField: 'staff_id',
    //                     foreignField: '_id',
    //                     as: 'employee'
    //                 }
    //             },
    //             {$unwind : "$employee"},
    //             {$sort: {'created_date': -1}}
    //         ]);  
    //         data.timesheets = timesheetExistedOfPeriod;
    //         data.request_timesheets = timesheetRequests;
    //     }
    // }
    return res.json({success: true, result: data, message: 'Get successfully', code: 200});
}

exports.sendDeputyMultipleTimesheetRequest = async function(req, res) {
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
        var timesheet = await DeputyTimesheetModel.findOne({"_id": timesheetId});
        if(timesheet != null){
            var conditionRequest = {
                "staff_id" : req.body.staff_id,
                "timesheet_id" : timesheetId
            }
            var requestObject = await DeputyTimesheetRequestModel.findOne(conditionRequest);
            if(requestObject == null){
                var newRequestModel = new DeputyTimesheetRequestModel();
                newRequestModel.staff_id = req.body.staff_id;
                newRequestModel.timesheet_id = timesheetId;
                newRequestModel.status = TimesheetStatus.PENDING.key;
                newRequestModel.created_date = new Date();
                requestObject = await newRequestModel.save();
                requestObjectIds.push(requestObject._id);
            } else {
                requestObjectIds.push(requestObject._id);
            }

            timesheet.CashDStatus = TimesheetStatus.REQUESTED.value
            await DeputyTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                    { $set: {
                        CashDStatus: timesheet.CashDStatus
                    }});

            //Push notification to employer when employee send request
            if(sender != null){
                var startDate = new Date(timesheet.StartTimeLocalized);
                var dateString = dateFormat(startDate, "dd/mm/yyyy")
                // if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                //     var title = "CashD"
                //     var body = sender.fullname + " sent a request to approve the timesheet on " + dateString
                //     await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "DEPUTY", sender.fullname, "SEND_NEW_TIMESHEET_REQUEST", dateString, "", requestObject.id)
                // }
                for (var j = 0; j < employerIds.length; j++) {
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.sender_staff_id = sender._id
                    alertNotifications.receiver_staff_id = employerIds[j]
                    alertNotifications.system_code = "DEPUTY"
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
    var timesheetRequests = await DeputyTimesheetRequestModel.aggregate([
        {$match : {_id: {$in : requestObjectIds}}},
        {$lookup:
          {
            from: "deputy_timesheets",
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

exports.acceptDeputyMultipleTimesheetRequest = async function(req, res){
    if(!req.body.arrs_timesheet_requests){
        return res.status(400).json({success: false, result: null, message: 'The field "arrs_timesheet_requests" is required.', code: 400, errorCode: "REQUIRE_ARRS_TIMESHEET_REQUESTS"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }
    
    var timesheetRequests = new Array();

    var arrayAndroidTokens = new Array()
    var arrayIOSTokens = new Array()
    var sender = null
    if(req.body.arrs_timesheet_requests.length > 0){
        if(!req.body.employer_staff_id){
            sender = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.employer_staff_id)})
        } else {
            var requestObject = await DeputyTimesheetRequestModel.findOne({"_id": req.body.arrs_timesheet_requests[0].id});
            var staff = await StaffModel.findOne({_id: requestObject.staff_id})
            if(staff != null){
                var employers = await StaffModel.find({company_id: staff.company_id, is_allow_login_other_system: 1}, {_id:1, fullname: 1})
                if(employers.length > 0){
                    sender = employers[0]
                }
            }
        }

        //Update timesheetId and Pay Rate for timesheet
        for (var i = 0; i < req.body.arrs_timesheet_requests.length ; i++) {
            var timesheetObj = req.body.arrs_timesheet_requests[i]
            var timesheet = await DeputyTimesheetModel.findOne({"_id": timesheetObj.timesheet_id});
            if(timesheet != null) {
                var timesheetId = timesheet.TimesheetId
                var payRuleObject = timesheet.PayRuleObject
                var cost = 0
                if(timesheetObj.TimesheetSystemId != null){
                    if(timesheetObj.TimesheetSystemId != timesheet.TimesheetId){
                        timesheetId = timesheetObj.TimesheetSystemId
                    }
                }
                if(timesheetObj.PayRuleObject != null){
                    if(timesheetObj.TimesheetSystemId != timesheet.TimesheetId){
                        payRuleObject = timesheetObj.PayRuleObject
                    }
                }
                if(timesheetObj.Cost != null){
                    if(timesheetObj.TimesheetSystemId != timesheet.TimesheetId){
                        cost = timesheetObj.Cost
                    }
                }
                await DeputyTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                            { $set: {
                                TimesheetId: timesheetId,
                                PayRuleApproved: true,
                                Type: "TIMESHEET",
                                PayRuleObject: payRuleObject,
                                Cost: cost
                            }});
                }
        }
    }

    var arrayIds = new Array()
    for(var i = 0; i < req.body.arrs_timesheet_requests.length ; i++) {
        arrayIds.push(new mongoose.Types.ObjectId(req.body.arrs_timesheet_requests[i].id))
    }
    var timesheetRequests = await DeputyTimesheetRequestModel.aggregate([
        {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
        {$match : {_id: {$in : arrayIds}}},
        {$lookup:
        {
            from: "deputy_timesheets",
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
        await DeputyTimesheetRequestModel.findOneAndUpdate({"_id": requestObject._id}, 
                        { $set: {
                            status: requestObject.status
                            }});
                             
        if(requestObject != null) {
            var timesheet = await DeputyTimesheetModel.findOne({"_id": requestObject.timesheet_id});
            if(timesheet != null) {
                //Approve timesheet at position
                timesheet.CashDStatus = TimesheetStatus.APPROVED.value;
                timesheet.PayRuleApproved = true
                await DeputyTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                    { $set: {
                        CashDStatus: timesheet.CashDStatus,
                        PayRuleApproved: true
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
                var startDate = new Date(timesheet.StartTimeLocalized);
                var dateString = dateFormat(startDate, "dd/mm/yyyy")
                var senderFullname = sender != null ? sender.fullname : ""
                if(receiver != null){
                    if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                        var title = "CashD"
                        var body = senderFullname + " approved your request on " + dateString
                        await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "DEPUTY", senderFullname, "APPROVE_TIMESHEET_REQUEST", dateString, "", requestObject._id.toString())
                    }
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.sender_staff_id = sender != null ? sender._id : null
                    alertNotifications.receiver_staff_id = receiver._id
                    alertNotifications.system_code = "DEPUTY"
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

exports.approveDeputyMultipleTimesheets = async function(req, res){
    if(!req.body.arrs_timesheets){
        return res.status(400).json({success: false, result: null, message: 'The field "arrs_timesheets" is required.', code: 400, errorCode: "REQUIRE_ARR_TIMESHEETS"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }
    var timesheetIds = new Array()
    var sender = null
    if(!req.body.employer_staff_id){
        sender = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.employer_staff_id)})
    } else {
        if(req.body.arrs_timesheets.length > 0){
            var tsObject = await DeputyTimesheetModel.findOne({"_id": req.body.arrs_timesheets[0].id});
            if(tsObject != null){
                var employers = await StaffModel.find({company_id: tsObject.company_id, is_allow_login_other_system: 1}, {_id:1, fullname: 1})
                if(employers.length > 0){
                    sender = employers[0]
                }
            }
        }
    }
    var senderFullname = sender != null ? sender.fullname : ""
    for (var i = 0; i < req.body.arrs_timesheets.length ; i++) {
        var timesheetObj = req.body.arrs_timesheets[i]
        var timesheet = await DeputyTimesheetModel.findOne({"_id": timesheetObj.id});
        var cost = 0
        if(timesheet != null){
            var timesheetId = timesheet.TimesheetId
            var payRuleObject = timesheet.PayRuleObject
            if(timesheetObj.TimesheetSystemId != null){
                if(timesheetObj.TimesheetSystemId != timesheet.TimesheetId){
                    timesheetId = timesheetObj.TimesheetSystemId
                }
            }
            if(timesheetObj.PayRuleObject != null){
                if(timesheetObj.TimesheetSystemId != timesheet.TimesheetId){
                    payRuleObject = timesheetObj.PayRuleObject
                }
            }
            if(timesheetObj.Cost != null){
                if(timesheetObj.TimesheetSystemId != timesheet.TimesheetId){
                    cost = timesheetObj.Cost
                }
            }
            await DeputyTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                        { $set: {
                            TimesheetId: timesheetId,
                            CashDStatus: TimesheetStatus.APPROVED.value,
                            PayRuleApproved: true,
                            Type: "TIMESHEET",
                            PayRuleObject: payRuleObject,
                            Cost: cost
                        }});

            timesheetIds.push(timesheet._id)
            //Update all requests with PENDING status of this timesheet to Accepted
            await DeputyTimesheetRequestModel.findOneAndUpdate({"timesheet_id": timesheet._id, "status" : TimesheetStatus.PENDING.key}, 
                        { $set: {
                            status: TimesheetStatus.ACCEPTED.key
                        }});
                
            //Push notification to employer when employee send request
            var receiver = await StaffModel.findOne({system_employee_id: timesheet.employeeId, company_id: timesheet.company_id}) 
            var arrayAndroidTokens = new Array()
            var arrayIOSTokens = new Array()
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
            var startDate = new Date(timesheet.StartTimeLocalized);
            var dateString = dateFormat(startDate, "dd/mm/yyyy")
            if(receiver != null){
                if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                    var title = "CashD"
                    var body = senderFullname + " approved your timesheet on " + dateString
                    await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "DEPUTY", senderFullname, "APPROVE_TIMESHEET", dateString, "", timesheetId)
                }
                var alertNotifications = new AlertNotificationModel()
                alertNotifications.sender_staff_id = sender != null ? sender._id : null
                alertNotifications.receiver_staff_id = receiver._id
                alertNotifications.system_code = "DEPUTY"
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
    var timesheetExistedOfPeriod = await DeputyTimesheetModel.aggregate([
        {$match : {_id: {$in : timesheetIds}}},
        {$lookup:
            {
                from: "staffs",
                let : {
                    "systemEmployeeId": "$Employee",
                    "company_id": "$company_id"
                  },
                pipeline: [
                                {
                                  "$match": {
                                    "$expr": {
                                      "$and": [
                                        {
                                          "$eq": ["$system_employee_id", "$$systemEmployeeId"]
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
    return res.json({success: true, result: timesheetExistedOfPeriod, message: '', code: 200});
};

exports.rejectDeputyTimesheetRequest = async function(req, res){
    if(!req.body.timesheet_request_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_request_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_REQUEST_ID"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }
    await DeputyTimesheetRequestModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.timesheet_request_id)}, 
                    { $set: {
                        status: TimesheetStatus.REJECTED.key
                        }});
    var requestObject = null;
    var timesheetRequests = await DeputyTimesheetRequestModel.aggregate([
        {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
        {$match : {"_id": new mongoose.Types.ObjectId(req.body.timesheet_request_id)}},
        {$lookup:
        {
            from: "deputy_timesheets",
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
        var startDate = new Date(requestObject.timesheet.StartTimeLocalized);
        var dateString = dateFormat(startDate, "dd/mm/yyyy")
        if(receiver != null){
            if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                var title = "CashD"
                var body = senderFullname + " rejected your request on " + dateString
                await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "DEPUTY", senderFullname, "REJECTED_TIMESHEET_REQUEST", dateString, "", requestObject._id.toString())
            }
            var alertNotifications = new AlertNotificationModel()
            alertNotifications.sender_staff_id = sender != null ? sender._id : null
            alertNotifications.receiver_staff_id = receiver._id
            alertNotifications.system_code = "DEPUTY"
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

async function requestXeroApi(options){
    const result = await new Promise((resolve, reject) => {
        request(options, function (error, res, body) {
            if (!error) {
                return resolve(body);
            } else {
                return reject(error);
            }
        });
    }) ;
    if(result != null && result.length > 0){
        try{
            return JSON.parse(result)
        } catch (e) {
            // Instead of error, return str
            console.log("JSON - TRY CATCH");
            console.log(options.url);
            console.log(result);
            return null;
        }
    } else {
        return null
    } 
}

module.exports.requestXeroApi = requestXeroApi;


async function syncDataForAnEmployee(employeeObj, companyObj){
    
    //Get new token from refresh token system_refresh_token
    if(companyObj.system_refresh_token){
        let headersToken = {
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let body = {
            grant_type: "refresh_token",
            client_id: process.env.DEPUTY_CLIENT_ID,
            client_secret: process.env.DEPUTY_CLIENT_SECRET,
            refresh_token: companyObj.system_refresh_token,
            scope: "longlife_refresh_token",
            redirect_uri: companyObj.redirect_url
        }
        var formData = querystring.stringify(body);
        let urlRefreshToken = "https://" + companyObj.system_company_id + "/oauth/access_token";
        var refreshTokenResult = await new Promise((resolve, reject) => {
            request({url: urlRefreshToken, method: 'POST', headers: headersToken, body: formData}, function (error, res, body) {
                if (!error) {
                    resolve(body);
                } else {
                    reject(-1);
                }
            });
        }).catch((error) => {
            console.log(-1)
        });
        var refreshTokenJson = null
        try {
             refreshTokenJson = JSON.parse(refreshTokenResult);
        } catch (e) {
            refreshTokenJson = null
        }
        if(refreshTokenJson != null && !refreshTokenJson.error || refreshTokenJson != -1) {
            var date = new Date();
            var firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
            var lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
            //Set to end of day
            lastDay = lastDay.addHours(23)

            var firstDayStringCashD = dateFormat(firstDay, "yyyy-mm-dd")
            var lastDayStringCashD = dateFormat(lastDay, "yyyy-mm-dd")
            if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
                //Update new refresh token for company
                await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                { $set: {
                        system_refresh_token: refreshTokenJson.refresh_token,
                        "is_fail_system_refresh_token": false
                    }});
            } else {
                await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                { $set: {
                        "is_fail_system_refresh_token": true
                }});
                return false
            }
            var newAccessToken = refreshTokenJson.access_token
            let headers = {
                Authorization: "OAuth " + newAccessToken,
                "Accept" : "application/json"
            }
            
            var isEnterprise = false;
            if(companyObj.is_enterprise != null){
                isEnterprise = companyObj.is_enterprise;
            }
            const payRunJson = await checkIsEnterprise(isEnterprise, companyObj, headers);  

            // }

            //Sync employee information
            var startDateOfTimesheet = new Date()
            var employeeIdsOfTimesheet = []

            var urlEmployee = "https://" + companyObj.system_company_id + "/api/v1/supervise/employee/" + employeeObj.system_employee_id
            var employee = await requestXeroApi({url: urlEmployee, headers: headers});
            if (employee != null) {
                //Get location
                var brandId = null
                if(companyObj.is_enterprise != null && !isEnterprise){
                    if(employee.Company != null){
                        var brandObj = await CompanyBrandModel.findOne({company_id: companyObj._id, system_brand_id: employee.Company.toString()})
                        if(brandObj != null){
                            brandId = brandObj._id
                        }
                    }
                }

                var status = employeeObj.is_active
                if(employeeObj.is_allow_login_other_system == 0 && employee.Active == false){
                    //Only for employee
                    status = StaffStatus.TERMINATED.value
                } else {
                    if(employeeObj.is_active == StaffStatus.TERMINATED.value){
                        status = StaffStatus.ACTIVE.value
                    }
                }
                var startDateEmployee = null;
                if(employee.StartDate != null){
                    startDateEmployee = new Date(employee.StartDate.substr(0, 10)).toISOString()
                }                         
                const updateStaff = StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                { $set: {
                        first_name: employee.FirstName,
                        last_name: employee.LastName,
                        fullname: employee.FirstName + " " + employee.LastName,
                        mobile: employee.Mobile,
                        start_date: startDateEmployee,
                        deputy_payroll_id: employee.PayrollId,
                        company_brand_id: brandId,
                        is_active: status

                }});
                //Need to remove this employee on Tmp staff collection
                const deleteCompanyInKeypayTmpStaff = UnregisteredStaffModel.deleteMany({  "company_id": companyObj._id,
                                                        "system_employee_id": employee.Id});   

                await Promise.all([updateStaff, deleteCompanyInKeypayTmpStaff])          

                //Gererate pay period from Deputy if account is enterprise
                var today = new Date();
                today.setUTCHours(0, 0, 0, 0)
                var payPeriod = null;
                if(isEnterprise){
                    //Get pay runs from Deputy
                    var urlEmployeePaycycleList = "https://" + companyObj.system_company_id + "/api/v1/resource/EmployeePaycycle/QUERY"
                    var bodyJson = {"search":{"s1":{"field":"EmployeeId", "type":"in", "data": [employeeObj.system_employee_id]}},
                                        "sort" : {"PeriodId" : "desc"}}
                    var employeePaycycleJson = await new Promise((resolve, reject) => {
                                    request({url: urlEmployeePaycycleList, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
                                        if (!error) {
                                            resolve(body);
                                        } else {
                                            reject(error);
                                        }
                                    });
                            }).catch((error) => {
                            });
                    if(payRunJson != null && employeePaycycleJson != null && employeePaycycleJson.length >0){
                        var employeePaycycle = employeePaycycleJson[0]
                        if(payRunJson[employeePaycycle.PeriodId] != null){
                            payPeriod = await PayPeriod.findOne({company_id: companyObj._id, system_payroll_id: employeePaycycle.PeriodId})
                        }
                    }        
                } else {
                    if(employeeObj.pay_period_origination_id != null){
                        var paySchedule = await PayPeriodOriginationModel.findOne({"_id": employeeObj.pay_period_origination_id})
                        if(paySchedule != null) {
                            //Get current period
                            var conditionPeriod = {
                                "company_id": companyObj._id,
                                "start_date":  {$lte: today},
                                "end_date":  {$gte: today},
                                "pay_period_origination_id": paySchedule._id
                            }
                            //Only get lastest pay period
                            var payPeriods = await PayPeriod.find(conditionPeriod).sort({_id:-1}).limit(1)
                            if(payPeriods.length > 0){
                                payPeriod = payPeriods[0]
                            } 
                        }
                    }   
                }

                if(payPeriod != null){
                    var conditionPayCalculate = {
                        "pay_period_id": payPeriod._id,
                        "staff_id": employeeObj._id
                    }
                    var payCalculate = await PayCalculate.findOne(conditionPayCalculate)
                    if(payCalculate == null){
                        var newPayCalculate = new PayCalculate({
                            pay_period_id: payPeriod._id,
                            staff_id: employeeObj._id
                        });
                        await newPayCalculate.save();
                    } 

                    //Update last pay_period_origination_id to each employee for enterprise
                    if(isEnterprise){
                            await StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                                        { $set: {
                                                pay_period_origination_id: payPeriod.pay_period_origination_id
                                        }});
                    }
                    var conditionPeriod = {
                        "_id": {$ne: payPeriod._id},
                        "company_id": companyObj._id,
                        "start_date":  {$lte: today},
                        "end_date":  {$gte: today}
                    }
                    var currentPeriods = await PayPeriod.aggregate([
                        {$match : conditionPeriod },
                        {
                            $lookup: {
                            from: "pay_calculates",
                            let: {"pay_period_id": "$_id"},
                            pipeline: [
                                {
                                    "$match": {
                                        "$expr": {
                                            "$and": [
                                                {
                                                "$eq": ["$pay_period_id", "$$pay_period_id"]
                                                },
                                                {
                                                "$eq": ["$staff_id", employeeObj._id]
                                                }
                                            ]
                                        }
                                    }
                                }
                            ],
                            as: 'pay_calculate'
                            }
                        },
                        {$unwind : "$pay_calculate"}
                    ]);
                    
                    if(currentPeriods.length > 0){
                        for(var v = 0; v < currentPeriods.length; v++){
                            var p = currentPeriods[v]
                            if(p.pay_calculate != null && payPeriod != null){
                                //Update deduction to new pay period, only deductions that are not sent back to the payroll system
                                await PayDeduction.updateMany({"pay_period_id": p._id, "staff_id": employeeObj._id, is_write_back_system: 0}, 
                                        { $set: {
                                                "pay_period_id": payPeriod._id
                                            }
                                        });
                                const sentDeductionsCountRes = await PayDeduction.countDocuments({"pay_period_id": p._id, "staff_id": employeeObj._id, is_write_back_system: 1})
                                        
                                if(sentDeductionsCountRes == 0){
                                    //Delete Pay Calculate of that employee when no deductions are sent back to the payroll system
                                    await PayCalculate.deleteMany({_id: p.pay_calculate._id});
                                }

                                if(companyObj.is_enterprise != null && isEnterprise){
                                    var payCalculateCount = await PayCalculate.countDocuments({pay_period_id: p._id})
                                    if(payCalculateCount == 0){
                                        //Remove this pay period if don't mapp to any Pay calculates
                                        await PayPeriod.deleteOne({_id: p._id});
                                    }
                                }
                            }
                        }
                    }
                    if(startDateOfTimesheet >  new Date(payPeriod.start_date)){
                        startDateOfTimesheet = new Date(payPeriod.start_date)
                    }
                    employeeIdsOfTimesheet.push(employeeObj.system_employee_id)
                }                
            }
            
            //Sync timesheets of EmployeeIds
            var endDateOfTimesheet = new Date()
            endDateOfTimesheet.setDate(endDateOfTimesheet.getDate()+1)// end day is tomorrow
            if(employeeIdsOfTimesheet.length > 0){
                var currentPageOfTimesheet = 0;
                var ITEM_COUNT_OF_TIMESHEET = 100
                var hasTimesheetData = true, hasPayrunTimesheetData = true
                while(hasTimesheetData || hasPayrunTimesheetData){
                    var urlPayrunTimesheets = "https://" + companyObj.system_company_id + "/api/v1/resource/TimesheetPayReturn/QUERY"
                                                        
                    var bodyPayrunJson = {"search":
                            {   "s1":{"field":"Date","type":"ge","data": dateFormat(startDateOfTimesheet, "yyyy-mm-dd"),"join":"TimesheetObject"},
                                    "s2":{"field":"Date","type":"le","data": dateFormat(endDateOfTimesheet, "yyyy-mm-dd"),"join":"TimesheetObject"},
                                    "s3":{"field":"Employee","type":"in","data": employeeIdsOfTimesheet,"join":"TimesheetObject"},
                                    "PayRuleApproved":{"field":"PayRuleApproved","type":"eq","data":true,"join":"TimesheetObject"}
                            }, "join":["PayRuleObject","TimesheetObject"],
                            "start" : currentPageOfTimesheet * ITEM_COUNT_OF_TIMESHEET,
                            "max" : ITEM_COUNT_OF_TIMESHEET
                        }

                    var timesheetListJsonPayrunPromise = new Promise((resolve, reject) => {
                            request({url: urlPayrunTimesheets, method: 'POST', headers: headers, json: bodyPayrunJson}, function (error, res, body) {
                                    if (!error) {
                                        resolve(body);
                                    } else {
                                        reject(error);
                                    }
                                });
                        }).catch((error) => {});  

                    //Get approve timesheets in current month
                    var urlTimesheets = "https://" + companyObj.system_company_id + "/api/v1/resource/Timesheet/QUERY"
                    var bodyJson = {"search":
                            {
                                "mdFrom":{"field":"Date","type":"ge","data": dateFormat(startDateOfTimesheet, "yyyy-mm-dd")},
                                "mdTo":{"field":"Date","type":"le","data": dateFormat(endDateOfTimesheet, "yyyy-mm-dd")},
                                "mdEm":{"field":"Employee","type":"in","data": employeeIdsOfTimesheet},
                                "PayRuleApproved":{"field":"PayRuleApproved","type":"ne","data":true}
                            }, "join":["RosterObject"],
                            "start" : currentPageOfTimesheet * ITEM_COUNT_OF_TIMESHEET,
                            "max" : ITEM_COUNT_OF_TIMESHEET
                    }
                    var timesheetListJsonPromise = new Promise((resolve, reject) => {
                        request({url: urlTimesheets, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
                                    if (!error) {
                                        resolve(body);
                                    } else {
                                        reject(error);
                                    }
                                });
                        }).catch((error) => {}); 
                    var timesheetListJsonPayrun = [], timesheetListJson = []
                    if(hasTimesheetData && hasPayrunTimesheetData){
                        [timesheetListJsonPayrun, timesheetListJson] = await Promise.all([timesheetListJsonPayrunPromise, timesheetListJsonPromise])
                    } else if(hasTimesheetData){
                        [timesheetListJson] = await Promise.all([timesheetListJsonPromise])
                    } else if(hasPayrunTimesheetData){
                        [timesheetListJsonPayrun] = await Promise.all([timesheetListJsonPayrunPromise])
                    }
                    
                    const addTSListJsonPayrun = addTimesheetByPayRun(companyObj._id, null, timesheetListJsonPayrun);           
                    const addTSListJson = addTimesheetByPayRun(companyObj._id, timesheetListJson, null);
                    await Promise.all([addTSListJsonPayrun, addTSListJson]);   

                    hasTimesheetData = timesheetListJson.length == ITEM_COUNT_OF_TIMESHEET
                    hasPayrunTimesheetData = timesheetListJsonPayrun.length == ITEM_COUNT_OF_TIMESHEET
                    currentPageOfTimesheet++;
                }
            } 
            
            await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, {$set: {last_synced: new Date()}});
        } else {
            await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                { $set: {
                    "is_fail_system_refresh_token": true
                }});
            if(companies != null && companies.length == 1){
                return false;
            }    
        }
    } else {
        await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
            { $set: {
                "is_fail_system_refresh_token": true
            }});
        if(companies != null && companies.length == 1){
            return false;
        }        
    }

    return true
}
module.exports.syncDataForAnEmployee = syncDataForAnEmployee;