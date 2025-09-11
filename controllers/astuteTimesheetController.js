var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var configModel = require('../config/config');
var router = express.Router();
var AstuteTimesheetModel = require("../models/astute/astute_new_timesheet");
var AstuteEmployeeModel = require("../models/astute/astute_employee");
var AstuteRateModel = require("../models/astute/astute_rate");
var AstuteTimesheetRequestModel = require("../models/astute/astute_timesheet_request");
var StaffModel = require("../models/staff");
var SystemModel = require("../models/system");
var CompanyModel = require("../models/company");
var PayPeriod = require("../models/pay_period");
var Deduction = require("../models/deduction");
var PayDeduction = require("../models/pay_deduction");
var PayCalculate = require("../models/pay_calculate");
var DeviceModel = require("../models/device");
var BankInforModel = require("../models/bank_infor");
var AlertNotificationModel = require("../models/alert_notification");
var dateFormat = require('dateformat');
var pushNotification = require("../config/pushNotification");
var request = require('request');
var querystring = require('querystring');
var builder = require('xmlbuilder');
const Enum = require('enum');

var fs = require('fs'), xml2js = require('xml2js');
const astuteRestApiService = require('../service/astuteRestApiService');
const astuteService = require('../service/astuteService');
const staffService = require('../service/staffService');
const deviceService = require('../service/deviceService');
const alertNotificationService = require('../service/alertNotificationService');
const payPeriodService = require('../service/payPeriodService');
const deductionFileService = require('../service/deductionFileService');
const CommonController = require('../controllers/commonController');
const TimesheetStatus = new Enum({'PENDING': 0, 'APPROVED': 1, 'ACCEPTED': 2, 'REJECTED': 3, 'REQUESTED': 4, "SUBMITTED": 5});
const BusinessUnitModel = require("../models/business_unit");
const PayPeriodService = require("../service/payPeriodService");
const DeductionService = require("../service/deductionService");

exports.syncDataOfAstuteService = async function(req, res){
    //Inrease timeout to 2 hours
    if(req != null){
        req.setTimeout(7200000)
    }
    await syncDataOfAstuteServiceFunction();
    
    return res.json({success: true, result: []});
}

async function syncDataOfAstuteServiceFunction(){
    let systemObj = await SystemModel.findOne({code :"ASTUTE"})
    if(systemObj == null){
        return
    }
    let companies = await CompanyModel.find({system_id: systemObj._id})
    await syncDataOfAstuteServiceMethod(null, systemObj, companies)
}
module.exports.syncDataOfAstuteServiceFunction = syncDataOfAstuteServiceFunction;

async function syncDataOfAstuteServiceMethod(req, systemObj, companies) {
    for(let i = 0; i < companies.length; i++){
        let companyObj = companies[i]
        //0 = Pending, 1 = Active, 2 Inactive
        if(companyObj.is_active != 1){
            continue
        }
        
        if(companyObj.system_company_id != null && companyObj.system_api_username != null) {
            //Sync Payroll Calendar
            const payCycles = await astuteRestApiService.getPayCycleList(companyObj)
            if(payCycles?.length > 0 && !payCycles[0].error){
                await astuteService.syncPayrollCalendar(companyObj._id, payCycles)
            }

            //Get business unit ids
            const businessIDs = await staffService.getBusinessUnitIdsByCompanyId(companyObj._id)
            //Get the registered employees from CashD
            const staffs = await StaffModel.find({"company_id": companyObj._id, business_unit_id: {$in: businessIDs}});

            //Only sync the registered employees
            const arrEmployees = await astuteRestApiService.getEmployeeList(companyObj, staffs, true)
            if(arrEmployees){
                //Sync the registered employees to CashD
                await astuteService.syncEmployeeFromPayrollSystem(companyObj._id, arrEmployees, payCycles)
            }
            
            //Sync timesheets of the registered employees
            const timesheets = await astuteRestApiService.getTimesheetList(companyObj)
            await astuteService.syncTimesheetFromPayrollSystem(companyObj, timesheets)
            
            await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, {$set: {last_synced: new Date()}});

        } else {
            if(companies.length == 1){
                return false
            }
        }
    }
    return true
}
module.exports.syncDataOfAstuteServiceMethod = syncDataOfAstuteServiceMethod;

function unescapeHTML(escapedHTML) {
    return escapedHTML.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
}

async function syncAstuteService() {
    var systemObj = await SystemModel.findOne({code :"ASTUTE"})
    if(systemObj == null){
        return
    }
    var companies = await CompanyModel.find({system_id: systemObj._id})
    for(var i =0; i < companies.length; i++){

    }
}

exports.getAstuteTimesheets = async function(req, res) {
    if(!req.query.staff_id && !req.query.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" or "company_id"  is required.', code: 400, errorCode: "REQUIRE_STAFF_OR_COMPANY_ID"});
    }
    if(req.query.time_offset == null){
        return res.status(400).json({success: false, result: null, message: 'The field "time_offset" is required.', code: 400, errorCode: "REQUIRE_TIME_OFFSET"});
    }

    let data = new Object();
    data.timesheets = [];
    data.request_timesheets = [];

    let timeOffset = req.query.time_offset

    let nowUtc = new Date();
    let today = new Date(nowUtc.getTime() + parseInt(timeOffset));
    today.setUTCHours(23, 59, 59, 0)

    let staffObject = null
    if(req.query.staff_id){
        staffObject = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.query.staff_id)});
    } else if(req.query.company_id){
        //Retrieve employer for Admin role
        const employer = await staffService.getEmployers(new mongoose.Types.ObjectId(req.query.company_id))
        if(employer.length > 0){
            staffObject = employer[0]
        }
    }

    if(staffObject){
        const currentPayPeriods = await astuteService.getCurrentPayPeriods(staffObject.company_id, staffObject._id, staffObject.is_allow_login_other_system == 1, timeOffset)

        if(currentPayPeriods.length > 0){
            const timesheetConditions = new Array()
            for(let j = 0; j < currentPayPeriods.length ; j++){
                const payPeriod = currentPayPeriods[j]
                let startDate = new Date(new Date(payPeriod.start_date).toISOString().replace(/\..+/, ''))
                let endDate = new Date(today.toISOString().replace(/\..+/, ''))
                timesheetConditions.push({ $expr: { $in: ["$employeeId", { "$split": [ payPeriod.pay_calculate.staff.system_user_id, ","] } ] },
                                            startTime: { $gte: new Date(startDate.getTime() + parseInt(timeOffset)), $lte: new Date(endDate.getTime() + parseInt(timeOffset))}})
            }

            const timesheets = await astuteService.getTimesheetsFromCondition({$or: timesheetConditions});

            const timesheetIds = new Array();
            for(let i = 0; i < timesheets.length ; i++) {
                timesheetIds.push(timesheets[i]._id);
            }
                
            const timesheetRequests = await astuteService.getTimesheetRequestsFromTimesheetIds(timesheetIds);

            data.timesheets = timesheets;
            data.request_timesheets = timesheetRequests;
        }
    }
    return res.json({success: true, result: data, message: 'Get timesheets successfully', code: 200});
}

exports.sendAstuteMultipleTimesheetRequest = async function(req, res) {
    if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }
    if(!req.body.arr_timesheet_ids){
        return res.status(400).json({success: false, result: null, message: 'The field "arrs_timesheet_ids" is required.', code: 400, errorCode: "REQUIRE_ARR_TIMESHEET_IDS"});
    }

    const requestObjectIds = new Array();
    
    const staff = await staffService.getStaffById(new mongoose.Types.ObjectId(req.body.staff_id))
    const arrayAndroidTokens = new Array()
    const arrayIOSTokens = new Array()
    if(staff != null) {
        //Get employer list whom will be received notification from employee
        const employers = await staffService.getEmployers(staff.company_id)
        const employerIds = new Array()
        for (let i = 0; i < employers.length; i++){
            employerIds.push(employers[i]._id)
        }
        const tokens = await deviceService.getDevicesFromStaffIds(employerIds)
        for (let i = 0; i < tokens.length; i++){
            if(tokens[i].os == 1){
                arrayIOSTokens.push(tokens[i].device_token)
            } else {
                arrayAndroidTokens.push(tokens[i].device_token)
            }
        }

        for(let i = 0; i < req.body.arr_timesheet_ids.length ; i++) {
            const timesheetId = req.body.arr_timesheet_ids[i];
            const timesheet = await astuteService.getTimesheetByID(new mongoose.Types.ObjectId(timesheetId))
            if(timesheet != null){
                let requestObject = await astuteService.getTimesheetRequest(staff._id, timesheet._id);
                if(requestObject == null){
                    requestObject = await astuteService.createTimesheetRequest(staff._id, timesheet._id)
                    requestObjectIds.push(requestObject._id);
                } else {
                    requestObjectIds.push(requestObject._id);
                }
    
                await astuteService.updateTimesheetStatus(timesheet._id, TimesheetStatus.REQUESTED.value)
    
                //Push notification to employer when employee send request
                const startDate = new Date(timesheet.startTime);
                const dateString = dateFormat(startDate, "dd/mm/yyyy")
                for(let j = 0; j < employerIds.length; j+=5) {
                    await Promise.all(employerIds.slice(j, j + 5).map(async (employeeId) => {
                        await alertNotificationService.createNewAlertNotification(requestObject._id, staff._id, employeeId, "ASTUTE", "SEND_NEW_TIMESHEET_REQUEST", "Timesheet", staff.fullname, "COMPANY", dateString, null)
                    }))
                }                
            }
            
        }
    }
    
    const timesheetRequests = await astuteService.getTimesheetRequestsFromIds(requestObjectIds)
    return res.json({success: true, result: timesheetRequests, message: 'Added timesheet request successfully', code: 200});
}

exports.acceptAstuteMultipleTimesheetRequest = async function(req, res){
    if(!req.body.arr_timesheet_request_ids){
        return res.status(400).json({success: false, result: null, message: 'The field "arr_timesheet_request_ids" is required.', code: 400, errorCode: "REQUIRE_ARR_TIMESHEET_REQUEST_IDS"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }

    let arrayAndroidTokens = new Array()
    let arrayIOSTokens = new Array()
    const employer = await staffService.getEmployerById(new mongoose.Types.ObjectId(req.body.employer_staff_id), req.user_id)
    if(employer == null){
        return res.status(400).json({success: false, result: null, message: 'The "employer" role is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_ROLE"});
    }

    const arrayIds = new Array()
    for(let i = 0; i < req.body.arr_timesheet_request_ids.length ; i++) {
        arrayIds.push(new mongoose.Types.ObjectId(req.body.arr_timesheet_request_ids[i]))
    }
    const timesheetRequests = await astuteService.getTimesheetRequestsFromIds(arrayIds)

    for(let i = 0; i < timesheetRequests.length ; i++) {
        let requestObject = timesheetRequests[i];  
        requestObject.status = TimesheetStatus.ACCEPTED.key;
        await astuteService.updateTimesheetRequestStatus(requestObject._id, requestObject.status) 

        let timesheet = requestObject.timesheet;
        timesheet.CashDStatus = TimesheetStatus.APPROVED.value;
        await astuteService.updateTimesheetStatus(timesheet._id, timesheet.CashDStatus)

        //Push notification to employee when employer accept request
        const receiver = await staffService.getStaffById(new mongoose.Types.ObjectId(requestObject.staff_id)) 
        arrayAndroidTokens = new Array()
        arrayIOSTokens = new Array()
        if(receiver != null) {
            const tokens = await deviceService.getDevicesFromStaffId(receiver._id)
            for (let m = 0; m < tokens.length; m++){
                if(tokens[m].os == 1){
                    arrayIOSTokens.push(tokens[m].device_token)
                } else {
                    arrayAndroidTokens.push(tokens[m].device_token)
                }
            }
            const startDate = new Date(timesheet.startTime);
            const dateString = dateFormat(startDate, "dd/mm/yyyy")
            if(receiver != null){
                if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                    const title = "CashD"
                    const body = employer.fullname + " approved your request on " + dateString
                    await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "ASTUTE", employer.fullname, "APPROVE_TIMESHEET_REQUEST", dateString, "", requestObject._id.toString())
                }
                await alertNotificationService.createNewAlertNotification(requestObject._id, employer._id, receiver._id, "ASTUTE", "APPROVE_TIMESHEET_REQUEST", "Timesheet", employer.fullname, "COMPANY", dateString, null)
            }
        }                           
    }
    return res.json({success: true, result: timesheetRequests, message: 'Accepted timesheet requests successfully.', code: 200});
};

exports.approveAstuteMultipleTimesheets = async function(req, res){
    if(!req.body.arr_timesheet_ids){
        return res.status(400).json({success: false, result: null, message: 'The field "arr_timesheet_ids" is required.', code: 400, errorCode: "REQUIRE_ARR_TIMESHEET_IDS"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }

    const employer = await staffService.getEmployerById(new mongoose.Types.ObjectId(req.body.employer_staff_id), req.user_id)
    if(employer == null){
        return res.status(400).json({success: false, result: null, message: 'The "employer" role is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_ROLE"});
    }
    let arrayAndroidTokens = new Array()
    let arrayIOSTokens = new Array()
    const timesheetIds = new Array()
    for (let i = 0; i < req.body.arr_timesheet_ids.length ; i++) {
        const timesheetId = req.body.arr_timesheet_ids[i];
        const timesheet = await astuteService.getTimesheetByID(new mongoose.Types.ObjectId(timesheetId))
        if(timesheet != null){
            await astuteService.updateTimesheetStatus(timesheet._id, TimesheetStatus.APPROVED.value)
            timesheetIds.push(timesheet._id)
            //Update all requests of this timesheet to Accepted
            await astuteService.updateTimesheetRequestStatusByTimesheetID(timesheet._id, TimesheetStatus.ACCEPTED.key)
                
            //Push notification to employee when employer approve the timesheet
            const receiver = await staffService.getStaffBySystemEmployeeId(timesheet.company_id, timesheet.employeeId)
            arrayAndroidTokens = new Array()
            arrayIOSTokens = new Array()
            if(receiver != null) {
                const tokens = await deviceService.getDevicesFromStaffId(receiver._id)
                for (let m = 0; m < tokens.length; m++){
                    if(tokens[m].os == 1){
                        arrayIOSTokens.push(tokens[m].device_token)
                    } else {
                        arrayAndroidTokens.push(tokens[m].device_token)
                    }
                }

                const startDate = new Date(timesheet.startTime);
                const dateString = dateFormat(startDate, "dd/mm/yyyy")
                if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                    const title = "CashD"
                    const body = employer.fullname + " approved your timesheet on " + dateString
                    await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "ASTUTE", employer.fullname, "APPROVE_TIMESHEET", dateString, "", timesheetId)
                }
                await alertNotificationService.createNewAlertNotification(null, employer._id, receiver._id, "ASTUTE", "APPROVE_TIMESHEET", "Timesheet", employer.fullname, "COMPANY", dateString, timesheet._id)
            }
        } 
    }
    const timesheets = await astuteService.getTimesheetsFromCondition({_id: {$in : timesheetIds}})
    return res.json({success: true, result: timesheets, message: 'Approve the timesheet successfully', code: 200});
};

exports.rejectAstuteTimesheetRequest = async function(req, res){
    if(!req.body.timesheet_request_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_request_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_REQUEST_ID"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }

    const employer = await staffService.getEmployerById(new mongoose.Types.ObjectId(req.body.employer_staff_id), req.user_id)
    if(employer == null){
        return res.status(400).json({success: false, result: null, message: 'The "employer" role is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_ROLE"});
    }    

    await astuteService.updateTimesheetRequestStatus(new mongoose.Types.ObjectId(req.body.timesheet_request_id), TimesheetStatus.REJECTED.key)
    
    let requestObject = null;
    const timesheetRequests = await astuteService.getTimesheetRequestsFromIds([new mongoose.Types.ObjectId(req.body.timesheet_request_id)])
    if(timesheetRequests.length > 0){
        requestObject = timesheetRequests[0]
        //Push notification to employee when employer reject the request
        const receiver = await staffService.getStaffById(requestObject.staff_id)
        let arrayAndroidTokens = new Array()
        let arrayIOSTokens = new Array()
        if(receiver != null) {
            const tokens = await deviceService.getDevicesFromStaffId(receiver._id)
            for (var m = 0; m < tokens.length; m++){
                if(tokens[m].os == 1){
                    arrayIOSTokens.push(tokens[m].device_token)
                } else {
                    arrayAndroidTokens.push(tokens[m].device_token)
                }
            }

            const startDate = new Date(requestObject.timesheet.startTime);
            const dateString = dateFormat(startDate, "dd/mm/yyyy")
            if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                var title = "CashD"
                var body = employer.fullname + " rejected your request on " + dateString
                await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "ASTUTE", employer.fullname, "REJECTED_TIMESHEET_REQUEST", dateString, "", requestObject._id.toString())
            }
            await alertNotificationService.createNewAlertNotification(requestObject._id, employer._id, receiver._id, "ASTUTE", "REJECTED_TIMESHEET_REQUEST", "Timesheet", employer.fullname, "COMPANY", dateString, null)
        }
    }
    return res.json({success: true, result: requestObject, message: '', code: 200});
};

async function getAstuteWalletOfEmployee(companyId, staffId, timeOffset, startDateOfCurrentPayPeriod = null){
    var payPeriods = await payPeriodService.getPayPeriods(companyId, staffId, timeOffset, null, null, "", startDateOfCurrentPayPeriod)
    var payPeriod = null
    if(payPeriods.length > 0) {
        var pos = payPeriods.length - 1
        payPeriod = await calculateWallet(timeOffset, payPeriods[pos].pay_calculates.staff, payPeriods[pos])
    }
    return payPeriod;
}
module.exports.getAstuteWalletOfEmployee = getAstuteWalletOfEmployee;


async function getAstuteWalletOfEmployeeByPeriodId(payPeriodId, companyId, staffId, timeOffset){
    var payPeriods = await payPeriodService.getPayPeriodsById(payPeriodId, companyId, staffId, "")
    var payPeriod = null
    if(payPeriods.length > 0) {
        var pos = payPeriods.length - 1
        payPeriod = await calculateWallet(timeOffset, payPeriods[pos].pay_calculates.staff, payPeriods[pos])
    }
    return payPeriod;
}
module.exports.getAstuteWalletOfEmployeeByPeriodId = getAstuteWalletOfEmployeeByPeriodId;

exports.getAstuteWalletOfEmployees = async function(req, res) {
    if(req.query.time_offset == null){
        return res.status(400).json({success: false, result: null, message: 'The field "time_offset" is required.', code: 400, errorCode: "REQUIRE_TIME_OFFSET"});
    }
    let totalCount = 0
    let companyId = null
    if(req.query.staff_id){
        const staffObject = await staffService.getStaffById(new mongoose.Types.ObjectId(req.query.staff_id))
        if(staffObject?.is_allow_login_other_system != 1){
            return res.status(400).json({success: false, result: null, message: 'This employee is not employer.', code: 400, errorCode: "REQUIRE_EMPLOYER"});
        }
        companyId = staffObject.company_id
    } else {
        if(!req.query.company_id){
            return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
        }
        companyId = new mongoose.Types.ObjectId(req.query.company_id)
        if(req.query.page == 0){
            totalCount = await payPeriodService.countPayPeriod(companyId, null, req.query.time_offset, req.query.search_key || "")
        }
    }

    let payPeriods = await payPeriodService.getPayPeriods(companyId, null, req.query.time_offset, req.query.page || 0, req.query.page_size || 1000, req.query.search_key || "")

    for(let i = 0; i < payPeriods.length ; i++){
        payPeriods[i] = await calculateWallet(req.query.time_offset, payPeriods[i].pay_calculates.staff, payPeriods[i])
        payPeriods[i].pay_calculates.pay_deductions = null
    }

    return res.json({success: true, result: payPeriods, totalCount: totalCount, message: 'Get successfully', code: 200});
}

async function calculateWallet(timeOffset, staff, payPeriod){
    let allowanceRatio = 50
    let accuredAmountAvailable = 0
    let limitAmount = 0
    let amountAvailable = 0

    let accuredAmount = 0
    let totalDeductionAmount = 0
    
    let company = await CompanyModel.findOne({_id: staff.company_id})
    if(company && staff.xero_salary_earnings_rates != null && staff.xero_salary_earnings_rates.length > 0){
        let endDate = new Date();// Only calculate the balance from the start of pay period to today
        endDate.setUTCHours(23, 59, 59, 0)
        const timesheets = await astuteService.getTimesheetsByPeriod(staff.system_user_id, new Date(payPeriod.start_date).toISOString().replace(/\..+/, ''), endDate.toISOString().replace(/\..+/, ''))
        
        for(let j = 0; j < timesheets.length; j++){
            const ts = timesheets[j]
            let position = staff.xero_salary_earnings_rates.findIndex(x => x.system_user_id == ts.employeeId);
            if(position > -1){
                const earningRate = staff.xero_salary_earnings_rates[position]
                let hourlyRate = earningRate.rate
                if(staff.paycondition_aid && ["3", "4", "5"].includes(staff.paycondition_aid)){
                    hourlyRate = hourlyRate/8
                }
                if(ts.CashDStatus == TimesheetStatus.APPROVED.value || (ts.CashDStatus == TimesheetStatus.SUBMITTED.value && company.is_system_approve_process == false)){
                    if(ts.workedHours > 0){
                        accuredAmount += ts.workedHours * hourlyRate
                    }
                }
            }
        }
    }
     
    if(payPeriod.pay_calculates != null && payPeriod.pay_calculates.pay_deductions != null){
        for(let j = 0; j < payPeriod.pay_calculates.pay_deductions.length; j++){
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

exports.addDeductionsBackToAstute = async function(req, res){
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.body.pay_period_id){
        return res.status(400).json({success: false, result: null, message: 'The field "pay period id" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD_ID"});
    }
    if(req.body.is_prevent_withdrawals == null){
        return res.status(400).json({success: false, result: null, message: 'The field "is_prevent_withdrawals" is required.', code: 400, errorCode: "REQUIRE_IS_PREVENT_WITHDRAWALS"});
    } 
    
    let company = await CompanyModel.findOne({"_id": new mongoose.Types.ObjectId(req.body.company_id)})
    let arraysEmployeesFail = new Array()
    if(company != null){
        let userId = req.user_id
        if(req.is_admin == 0){
            //Don't be admin
            let employer = await StaffModel.findOne({user_id: userId, company_id: company._id})
            if(employer == null || (employer != null && employer.is_allow_login_other_system == 0)){
                return res.status(400).json({success: false, result: null, message: 'You don\'t have permission to make this feature(Only employer).', code: 400, errorCode: "REQUIRE_PERMISSION_EMPLOYER"});
            }
        }
        
        arraysEmployeesFail = await deductionFileService.runDeductionsBackToAstute(company, new mongoose.Types.ObjectId(req.body.pay_period_id), req.body.is_prevent_withdrawals)
    }
    return res.json({success: true, result: {fail_employees_list: arraysEmployeesFail}, message: 'Create Deductions File successfully.', code: 200});
};

exports.consentTC = async function(req, res){
    if(!req.body.payroll_system_id){
        return res.status(400).json({success: false, result: null, message: 'The field payroll_system_id is required.', code: 400, errorCode: "REQUIRE_PAYROLL_SYSTEM_ID"});
    }
    if(!req.body.consent_date){
        return res.status(400).json({success: false, result: null, message: 'The field consent_date is required.', code: 400, errorCode: "REQUIRE_CONSENT_DATE"});
    }
    let token = await astuteService.getFlexHiveToken()
    if(token){
        try {
            let consentResponse = await astuteRestApiService.consentTC(token, req.body.payroll_system_id, req.body.consent_date, req.body.consented)
            return res.status(200).json({success: true, result: consentResponse, message: 'Call the Consent API successfully', code: 200}); 
        } catch(error){
            return res.status(400).json({success: false, result: null, message: 'Call the Consent API failed', code: 400}); 
        }
    }    
    return res.status(400).json({success: false, result: null, message: 'Cannot call the Consent API', code: 400});  
}

exports.getDeductionReport = async function(req, res, next) {
    if(!req.body.astuteApiKey){
        return res.status(400).json({success: false, result: null, message: 'The field "astuteApiKey" is required.'});
    }
    if(!req.body.astuteUserName){
        return res.status(400).json({success: false, result: null, message: 'The field "astuteUserName" is required.'});
    }
    if(!req.body.astuteCompanyId){
        return res.status(400).json({success: false, result: null, message: 'The field "astuteCompanyId" is required.'});
    }
    if(!req.body.payPeriodId){
        return res.status(400).json({success: false, result: null, message: 'The field "payPeriodId" is required.'});
    }
    if(req.body.page == null || !req.body.pageSize){
        return res.status(400).json({success: false, result: null, message: 'The field "page" or "pageSize" is required.'});
    }

    const company = await staffService.fetchAstuteCompany(req.body.astuteApiKey, req.body.astuteUserName, req.body.astuteCompanyId)
    if(!company){
        return res.status(400).json({success: false, result: null, message: 'No your company found'});
    }

    const payPeriodId = new mongoose.Types.ObjectId(req.body.payPeriodId)

    const currentPeriod = await PayPeriodService.getPayPeriodJoinCalculateById(payPeriodId);
    if(currentPeriod == null || currentPeriod.company_id != company.id){
        return res.status(400).json({success: false, result: null, message: 'No your pay period found'});
    }
    const payPeriodData = {
        "companyName": company.company_name,
        "startDate" : currentPeriod.start_date,
        "endDate": currentPeriod.end_date,
        "payCycleName": currentPeriod.pay_cycle.Name,
        "payCycleId": currentPeriod.pay_cycle.PayrollCalendarID,
        "reportDate": currentPeriod.write_deductions_date
    }
    const reportDeductions = await deductionFileService.getDeductionReport(payPeriodId, parseInt(req.body.page), parseInt(req.body.pageSize))

    return res.status(200).json({success: true, result: { "payPeriod": payPeriodData, deductions: reportDeductions }, message: 'Fetch the data successfully'});
}

exports.getWithdrawals = async function(req, res, next) {
    if(!req.body.astuteApiKey){
        return res.status(400).json({success: false, result: null, message: 'The field "astuteApiKey" is required.'});
    }
    if(!req.body.astuteUserName){
        return res.status(400).json({success: false, result: null, message: 'The field "astuteUserName" is required.'});
    }
    if(!req.body.astuteCompanyId){
        return res.status(400).json({success: false, result: null, message: 'The field "astuteCompanyId" is required.'});
    }
    if(!req.body.payPeriodId){
        return res.status(400).json({success: false, result: null, message: 'The field "payPeriodId" is required.'});
    }
    if(req.body.page == null || !req.body.pageSize){
        return res.status(400).json({success: false, result: null, message: 'The field "page" or "pageSize" is required.'});
    }

    const company = await staffService.fetchAstuteCompany(req.body.astuteApiKey, req.body.astuteUserName, req.body.astuteCompanyId)
    if(!company){
        return res.status(400).json({success: false, result: null, message: 'No your company found'});
    }

    const payPeriodId = new mongoose.Types.ObjectId(req.body.payPeriodId)

    const currentPeriod = await PayPeriodService.getPayPeriodJoinCalculateById(payPeriodId);
    if(currentPeriod == null || currentPeriod.company_id != company.id){
        return res.status(400).json({success: false, result: null, message: 'No your pay period found'});
    }
    const payPeriodData = {
        "companyName": company.company_name,
        "startDate" : currentPeriod.start_date,
        "endDate": currentPeriod.end_date,
        "payCycleName": currentPeriod.pay_cycle.Name,
        "payCycleId": currentPeriod.pay_cycle.PayrollCalendarID,
        "reportDate": currentPeriod.write_deductions_date
    }
    const withdrawals = await DeductionService.getAstuteWithdrawals(payPeriodId, parseInt(req.body.page), parseInt(req.body.pageSize))

    return res.status(200).json({success: true, result: { "payPeriod": payPeriodData, withdrawals: withdrawals }, message: 'Fetch the data successfully'});
}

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