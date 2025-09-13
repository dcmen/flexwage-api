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
var PayslipModel = require("../models/payslip");
var DeductionTypeModel = require("../models/xero/xero_deduction_type");
var XeroAccountModel = require("../models/xero/xero_account");
var dateFormat = require('dateformat');
var pushNotification = require("../config/pushNotification");
var request = require('request');
var querystring = require('querystring');
var builder = require('xmlbuilder');
var Enum = require('enum');
var DeductionFileModel = require("../models/deduction_file");
var DeductionFilePeriodModel = require("../models/deduction_file_period");
var DeductionFileStaffModel = require("../models/deduction_file_staff");
var UnregisteredStaffModel = require("../models/keypay/unregistered_staff");
var CommonController = require("../controllers/commonController");
var deductionFileController = require('./deductionFileController');
var AstuteController = require("./astuteTimesheetController");
var PayCalculateModel = require("../models/pay_calculate");
var bankInforModel = require("../models/bank_infor");
var SettingsModel = require("../models/setting");
var WorkingDayMark = require("../models/working_day_mark");
const { promisify } = require("util");

var TimesheetStatus = new Enum({'PENDING': 0, 'APPROVED': 1, 'ACCEPTED': 2, 'REJECTED': 3, 'REQUESTED': 4});
var StaffStatus = new Enum({'SUSPEND': 0, 'ACTIVE': 1, 'UNINVITE': 2, 'TERMINATED': 3});
var userController = require("../controllers/userController");
var fs = require('fs');
var dateFormat = require('dateformat');
var abaConverter = require('../aba/abaConverter')
var LenderLinkCompanyModel = require("../models/lender_link_company");
const path = require('path');

exports.syncDataOfAllSystemsService = async function(req, res) {
    //Inrease timeout to 2 hours
    if(req != null){
        req.setTimeout(7200000)
    }
    //Sync Xero data
    await syncXeroService(req)
    
    return res.json({success: true, result: "Synced Xero."});
}

exports.syncDataOfSystemsServiceAstuteOrOthers = async function(req, res) {
    //Inrease timeout to 2 hours
    req.setTimeout(7200000)
    
    //Sync Astute
    await AstuteController.syncDataOfAstuteServiceFunction();
    return res.json({success: true, result: "Synced Astute or Others."});
}

async function syncXeroService(req) {
    var systemObj = await SystemModel.findOne({code :"XERO"})
    if(systemObj == null){
        return
    }
    var companies = await CompanyModel.find({system_id: systemObj._id})
    await syncXeroServiceMethod(req, systemObj, companies)
}

async function syncXeroServiceMethod(req, systemObj, companies){
    for(var i =0; i < companies.length; i++){
        var companyObj = companies[i]
        //0 = Pending, 1 = Active, 2 Inactive
        if(companyObj.is_active != 1){
            continue
        }
        //Sync timesheet
        //Get new token from refresh token system_refresh_token
        if(companyObj?.system_refresh_token){
            let headers = {
                Authorization: "Basic " + Buffer.from(process.env.XERO_CLIENT_ID + ":" + process.env.XERO_CLIENT_SECRET).toString('base64'),
                "Content-Type" : "application/x-www-form-urlencoded"
            }
            let body = {
                grant_type: "refresh_token",
                refresh_token: companyObj.system_refresh_token
            }
            var formData = querystring.stringify(body);
            let urlRefreshToken = "https://identity.xero.com/connect/token";
            var refreshTokenResult = await new Promise((resolve, reject) => {
                            request({url: urlRefreshToken, method: 'POST', headers: headers, body: formData}, function (error, res, body) {
                                if (!error) {
                                    resolve(body);
                                } else {
                                    reject(error);
                                }
                            });
                    }).catch((error) => {
                        
                    });
            
            if(refreshTokenResult != null) {
                var refreshTokenJson = null
                try {
                    refreshTokenJson = JSON.parse(refreshTokenResult) 
                } catch (e) {
                    refreshTokenJson = null
                }
                
                var date = new Date();
                var firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
                var lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
                var firstDayString = dateFormat(firstDay, "yyyy,mm,dd")
                var firstDayStringCashD = dateFormat(firstDay, "yyyy-mm-dd")
                var lastDayString = dateFormat(lastDay, "yyyy,mm,dd")
                var lastDayStringCashD = dateFormat(lastDay, "yyyy-mm-dd")

                var xeroTimsheets = new Array()
                if(refreshTokenJson?.refresh_token) {
                    
                    var newAccessToken = refreshTokenJson.access_token
                    let headers = {
                        Authorization: "Bearer " + newAccessToken,
                        "Accept" : "application/json",
                        "Xero-tenant-id": companyObj.system_tenant_id
                    } 

                    let companyUpdatingData = {
                                            system_refresh_token: refreshTokenJson.refresh_token,
                                            "is_fail_system_refresh_token": false
                                            }    

                    //Sync company information
                    var urlCompanyInfo = "https://api.xero.com/api.xro/2.0/organisation" 
                    var companyInfoSystemJson = await requestXeroApi(urlCompanyInfo, headers)
                    if(companyInfoSystemJson?.Status == "OK" && companyInfoSystemJson?.Organisations?.length > 0){
                        companyInfoSystem = companyInfoSystemJson.Organisations[0]
                        //Get company address
                        let companyAddress = null
                        if(companyInfoSystem?.Addresses?.length > 0){
                            for(let i = 0; i < companyInfoSystem.Addresses.length; i++){
                                let addressItem = companyInfoSystem.Addresses[i]
                                if(addressItem?.AddressLine1 && addressItem?.Country){
                                    companyAddress = addressItem
                                    break
                                }
                            }
                        }
                        companyUpdatingData = {
                            ...companyUpdatingData,
                            company_name: companyInfoSystem?.Name || null,
                            abn: companyInfoSystem?.RegistrationNumber || null,
                            phone_company: companyInfoSystem?.Phones?.length > 0 ? '+' + (companyInfoSystem?.Phones[0]?.PhoneCountryCode || "") + (companyInfoSystem?.Phones[0]?.PhoneNumber || "") : null,
                            address: companyAddress?.AddressLine1 || null,
                            city: companyAddress?.City || null,
                            postcode: companyAddress?.PostalCode || null,
                        }
                    }      
                    //Update company info
                    await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                                                        { $set: companyUpdatingData});   

                    //Get timesheets in current month
                    var urlTimesheets = "https://api.xero.com/payroll.xro/1.0/Timesheets?where=(StartDate<=DateTime(" + firstDayString + ") AND EndDate>=DateTime(" + firstDayString + ")) OR (StartDate>=DateTime(" + firstDayString + ") AND EndDate<=DateTime(" + lastDayString + ")) OR (StartDate<=DateTime(" + lastDayString + ") AND EndDate>=DateTime(" + lastDayString + "))" 

                    //Get employee list 
                    var urlEmployeesList = "https://api.xero.com/payroll.xro/1.0/Employees" 
                    var employeesListJsonPromise = requestXeroApi(urlEmployeesList, headers)

                    //Get employee list who terminated
                    var urlEmployeesTerminatedList = "https://api.xero.com/payroll.xro/1.0/Employees?where=Status%3D%3D%22TERMINATED%22" 
                    var employeesListTerminatedJsonPromise = requestXeroApi(urlEmployeesTerminatedList, headers)

                    //Get pay items list
                    var urlPayItemList = "https://api.xero.com/payroll.xro/1.0/PayItems" 
                    var payItemListJsonPromise = requestXeroApi(urlPayItemList, headers) 
                    
                    //Sync payslip history, salary employee, earning rate, bank infor...
                    var staffsPromise = StaffModel.aggregate([
                        {$match: {  "company_id": companyObj._id
                                    // "is_allow_login_other_system" : {$ne: 1}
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

                    const [employeesListJson, 
                        employeesListTerminatedJson, 
                        payItemListJson, 
                        staffs] = await Promise.all([
                            employeesListJsonPromise,
                            employeesListTerminatedJsonPromise,
                            payItemListJsonPromise,
                            staffsPromise
                        ]);
                    date = new Date();
                    //Get history payslip to check Working status of each employee -> go to today
                    var endDateStringofPayslip = dateFormat(date, "yyyy,mm,dd")
                    //Check timesheets to check payroll type Timesheet/Salary for each employee
                    lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
                    var endDateStringOfTimeshet = dateFormat(lastDay, "yyyy,mm,dd")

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
                    var startDate = new Date(date.getFullYear(), date.getMonth(), 1)
                    startDate = startDate.addDays(-1 * weeksToCheckPayslipHistory * 7)
                    var startDateString = dateFormat(startDate, "yyyy,mm,dd")
                    
                    var hmSalaryWagePayItem = {}
                    //Only get AccountCode = 477 is fo Wages and Salaries And "EarningsType": "ORDINARYTIMEEARNINGS", "OVERTIMEEARNINGS"
                    if(payItemListJson?.PayItems?.EarningsRates){
                        for(var k = 0; k < payItemListJson.PayItems.EarningsRates.length; k++){
                            var earningRate = payItemListJson.PayItems.EarningsRates[k]
                            if(earningRate?.EarningsType == "ORDINARYTIMEEARNINGS" || earningRate?.EarningsType == "OVERTIMEEARNINGS"){//earningRate.AccountCode == 477 && (
                                earningRate.AccountCode = 477// default
                                hmSalaryWagePayItem[earningRate.EarningsRateID] = earningRate
                            }
                        }
                    }
                    
                    await sleep(2000);
                    var hmEmployeeDetectionData = {}
                    if(employeesListJson?.Employees){
                        var curTime = new Date().getTime()
                        for(var m = 0; m < employeesListJson.Employees.length; m++){
                            var employeeItem = employeesListJson.Employees[m]
                            //Need update time for terminationDate and startDate to template
                            if(employeeItem?.StartDate){
                                var startDateEmployeeString = employeeItem.StartDate.replace("/Date(", '').replace(")/", '')
                                if(startDateEmployeeString.indexOf("+") > -1) {
                                    employeeItem.StartDateTimestamp = Number(startDateEmployeeString.substring(0, startDateEmployeeString.indexOf("+")))
                                } else {
                                    employeeItem.StartDateTimestamp = Number(startDateEmployeeString)
                                }
                            }
                            if(employeeItem?.TerminationDate){
                                var terminationDateString = employeeItem.TerminationDate.replace("/Date(", '').replace(")/", '')
                                if(terminationDateString.indexOf("+") > -1) {
                                    employeeItem.TerminationDateTimestamp = Number(terminationDateString.substring(0, terminationDateString.indexOf("+")))
                                } else {
                                    employeeItem.TerminationDateTimestamp = Number(terminationDateString)
                                }
                            }
                            //Save earning rate for each employee
                            //Get employee detail 

                            var urlEmployeesDetail = "https://api.xero.com/payroll.xro/1.0/Employees/" + employeeItem.EmployeeID 
                            var employeesDetailJson = await requestXeroApi(urlEmployeesDetail, headers)
                            if(employeesDetailJson?.Employees?.length > 0){
                                var employeeDetail = employeesDetailJson.Employees[0]
                                var arrSalaryEarningsRate = new Array()
                                if(employeeDetail?.PayTemplate?.EarningsLines?.length > 0){
                                    for(var k = 0; k < employeeDetail.PayTemplate.EarningsLines.length; k++){
                                        var earningsLine = employeeDetail.PayTemplate.EarningsLines[k]
                                        if((earningsLine?.CalculationType == "ANNUALSALARY" || earningsLine?.CalculationType == "ENTEREARNINGSRATE") && hmSalaryWagePayItem.hasOwnProperty(earningsLine?.EarningsRateID)){
                                            var earningsRate = hmSalaryWagePayItem[earningsLine?.EarningsRateID]
                                            var salaryEarningsRate = {}
                                            salaryEarningsRate.earnings_rate_id = earningsRate?.EarningsRateID || null
                                            salaryEarningsRate.name = earningsRate?.Name || null
                                            salaryEarningsRate.account_code = earningsRate?.AccountCode || null
                                            salaryEarningsRate.earnings_type = earningsRate?.EarningsType || null
                                            salaryEarningsRate.calculation_type = earningsLine?.CalculationType || null
                                            //ANNUALSALARY
                                            salaryEarningsRate.annual_salary = earningsLine?.AnnualSalary || null
                                            salaryEarningsRate.number_of_units_per_week = earningsLine?.NumberOfUnitsPerWeek || null
                                            //ENTEREARNINGSRATE
                                            salaryEarningsRate.rate_per_unit = earningsLine?.RatePerUnit || null
                                            salaryEarningsRate.normal_number_of_units = earningsLine?.NormalNumberOfUnits || null
                                            arrSalaryEarningsRate.push(salaryEarningsRate)
                                        }
                                    }
                                }
                                if(hmEmployeeDetectionData.hasOwnProperty(employeeDetail?.EmployeeID)){
                                    hmEmployeeDetectionData[employeeDetail?.EmployeeID].xero_salary_earnings_rates = arrSalaryEarningsRate
                                } else {
                                    var xeroSalaryPayrunPayslip = {}
                                    xeroSalaryPayrunPayslip.employee_system_id = employeeDetail?.EmployeeID || null
                                    xeroSalaryPayrunPayslip.xero_salary_earnings_rates = arrSalaryEarningsRate
                                    hmEmployeeDetectionData[employeeDetail.EmployeeID] = xeroSalaryPayrunPayslip
                                }

                                //save bank infors
                                employeeItem.BankAccounts = employeeDetail?.BankAccounts || null

                                //Save address infor
                                employeeItem.HomeAddress = employeeDetail?.HomeAddress || null
                            }
                    
                            var sub = new Date().getTime() - curTime;
                            //KeyPay API limit 4 requests/1s
                            if(sub < 1050){
                                await sleep(1050 - sub);
                            }
                            curTime = new Date().getTime()
                        }
                    }

                    //Terminate employee who is terminated from xero
                    if(employeesListTerminatedJson?.Employees?.length > 0){
                        for(var m = 0; m < employeesListTerminatedJson.Employees.length; m++){
                            var suburb = null;
                            if(employeesListTerminatedJson?.Employees[m]?.HomeAddress){
                                suburb = employeesListTerminatedJson.Employees[m].HomeAddress.Region 
                            }
                            //Only for employee
                            const updateStaff = StaffModel.updateMany({system_employee_id: employeesListTerminatedJson.Employees[m].EmployeeID, company_id: companyObj._id, is_allow_login_other_system: 0}, 
                                    { $set: {
                                        is_active: StaffStatus.TERMINATED.value,
                                        suburb: suburb
                                    }});

                            //remove form staff tmp
                            const updateUnregisteredStaff = UnregisteredStaffModel.deleteMany({system_employee_id: employeesListTerminatedJson.Employees[m].EmployeeID, company_id: companyObj._id});
                            await Promise.all([updateStaff, updateUnregisteredStaff]);
                        }
                    }
                    
                    //Check payslips history
                    var arrayPayslipHistoryList = new Array()
                    //get payrun xero
                    var urlPayrunList = "https://api.xero.com/payroll.xro/1.0/PayRuns?where=(PayRunPeriodStartDate<=DateTime(" + startDateString + ") AND PayRunPeriodEndDate>=DateTime(" + startDateString + ")) OR (PayRunPeriodStartDate>=DateTime(" + startDateString + ") AND PayRunPeriodEndDate<=DateTime(" + endDateStringofPayslip + ")) OR (PayRunPeriodStartDate<=DateTime(" + endDateStringofPayslip + ") AND PayRunPeriodEndDate>=DateTime(" + endDateStringofPayslip + "))"
                    var payrunListJsonPromise = requestXeroApi(urlPayrunList, headers);
                    //get timesheet xero
                    var urlTimesheetList = "https://api.xero.com/payroll.xro/1.0/Timesheets?where=(StartDate<=DateTime(" + startDateString + ") AND EndDate>=DateTime(" + startDateString + ")) OR (StartDate>=DateTime(" + startDateString + ") AND EndDate<=DateTime(" + endDateStringOfTimeshet + ")) OR (StartDate<=DateTime(" + endDateStringOfTimeshet + ") AND EndDate>=DateTime(" + endDateStringOfTimeshet + "))"
                    var timesheetListJsonPromise = requestXeroApi(urlTimesheetList, headers);
                    //get payroll calendar xero
                    var urlPayrollCalendar = "https://api.xero.com/payroll.xro/1.0/PayrollCalendars"
                    var payrollCalendarJsonPromise = requestXeroApi(urlPayrollCalendar, headers);
                    //call api parallel
                    const [payrunListJson, 
                        timesheetListJson, 
                        payrollCalendarJson] = await Promise.all([
                            payrunListJsonPromise,
                            timesheetListJsonPromise,
                            payrollCalendarJsonPromise
                        ])
                    await sleep(2000);
                    //check payrun 
                    if(payrunListJson?.PayRuns?.length > 0){
                        await sleep(1000);
                        var curTime = new Date().getTime()
                        for(var m = 0; m < payrunListJson.PayRuns.length; m++){
                            var payrunObj = payrunListJson.PayRuns[m]
                            //Get Payrun Detail
                            var urlPayrunDetail = "https://api.xero.com/payroll.xro/1.0/PayRuns/" + payrunObj.PayRunID
                            var payrunDetailJson = await requestXeroApi(urlPayrunDetail, headers)
                            if(payrunDetailJson?.PayRuns?.length > 0){
                                var payslipIds = Array()
                                for(var l = 0; l < payrunDetailJson.PayRuns.length; l++){
                                    var payrun = payrunDetailJson.PayRuns[l]
                                    if(payrun?.Payslips?.length > 0){
                                        for(var n = 0; n < payrun.Payslips.length; n++){
                                            var payslip = payrun.Payslips[n]
                                            //Check payslip history
                                            if(payslip.NetPay > 0){
                                                if(hmStartDayPayslipHistoryOfEmployees.hasOwnProperty(payslip.EmployeeID)){
                                                    var endDateTimestampString = payrunObj.PayRunPeriodEndDate.replace("/Date(", '').replace(")/", '').replace("+0000", '')
                                                    //Only check paysplips which have startdate in range of empployee
                                                    if(endDateTimestampString != null && hmStartDayPayslipHistoryOfEmployees[payslip.EmployeeID] < Number(endDateTimestampString) && hmEmployeeDetectionData.hasOwnProperty(payslip.EmployeeID)){
                                                        //Have payslip history and allow withdraw money on CashD
                                                        hmEmployeeDetectionData[payslip.EmployeeID].is_payslip_history = 1
                                                    }
                                                }
                                            }

                                            //Add to array to save payslip history to server
                                            payslip.PayRunID = payrunObj?.PayRunID || null
                                            payslip.PayrollCalendarID = payrunObj?.PayrollCalendarID || null
                                            var startTimeString = payrunObj.PayRunPeriodStartDate.replace("/Date(", '').replace(")/", '')
                                            if(startTimeString.indexOf("+") > -1) {
                                                payslip.PayRunPeriodStartDateTimestamp = Number(startTimeString.substring(0, startTimeString.indexOf("+")))
                                            } else {
                                                payslip.PayRunPeriodStartDateTimestamp = Number(startTimeString)
                                            }
                                            var endTimeString = payrunObj.PayRunPeriodEndDate.replace("/Date(", '').replace(")/", '')
                                            if(endTimeString.indexOf("+") > -1) {
                                                payslip.PayRunPeriodEndDateTimestamp = Number(endTimeString.substring(0, endTimeString.indexOf("+")))
                                            } else {
                                                payslip.PayRunPeriodEndDateTimestamp = Number(endTimeString)
                                            }
                                            arrayPayslipHistoryList.push(payslip)

                                            //Add payslip to database
                                            if(hmStartDayPayslipHistoryOfEmployees.hasOwnProperty(payslip.EmployeeID)){
                                                var payslipObject = await PayslipModel.findOne({company_id: companyObj._id, system_employee_id: payslip.EmployeeID, system_pay_run_id: payrunObj.PayRunID, payslip_id: payslip.PayslipID});
                                                if(payslipObject == null){
                                                    var pl = new PayslipModel();
                                                    pl.payslip_id = payslip?.PayslipID || null;
                                                    pl.company_id = companyObj._id;
                                                    pl.system_employee_id = payslip?.EmployeeID || null;
                                                    pl.net_earning = payslip?.NetPay || null;
                                                    pl.gross_earnings = payslip?.Wages || null;
                                                    pl.system_pay_run_id = payrunObj?.PayRunID || null;
                                                    pl.system_pay_schedule_id = payrunObj?.PayrollCalendarID || null;
                                                    payslipObject = await pl.save()
                                                } else {
                                                    await PayslipModel.findOneAndUpdate({"_id": payslipObject._id}, 
                                                    { $set: {
                                                        net_earning : payslip?.NetPay || null,
                                                        gross_earnings: payslip?.Wages || null,
                                                        system_pay_schedule_id : payrunObj?.PayrollCalendarID || null,
                                                        modified_at: new Date()
                                                    }});
                                                }
                                                payslipIds.push(payslipObject._id)
                                            }
                                        }
                                    }
                                }
                                //Remove other payslips
                                await PayslipModel.deleteMany({company_id: companyObj._id, system_pay_run_id: payrunObj.PayRunID, _id: {$nin: payslipIds}})
                            }
                            var sub = new Date().getTime() - curTime;
                            //KeyPay API limit 4 requests/1s
                            if(sub < 1050){
                                await sleep(1050 - sub);
                            }
                            curTime = new Date().getTime()
                        } 
                    }
                    
                    //Check timesheet to get Salary or Timesheet TYPE
                    if(timesheetListJson?.Timesheets?.length > 0){
                        for(var m = 0; m < timesheetListJson.Timesheets.length; m++){
                            var item = timesheetListJson.Timesheets[m]
                            if(hmStartDayPayslipHistoryOfEmployees.hasOwnProperty(item?.EmployeeID)){
                                var endDateTimestampString = item.EndDate.replace("/Date(", '').replace(")/", '').replace("+0000", '')
                                //Only check paysplips which have startdate in range of empployee
                                if(endDateTimestampString != null && hmStartDayPayslipHistoryOfEmployees[item.EmployeeID] < Number(endDateTimestampString) && hmEmployeeDetectionData.hasOwnProperty(item.EmployeeID)){
                                    //Have timesheet, so TYPE = 2
                                    hmEmployeeDetectionData[item.EmployeeID].salary_wag = 2
                                }
                            }
                        }
                    }
                    //Get Payroll Calendar
                    if(payrollCalendarJson?.PayrollCalendars?.length > 0){
                        for(var m = 0; m < payrollCalendarJson.PayrollCalendars.length; m++){
                            var item = payrollCalendarJson.PayrollCalendars[m]
                            var startDateStringCalendar = item.StartDate.replace("/Date(", '').replace(")/", '')
                            if(startDateStringCalendar.indexOf("+") > -1) {
                                item.StartDateTimestamp = Number(startDateStringCalendar.substring(0, startDateStringCalendar.indexOf("+")))
                            } else {
                                item.StartDateTimestamp = Number(startDateStringCalendar)
                            }
                        }
                    }
                    // Sync data
                    var salaryPayrunPayslips = new Array()
                    Object.keys(hmEmployeeDetectionData).forEach(key => {
                        salaryPayrunPayslips.push(hmEmployeeDetectionData[key]) 
                    })

                    var employeesList = new Array()
                    if(employeesListJson?.Employees){
                        employeesList = employeesListJson.Employees
                    }
                    var deductionTypes = new Array()
                    if(payItemListJson?.PayItems?.DeductionTypes){
                        deductionTypes = payItemListJson.PayItems.DeductionTypes
                    }

                    if(payrollCalendarJson != null){
                        await syncXeroSalaryPayRunPayslipHistoryFunction(companyObj._id, salaryPayrunPayslips, payrollCalendarJson.PayrollCalendars, arrayPayslipHistoryList, employeesList, deductionTypes)
                        console.log("Sync OK");
                    } else {
                        console.log("Fail: 429 Too Many Requests");
                    }

                    //Sync all timesheets
                    var timesheetsJson = await requestXeroApi(urlTimesheets, headers)
                    if(timesheetsJson?.Timesheets){
                        for(var k = 0; k < timesheetsJson.Timesheets.length; k++){
                            var timesheet = timesheetsJson.Timesheets[k]
                            var employee = getStaffById(timesheet.EmployeeID, employeesListJson.Employees)
                            if(employee != null){
                                timesheet.Employee = employee
                                timesheet.StartDateTimestamp = timesheet.StartDate.replace("/Date(", '').replace(")/", '')
                                timesheet.EndDateTimestamp = timesheet.EndDate.replace("/Date(", '').replace(")/", '')
                                for(var m = 0; m < timesheet.TimesheetLines.length; m++){
                                    timesheet.TimesheetLines[m].EarningsRate = getEarningRateById(timesheet.TimesheetLines[m].EarningsRateID, payItemListJson.PayItems.EarningsRates)
                                }
                                xeroTimsheets.push(timesheet)
                            }
                        }
                    }
                    //Start to sync data
                    const syncXeroTimesheets = syncXeroTimesheetsFunction(xeroTimsheets, companyObj._id, firstDayStringCashD, lastDayStringCashD)

                    //Sync Xero Account
                    var urlAccountsList = "https://api.xero.com/api.xro/2.0/Accounts" 
                    var accountJson = await requestXeroApi(urlAccountsList, headers)
                    const syncXeroAccounts = syncXeroAccountsFunction(accountJson, companyObj._id)

                    const findAndUpdateCompany = CompanyModel.findOneAndUpdate({"_id": companyObj._id}, {$set: {last_synced: new Date()}});

                    await Promise.all([syncXeroTimesheets, syncXeroAccounts, findAndUpdateCompany])
                } else {
                    //Send mail to request Refresh Token
                    // await sendMailRequestNewToken(companyObj._id, companyObj.company_name, companyObj.system_company_id, companyObj.system_tenant_id, companyObj.limit_mail_refresh_token, companyObj.last_time_mail_refresh_token)
                    await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                        { $set: {
                            "is_fail_system_refresh_token": true
                        }});
                    if(companies != null && companies.length == 1){
                        return false
                    }
                }
            } else {
                //Send mail to request Refresh Token
                // await sendMailRequestNewToken(companyObj._id, companyObj.company_name, companyObj.system_company_id, companyObj.system_tenant_id, companyObj.limit_mail_refresh_token, companyObj.last_time_mail_refresh_token)
                await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                    { $set: {
                        "is_fail_system_refresh_token": true
                    }});
                if(companies != null && companies.length == 1){
                    return false
                }
            }
        } else {
            //Send mail to request Refresh Token
            // await sendMailRequestNewToken(companyObj._id, companyObj.company_name, companyObj.system_company_id, companyObj.system_tenant_id, companyObj.limit_mail_refresh_token, companyObj.last_time_mail_refresh_token)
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
module.exports.syncXeroServiceMethod = syncXeroServiceMethod;

function sleep(ms) {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
}

async function sendMailRequestNewToken(companyId, companyName, systemCompnayId, systemTenantId, limitMailRefreshToken, lastTimeMailRefreshToken){
    
    //update time & limit
    await CompanyModel.findOneAndUpdate({"_id": companyId}, 
    { $set: {
        "is_fail_system_refresh_token": true
    }});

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
    if(limit == 0){ //limit <= 3 && diffTime > 2*24*60*60*1000
        var staffs = await StaffModel.aggregate([
            {$match: {  "company_id": companyId,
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
                    var body = 'Dear '+'<strong>'+fullname+'</strong>' + ',' +'<hr>'+
                                'We have lost connection to <strong>' + companyName + '</strong> company on your XERO system and cannot sync your data to CashD. Please access the link bellow to login your XERO account and link CashD again. <br>'+
                                '<a href="' + url + '">' + url + '</a> <br>' +
                                'Note: Your login will be secured by XERO system, we will not store your credential.' + 
                                '<hr>'+
                                'Thanks and Regards.<br><br>' + 
                                'The CashD Support Team.<br><br>' + 
                                'This email and any attachment is confidential. If you are not the intended recipient, please delete this message. CashD Pty Ltd does not guarantee the integrity of any emails or attachments. For important disclosures and information about the incorporation and regulated status of CashD Pty Ltd please see: https://cashd.com.au/terms-conditions.'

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

function getStaffById(employeeId, employeesList){
    if(employeeId != null && employeesList != null){
        for(var i = 0; i < employeesList.length; i++){
            if(employeeId == employeesList[i].EmployeeID){
                return employeesList[i]
            }
        }
    } 
    return null
}

function getEarningRateById(earningRateId, earningRatesList){
    if(earningRateId != null && earningRatesList != null){
        for(var i = 0; i < earningRatesList.length; i++){
            if(earningRateId == earningRatesList[i].EarningsRateID){
                return earningRatesList[i]
            }
        }
    } 
    return null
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

exports.syncXeroTimesheets = async function(req, res) {
    
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.body.timesheets){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheets arrays" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_ARRAYS"});
    }
    if(!req.body.start_date){
        return res.status(400).json({success: false, result: null, message: 'The field "start_date" is required.', code: 400, errorCode: "REQUIRE_START_DATE_STRING"});
    }
    if(!req.body.end_date){
        return res.status(400).json({success: false, result: null, message: 'The field "end_date" is required.', code: 400, errorCode: "REQUIRE_END_DATE_STRING"});
    }
    
    await syncXeroTimesheetsFunction(req.body.timesheets, new mongoose.Types.ObjectId(req.body.company_id), req.body.start_date, req.body.end_date)
    
    return res.json({success: true, result: [], message: 'Sync successfully', code: 200});
};

async function syncXeroTimesheetsFunction(timesheets, companyId, startDate, endDate, systemEmployeeId = null){
    
    if(timesheets.length > 0){
        for(var i = timesheets.length-1; i >= 0; i--) {
            var timesheet = timesheets[i];
            if(!timesheet.Employee || !timesheet.StartDateTimestamp || !timesheet.EndDateTimestamp){
                timesheets.splice(i,1);
                continue;
            }
            var isValidChild = true;
            if(timesheet?.TimesheetLines?.length > 0){
                for(var j = 0; j < timesheet.TimesheetLines.length; j++) {
                    var timesheetLine = timesheet.TimesheetLines[j];
                    if(!timesheetLine.EarningsRate){
                        isValidChild = false;
                        break;
                    } 
                }
            }
            if(!isValidChild){
                timesheets.splice(i,1);
                continue;
            }
        }
    }
    
    var startDate = new Date(startDate);
    var endDate = new Date(endDate);

    var timesheetExistedOfPeriodConditions = {
        company_id : companyId,
        $or : [
            {
                StartDateTimestamp: { $lte: startDate.getTime()},
                EndDateTimestamp: { $gte: startDate.getTime()}
            },
            {
                StartDateTimestamp: { $gte: startDate.getTime()},
                EndDateTimestamp: { $lte: endDate.getTime()}
            },
            {
                StartDateTimestamp: { $lte: endDate.getTime()},
                EndDateTimestamp: { $gte: endDate.getTime()}
            }
        ]
    }
    if(systemEmployeeId != null){
        //Only sync one employee
        timesheetExistedOfPeriodConditions = {...timesheetExistedOfPeriodConditions, EmployeeID: systemEmployeeId}
    }
    var timesheetExistedOfPeriod = await XeroTimesheetModel.find(timesheetExistedOfPeriodConditions);
    var timesheetIdsToNeedRemove = []
    for(var i = 0; i < timesheetExistedOfPeriod.length; i++) {
        var isExisted = false
        for(var j = 0; j < timesheets.length; j++) {
            if(timesheetExistedOfPeriod[i].TimesheetID == timesheets[j].TimesheetID){
                isExisted = true;
                break;
            }
        }
        if(!isExisted){
            timesheetIdsToNeedRemove.push(timesheetExistedOfPeriod[i]._id)
        }
    } 

    if(timesheetIdsToNeedRemove.length > 0){
        await XeroTimesheetModel.deleteMany({_id: {$in: timesheetIdsToNeedRemove}})
    }

    for(var i = 0; i < timesheets.length; i++) {
        var timesheet = timesheets[i];
        var conditionTimesheet = {
            "TimesheetID": timesheet.TimesheetID
        }
        var getTimesheetExisted = XeroTimesheetModel.findOne(conditionTimesheet);   
        
        //Get pay period of Timesheet if have
        var firstDayString = dateFormat(new Date(parseInt(timesheet.StartDateTimestamp)), "yyyy-mm-dd")
        var lastDayString = dateFormat(new Date(parseInt(timesheet.EndDateTimestamp)), "yyyy-mm-dd")
        
        var conditionPeriod = {
            "company_id": companyId,
            "start_date":  firstDayString,
            "end_date":  lastDayString
        }                          
        var getPayPeriod = PayPeriod.findOne(conditionPeriod);

        let [timesheetExisted, payPeriod] = await Promise.all([getTimesheetExisted, getPayPeriod])
        var payperiodId = null
        if(payPeriod != null){
            payperiodId = payPeriod._id
        }
        if(timesheetExisted == null){
            // Create array for status(Pending =0, Approve = 1)
            var timesheetLineStatus = Array();
            if(timesheet?.TimesheetLines?.length > 0) {
                var firstLine = timesheet.TimesheetLines[0];
                for(var k = 0; k < firstLine.NumberOfUnits.length; k++){
                    timesheetLineStatus.push(0)
                }
            } else {
                if(timesheet?.StartDateTimestamp.length > 0 && timesheet?.EndDateTimestamp.length > 0){
                    const  start = Number(timesheet.StartDateTimestamp);
                    const  end = Number(timesheet.EndDateTimestamp);
                    var distance = (end - start)/(24*60*60*1000);
                    for(var k = 0; k < distance+1; k++){
                        timesheetLineStatus.push(0)
                    }
                }
            }
            var xeroTimesheet = new XeroTimesheetModel();
            xeroTimesheet.TimesheetID = timesheet.TimesheetID;
            xeroTimesheet.EmployeeID = timesheet.EmployeeID;
            xeroTimesheet.Employee = timesheet.Employee;
            xeroTimesheet.StartDate = timesheet.StartDate;
            xeroTimesheet.StartDateTimestamp = timesheet.StartDateTimestamp;
            xeroTimesheet.EndDate = timesheet.EndDate;
            xeroTimesheet.EndDateTimestamp = timesheet.EndDateTimestamp;
            xeroTimesheet.Status = timesheet.Status;
            xeroTimesheet.Hours = timesheet.Hours;
            xeroTimesheet.TimesheetLines = timesheet.TimesheetLines;
            xeroTimesheet.TimesheetLineStatus = timesheetLineStatus;
            xeroTimesheet.UpdatedDateUTC = timesheet.UpdatedDateUTC;
            xeroTimesheet.company_id = companyId;
            xeroTimesheet.pay_period_id = payperiodId;
            timesheetExisted = await xeroTimesheet.save()
        } else {
            await XeroTimesheetModel.findOneAndUpdate({"_id": timesheetExisted._id}, 
                { $set: {
                    TimesheetID: timesheet.TimesheetID,
                    EmployeeID: timesheet.EmployeeID,
                    Employee: timesheet.Employee,
                    StartDate: timesheet.StartDate,
                    StartDateTimestamp: timesheet.StartDateTimestamp,
                    EndDate: timesheet.EndDate,
                    EndDateTimestamp: timesheet.EndDateTimestamp,
                    Status: timesheet.Status,
                    Hours: timesheet.Hours,
                    TimesheetLines: timesheet.TimesheetLines,
                    UpdatedDateUTC: timesheet.UpdatedDateUTC,
                    company_id : companyId,
                    pay_period_id : payperiodId
                }});
        }
    }
}

async function syncXeroAccountsFunction(accountJson, companyId){
    var accounts = []
    if(accountJson != null && accountJson.Status == "OK"){
        accounts = accountJson.Accounts
    } else {
        return
    }

    var localAccounts = await XeroAccountModel.find({company_id : companyId});
    var accountIdsToNeedRemove = []
    for(var i = 0; i < localAccounts.length; i++) {
        var isExisted = false
        for(var j = 0; j < accounts.length; j++) {
            if(localAccounts[i].AccountID == accounts[j].AccountID){
                isExisted = true;
                break;
            }
        }
        if(!isExisted){
            accountIdsToNeedRemove.push(localAccounts[i]._id)
        }
    } 

    if(accountIdsToNeedRemove.length > 0){
        await XeroAccountModel.deleteMany({_id: {$in: accountIdsToNeedRemove}})
    }

    for(var i = 0; i < accounts.length; i++) {
        var account = accounts[i];
        if(account.Type == "LIABILITY" || account.Type == "EXPENSE" || account.Type == "ASSET" || account.Type == "REVENUE"){
            var localAccount = await XeroAccountModel.findOne({company_id: companyId, AccountID: account.AccountID});   
            if(localAccount == null){
                var accountObj = new XeroAccountModel();
                accountObj.company_id = companyId;
                accountObj.AccountID = account.AccountID;
                accountObj.Code = account.Code;
                accountObj.Name = account.Name;
                accountObj.Status = account.Status;
                accountObj.Type = account.Type;
                accountObj.TaxType = account.TaxType;
                accountObj.Description = account.Description;
                accountObj.Class = account.Class;
                accountObj.EnablePaymentsToAccount = account.EnablePaymentsToAccount;
                accountObj.ShowInExpenseClaims = account.ShowInExpenseClaims;
                accountObj.HasAttachments = account.HasAttachments;
                accountObj.AddToWatchlist = account.AddToWatchlist;
                await accountObj.save()
            } else {
                await XeroAccountModel.findOneAndUpdate({"_id": localAccount._id}, 
                    { $set: {
                        AccountID: account.AccountID,
                        Code: account.Code,
                        Name: account.Name,
                        Status: account.Status,
                        Type: account.Type,
                        TaxType: account.TaxType,
                        Description: account.Description,
                        Class: account.Class,
                        EnablePaymentsToAccount: account.EnablePaymentsToAccount,
                        ShowInExpenseClaims: account.ShowInExpenseClaims,
                        HasAttachments: account.HasAttachments,
                        AddToWatchlist: account.AddToWatchlist,
                    }});
            }
        }
    }
}

exports.addDeductionsBackToXero = async function(req, res) {
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.body.xero_authorization){
        return res.status(400).json({success: false, result: null, message: 'The field "Xero Authorization" is required.', code: 400, errorCode: "REQUIRE_Xero_Authorization"});
    }
    if(!req.body.xero_tenant_id){
        return res.status(400).json({success: false, result: null, message: 'The field "Xero Tenant Id" is required.', code: 400, errorCode: "REQUIRE_Xero_Tenant_Id"});
    }
    
    let oAuth = req.body.xero_authorization;
    let tenantId = req.body.xero_tenant_id;

    let headers = {
        Authorization: oAuth,
        "Xero-tenant-id": tenantId
    }

    var arraysEmployeesFail = new Array();

    //Get Payrun period
    let urlPayrun = "https://api.xero.com/payroll.xro/1.0/PayRuns?where=PayRunStatus==Draft";
    var payrunResult = await new Promise((resolve, reject) => {
                    request({url: urlPayrun, headers: headers, Accept : "application/json"}, function (error, res, body) {
                        if (!error) {
                            resolve(body);
                        } else {
                            reject(error);
                        }
                    });
              }).catch((error) => {
                
              });      

    var company = await CompanyModel.findOne({"_id": new mongoose.Types.ObjectId(req.body.company_id)})
    var xeroDeductionTypeId = null
    if(company != null){
        if(company.deduction_type_xero_id != null){
            var deductionType = await DeductionTypeModel.findOne({_id: company.deduction_type_xero_id})
            if(deductionType != null){
                xeroDeductionTypeId = deductionType.DeductionTypeID;
            } else {
                return res.status(400).json({success: false, result: null, message: 'The field "Deduction Type" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_TYPE"});
            }
        } else {
            return res.status(400).json({success: false, result: null, message: 'The field "Deduction Type" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_TYPE"});
        }
    }
    await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, {$set: {is_write_deductions_to_xero: 1}});
    var payrunResultJson = []
    try {
        payrunResultJson = JSON.parse(payrunResult) 
    } catch (e) {
        payrunResultJson = []
    }

    //Create deduction file
    var deductionFile = new DeductionFileModel()
    deductionFile.company_id = company._id
    deductionFile.file_name = "Deduction_File_" + new Date().toISOString().replace(/T/, '_').replace(/\..+/, '') + "_GMT+00"
    deductionFile.deduction_total_amount = 0
    deductionFile.date = new Date()
    var deductionFileObj = await deductionFile.save()  
    var hmDeductionFile = {}

    if(payrunResultJson && payrunResultJson.PayRuns != null && payrunResultJson.PayRuns.length > 0){
        for(var i = 0; i < payrunResultJson.PayRuns.length; i++){
            var payrun = payrunResultJson.PayRuns[i];
            if(payrun.PayRunID != null) {
                //Get Payrun Detail, has payslips of each employees
                let url = "https://api.xero.com/payroll.xro/1.0/PayRuns/" + payrun.PayRunID;
                var payrunDetail = await new Promise((resolve, reject) => {
                                request({url: url, headers: headers, Accept : "application/json"}, function (error, res, body) {
                                    if (!error) {
                                        resolve(body);
                                    } else {
                                        reject(error);
                                    }
                                });
                        }).catch((error) => {
                            
                        });      
                        
                var payrunDetailJson = null
                try {
                    payrunDetailJson = JSON.parse(payrunDetail) 
                } catch (e) {
                    payrunDetailJson = null
                }
                if(payrunDetailJson != null && payrunDetailJson.PayRuns != null && payrunDetailJson.PayRuns.length > 0){
                    payrun = payrunDetailJson.PayRuns[0];
                    if(payrun.Payslips != null && payrun.Payslips.length > 0){
                        for(var j = 0; j < payrun.Payslips.length; j++){
                            var payslip = payrun.Payslips[j];
                            if(payslip.PayslipID != null) {
                                //Get deductions of employee in each pay period
                                var payrunStartDate = payrun.PayRunPeriodStartDate.replace("/Date(", '').replace(")/", '');
                                if(payrunStartDate.indexOf("+") > -1) {
                                    payrunStartDate = payrunStartDate.substring(0, payrunStartDate.indexOf("+"))
                                }
                                var payrunEndDate = payrun.PayRunPeriodEndDate.replace("/Date(", '').replace(")/", '');
                                if(payrunEndDate.indexOf("+") > -1) {
                                    payrunEndDate = payrunEndDate.substring(0, payrunEndDate.indexOf("+"))
                                }
                                
                                var midDayTimestamp = (parseInt(payrunStartDate) + parseInt(payrunEndDate))/2;
                                var midDay = new Date(midDayTimestamp);
                                var currentPeriods = await PayPeriod.aggregate([
                                    {$match : { "start_date":  {$lte: midDay},
                                                "end_date":  {$gte: midDay},
                                                "company_id" : new mongoose.Types.ObjectId(req.body.company_id)
                                              }
                                    },
                                    {$lookup:
                                        {
                                          from: "xero_pay_calendars",
                                          localField: 'xero_pay_calendar_id',
                                          foreignField: '_id',
                                          as: 'xero_pay_calendar'
                                        }
                                    },
                                    {$match : {"xero_pay_calendar.PayrollCalendarID": payrun.PayrollCalendarID}},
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
                                    {$match : {"staff.system_employee_id": payslip.EmployeeID}},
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
                                        //Get Payslip Detail for each employee
                                        let url = "https://api.xero.com/payroll.xro/1.0/Payslip/" + payslip.PayslipID;
                                        var payslipDetail = await new Promise((resolve, reject) => {
                                                        request({url: url, headers: headers, Accept : "application/json"}, function (error, res, body) {
                                                            if (!error) {
                                                                resolve(body);
                                                            } else {
                                                                reject(error);
                                                            }
                                                        });
                                                }).catch((error) => {
                                                    
                                                });
                                        var payslipDetailJson = JSON.parse(payslipDetail);
                                        payslip = payslipDetailJson.Payslip;
                                        
                                        var doc = builder.create('Payslips');
                                        var contain0 =  doc.ele('Payslip')
                                                    contain0.ele('PayslipID')
                                                    .txt(payslip.PayslipID) 
                                                    .up()
                                                    .ele('EmployeeID')
                                                    .txt(payslip.EmployeeID) 
                                                    .up()
                                                    var container = contain0.ele('DeductionLines')
                                                            if(payslip.DeductionLines != null && payslip.DeductionLines.length > 0){
                                                                for(var k = 0; k < payslip.DeductionLines.length; k++){
                                                                    container.ele('DeductionLine')
                                                                        .ele('DeductionTypeID')
                                                                        .txt(payslip.DeductionLines[k].DeductionTypeID) 
                                                                        .up()
                                                                        .ele('CalculationType')
                                                                        .txt(payslip.DeductionLines[k].CalculationType) 
                                                                        .up()
                                                                        .ele('Amount')
                                                                        .txt(payslip.DeductionLines[k].Amount)
                                                                }
                                                            }
                                                            container.ele('DeductionLine')
                                                                        .ele('DeductionTypeID')
                                                                        .txt(xeroDeductionTypeId) 
                                                                        .up()
                                                                        .ele('CalculationType')
                                                                        .txt("FIXEDAMOUNT") 
                                                                        .up()
                                                                        .ele('Amount')
                                                                        .txt(totalAmount)       

                                        //Write ductions back to Xero
                                        headers["Content-Type"] = "application/xml";
                                        headers["Accept"] = "application/json";
                                        var newPayslip = await new Promise((resolve, reject) => {
                                                        request({url: url, method: 'POST', headers: headers, body: doc.toString({ pretty: true })}, function (error, res, body) {
                                                            if (!error) {
                                                                resolve(body);
                                                            } else {
                                                                reject(error);
                                                            }
                                                        });
                                                }).catch((error) => {
                                                    
                                                });
                                                
                                        var newPayslipJson = null
                                        try {
                                            newPayslipJson = JSON.parse(newPayslip) 
                                        } catch (e) {
                                            newPayslipJson = null
                                        }
                                        if(newPayslipJson != null && newPayslipJson.Status === "OK"){
                                            //Save to deduction files
                                            var deductionFilePeriods = hmDeductionFile[currentPeriod._id]
                                            if(deductionFilePeriods == null){
                                                deductionFilePeriods = Array()
                                            }
                                            var deductionFileStaff = new DeductionFileStaffModel()
                                            deductionFileStaff.staff_id = currentPeriod.staff._id
                                            deductionFileStaff.staff_fullname = currentPeriod.staff.first_name + " " + currentPeriod.staff.last_name
                                            deductionFileStaff.deduction_amount = amount
                                            deductionFileStaff.deduction_fee = fee
                                            deductionFileStaff.deduction_total_amount = totalAmount
                                            deductionFileStaff.is_monoova_live_mode = company.is_monoova_live_mode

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

        //get employer list and push to each employer
        var employers = await StaffModel.find({company_id: new mongoose.Types.ObjectId(req.body.company_id), is_allow_login_other_system: 1}, {_id:1})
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
            var body = "Added deductions to back Xero successfully"
            await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "XERO", "", "WRITE_DEDUCTIONS", "", "", "", JSON.stringify(arraysEmployeesFail))
        } 
        
        return res.json({success: true, result: {fail_employees_list: arraysEmployeesFail} , message: 'Write deductions successfully.', code: 200});
    } else {
        await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, {$set: {is_write_deductions_to_xero: 0}});
        return res.status(400).json({success: false, result: null, message: 'You don\'t have any Payrun to write deductions!', code: 400, errorCode: "REQUIRE_DONT_HAVE_ANY_PAYRUNS"});
    }   
}

exports.addDeductionsBackToXeroOnePayPeriod = async function(req, res) {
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
    if(company != null) {
        var userId = req.user_id
        if(req.is_admin == 0){
            //Don't be admin
            var employer = await StaffModel.findOne({user_id: userId, company_id: company._id})
            if(employer == null || (employer != null && employer.is_allow_login_other_system == 0)){
                return res.status(400).json({success: false, result: null, message: 'You don\'t have permission to make this feature(Only employer).', code: 400, errorCode: "REQUIRE_PERMISSION_EMPLOYER"});
            }
        }
        return await runDeductionsBackToXeroOnePayPeriod(res, company, new mongoose.Types.ObjectId(req.body.pay_period_id), req.body.is_prevent_withdrawals)
    }
    return res.status(400).json({success: false, result: null, message: 'The field "company id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
}

async function runDeductionsBackToXeroOnePayPeriod(res, company, payPeriodId, isPreventWithdrawals, isRunByScheduler = false) {
    var arraysEmployeesFail = new Array();      
    var employers = new Array()
    var payPeriodString = ""
    if(company != null) {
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
        if(company.deduction_type_xero_id != null && company.deduction_type_xero_fee_id != null){
            var deductionType = await DeductionTypeModel.findOne({_id: company.deduction_type_xero_id})
            if(deductionType != null){
                xeroDeductionTypeId = deductionType.DeductionTypeID;
            } else {
                if(isRunByScheduler){
                    //Send mail to employers
                    if(employers.length > 0){
                        await PayPeriod.findOneAndUpdate({"_id": payPeriodId}, {$set: {is_scheduler_run_deduction: true}});
                        var subject = payPeriodString + ' URGENT: Deduction Category Type error'
                        var emails = new Array()
                        for(var s = 0; s < employers.length; s++){
                            if(emails.indexOf(employers[s].user.email) == -1){
                                emails.push(employers[s].user.email)
                                await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                            }
                        }
                        var alertNotifications = new AlertNotificationModel()
                        alertNotifications.system_code = "XERO"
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
                    return res.status(400).json({success: false, result: null, message: 'The field "Deduction Type" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_TYPE"});
                }
            }
            var deductionTypeFee = await DeductionTypeModel.findOne({_id: company.deduction_type_xero_fee_id})
            if(deductionTypeFee != null){
                xeroDeductionTypeFeeId = deductionTypeFee.DeductionTypeID;
            } else {
                if(isRunByScheduler){
                    //Send mail to employers
                    if(employers.length > 0){
                        await PayPeriod.findOneAndUpdate({"_id": payPeriodId}, {$set: {is_scheduler_run_deduction: true}});
                        var subject = payPeriodString + ' URGENT: Deduction Category Type Fee error'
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
                    return res.status(400).json({success: false, result: null, message: 'The field "Deduction Type Fee" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_TYPE"});
                }
            }
        } else {
            if(isRunByScheduler){
                //Send mail to employers
                if(employers.length > 0){
                    await PayPeriod.findOneAndUpdate({"_id": payPeriodId}, {$set: {is_scheduler_run_deduction: true}});
                    var subject = payPeriodString + ' URGENT: Deduction Category Type error'
                    var emails = new Array()
                    for(var s = 0; s < employers.length; s++){
                        if(emails.indexOf(employers[s].user.email) == -1){
                            emails.push(employers[s].user.email)
                            await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                        }
                    }
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.system_code = "XERO"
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
                return res.status(400).json({success: false, result: null, message: 'The field "Deduction Type" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_TYPE"});
            }
        }
    }

    var companyBank = await bankInforModel.findOne({"_id": company.bank_account_id})//await bankInforModel.findOne({ "is_cashd_admin": 0, "company_id": company._id})
    if(companyBank == null){
        if(isRunByScheduler){
            //Send mail to employers
            if(employers.length > 0){
                await PayPeriod.findOneAndUpdate({"_id": payPeriodId}, {$set: {is_scheduler_run_deduction: true}});
                var subject = payPeriodString + ' URGENT: Deduction File error'
                var isSuccess = false
                var emails = new Array()
                arraysEmployeesFail.push("Your company hasn't been setup \"ABA's Bank\" yet on Web Admin.")
                for(var s = 0; s < employers.length; s++){
                    if(emails.indexOf(employers[s].user.email) == -1){
                        emails.push(employers[s].user.email)
                        await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, arraysEmployeesFail)
                    }
                }
                var alertNotifications = new AlertNotificationModel()
                alertNotifications.system_code = "XERO"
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
            return res.status(400).json({success: false, result: null, message: 'Your company hasn\'t been setup \"ABA\'s Bank\" yet!', code: 400, errorCode: "REQUIRE_SETUP_ABA_BANK"});
        }
    }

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

    var lenderOfCompany = null                
    if(lendeLinks.length > 0){
        lenderOfCompany = lendeLinks[0].lender
    }    

    var automatcherBSBLender = null
    var automatcherAccountNumberLender = null
    if(lenderOfCompany != null){
        var setting = await SettingsModel.findOne({})
        if(company.is_monoova_live_mode == true){
            if(lenderOfCompany.live_receivables_account_number != null){
                if(setting != null){
                    automatcherBSBLender = await CommonController.decryption(setting.encryption_key, lenderOfCompany.live_receivables_account_bsb)
                    automatcherAccountNumberLender = await CommonController.decryption(setting.encryption_key, lenderOfCompany.live_receivables_account_number)
                }
            }
        } else {
            if(lenderOfCompany.test_receivables_account_number != null){
                if(setting != null){
                    automatcherBSBLender = await CommonController.decryption(setting.encryption_key, lenderOfCompany.test_receivables_account_bsb)
                    automatcherAccountNumberLender = await CommonController.decryption(setting.encryption_key, lenderOfCompany.test_receivables_account_number)
                }
            }
        }
    }   
    
    if(automatcherBSBLender == null || automatcherAccountNumberLender == null){
        return res.status(400).json({success: false, result: null, message: 'Lender is missing automatcher account.', code: 112, errorCode: "DEDUCTION_REQUIRE_AUTOMATCHER_LENDER"});
    }

    var newAccessToken = null
    if(company.system_refresh_token != null){
        let headers = {
            Authorization: "Basic " + Buffer.from(process.env.XERO_CLIENT_ID + ":" + process.env.XERO_CLIENT_SECRET).toString('base64'),
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let body = {
            grant_type: "refresh_token",
            refresh_token: company.system_refresh_token
        }
        var formData = querystring.stringify(body);
        let urlRefreshToken = "https://identity.xero.com/connect/token";
        var refreshTokenResult = await new Promise((resolve, reject) => {
                        request({url: urlRefreshToken, method: 'POST', headers: headers, body: formData}, function (error, res, body) {
                            if (!error) {
                                resolve(body);
                            } else {
                                reject(error);
                            }
                        });
                }).catch((error) => {
                    
                });
        
        if(refreshTokenResult != null) {
            var refreshTokenJson = null
            try {
                refreshTokenJson = JSON.parse(refreshTokenResult) 
            } catch (e) {
                refreshTokenJson = null
            }            
            if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
                //Update new refresh token for company
                await CompanyModel.findOneAndUpdate({"_id": company._id}, 
                { $set: {
                        system_refresh_token: refreshTokenJson.refresh_token
                    }});

                newAccessToken = refreshTokenJson.access_token
            } else {
                if(isRunByScheduler){
                    return
                } else {
                    return res.status(400).json({success: false, result: null, message: 'The field "Refresh Token of Payroll System" is expired.', code: 400, errorCode: "REQUIRE_REFRESH_TOKEN_PAYROLL_EXPIRED"});
                }
            }
        } else {
            if(isRunByScheduler){
                return
            } else {
                return res.status(400).json({success: false, result: null, message: 'The field "Refresh Token of Payroll System" is expired.', code: 400, errorCode: "REQUIRE_REFRESH_TOKEN_PAYROLL_EXPIRED"});
            }
        }
    }

    let oAuth = "Bearer " + newAccessToken;
    let tenantId = company.system_tenant_id;

    let headers = {
        Authorization: oAuth,
        "Xero-tenant-id": tenantId
    }

    //await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, {$set: {is_write_deductions_to_xero: 1}});
    
    //Get Period pay
    var payPeriods = await PayPeriod.aggregate([
        {
            $match : { "_id": payPeriodId}
        },
        {$lookup:
            {
            from: "xero_pay_calendars",
            localField: 'xero_pay_calendar_id',
            foreignField: '_id',
            as: 'xero_pay_calendar'
            }
        },
        {$unwind : "$xero_pay_calendar"}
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

    var midDate = new Date((new Date(currentPeriod.start_date).getTime() + new Date(currentPeriod.end_date).getTime())/2)
    //Get Payrun period
    var month = midDate.getUTCMonth() + 1;
    var day = midDate.getUTCDate();
    var year = midDate.getUTCFullYear();

    let urlPayrun = "https://api.xero.com/payroll.xro/1.0/PayRuns?where=PayRunStatus=\"Draft\" AND PayrollCalendarID=GUID(\"" + currentPeriod.xero_pay_calendar.PayrollCalendarID + "\") AND PayRunPeriodStartDate<=DateTime("+ year +","+ month +","+ day +") AND PayRunPeriodEndDate>=DateTime("+ year +","+ month +","+ day +")";
    var payrunResult = await new Promise((resolve, reject) => {
                    request({url: urlPayrun, headers: headers, Accept : "application/json"}, function (error, res, body) {
                        if (!error) {
                            resolve(body);
                        } else {
                            reject(error);
                        }
                    });
              }).catch((error) => {
                
              });
    
    var payrunResultJson = []
    try {
        payrunResultJson = JSON.parse(payrunResult) 
    } catch (e) {
        payrunResultJson = []
    }

    if(payrunResultJson && payrunResultJson.PayRuns != null && payrunResultJson.PayRuns.length > 0){
        var deductionFilePeriod = new DeductionFilePeriodModel()
        deductionFilePeriod.pay_period_id = currentPeriod._id
        deductionFilePeriod.deduction_total_amount = 0
        deductionFilePeriod.created_date = new Date()
        deductionFilePeriod = await deductionFilePeriod.save()

        var deductionTotalAmount = 0
        var isDeductionWrite = false
        for(var i = 0; i < payrunResultJson.PayRuns.length; i++){
            var payrun = payrunResultJson.PayRuns[i];
            if(payrun.PayRunID != null) {
                //Get Payrun Detail, has payslips of each employees
                let url = "https://api.xero.com/payroll.xro/1.0/PayRuns/" + payrun.PayRunID;
                var payrunDetail = await new Promise((resolve, reject) => {
                                request({url: url, headers: headers, Accept : "application/json"}, function (error, res, body) {
                                    if (!error) {
                                        resolve(body);
                                    } else {
                                        reject(error);
                                    }
                                });
                        }).catch((error) => {
                            
                        });      
                        
                var payrunDetailJson = null
                try {
                    payrunDetailJson = JSON.parse(payrunDetail) 
                } catch (e) {
                    payrunDetailJson = null
                } 
                if(payrunDetailJson != null && payrunDetailJson.PayRuns != null && payrunDetailJson.PayRuns.length > 0){
                    payrun = payrunDetailJson.PayRuns[0];
                    if(payrun.Payslips != null && payrun.Payslips.length > 0){
                        for(var j = 0; j < payrun.Payslips.length; j++){
                            var payslip = payrun.Payslips[j];
                            if(payslip.PayslipID != null) {
                                var staff = await StaffModel.findOne({company_id: company._id, system_employee_id: payslip.EmployeeID})
                                if(staff != null){
                                    var payDeductions = await PayDeduction.aggregate([
                                        {$match : { "is_monoova_live_mode" : company.is_monoova_live_mode}},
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
                                                    "staff_id": staff._id
                                                  }}         
                                      ]);
                                    
                                    //Get total amount
                                    var totalAmount = 0;
                                    var amount = 0;
                                    var fee = 0;
                                    for(var m = 0; m < payDeductions.length; m++){
                                        totalAmount += payDeductions[m].deduction.total_deduction;
                                        amount += payDeductions[m].deduction.amount
                                        fee += payDeductions[m].deduction.fee_amount
                                    }
                                    if(totalAmount > 0){
                                        fee = fee.toFixed(2)
                                        //Get Payslip Detail for each employee
                                        let url = "https://api.xero.com/payroll.xro/1.0/Payslip/" + payslip.PayslipID;
                                        var payslipDetail = await new Promise((resolve, reject) => {
                                                        request({url: url, headers: headers, Accept : "application/json"}, function (error, res, body) {
                                                            if (!error) {
                                                                resolve(body);
                                                            } else {
                                                                reject(error);
                                                            }
                                                        });
                                                }).catch((error) => {
                                                    
                                                });
                                        var payslipDetailJson = JSON.parse(payslipDetail);
                                        payslip = payslipDetailJson.Payslip;
                                        
                                        var doc = builder.create('Payslips');
                                        var contain0 =  doc.ele('Payslip')
                                                    contain0.ele('PayslipID')
                                                    .txt(payslip.PayslipID) 
                                                    .up()
                                                    .ele('EmployeeID')
                                                    .txt(payslip.EmployeeID) 
                                                    .up()
                                                    var container = contain0.ele('DeductionLines')
                                                    if(payslip.DeductionLines != null && payslip.DeductionLines.length > 0){
                                                                for(var k = 0; k < payslip.DeductionLines.length; k++){
                                                                    container.ele('DeductionLine')
                                                                        .ele('DeductionTypeID')
                                                                        .txt(payslip.DeductionLines[k].DeductionTypeID) 
                                                                        .up()
                                                                        .ele('CalculationType')
                                                                        .txt(payslip.DeductionLines[k].CalculationType) 
                                                                        .up()
                                                                        .ele('Amount')
                                                                        .txt(payslip.DeductionLines[k].Amount)
                                                                }
                                                    }
                                                    if(amount > 0.01){
                                                        container.ele('DeductionLine')
                                                                    .ele('DeductionTypeID')
                                                                    .txt(xeroDeductionTypeId) 
                                                                    .up()
                                                                    .ele('CalculationType')
                                                                    .txt("FIXEDAMOUNT") 
                                                                    .up()
                                                                    .ele('Amount')
                                                                    .txt(amount)
                                                    }
                                                    if(fee > 0.01){
                                                        container.ele('DeductionLine')
                                                                    .ele('DeductionTypeID')
                                                                    .txt(xeroDeductionTypeFeeId) 
                                                                    .up()
                                                                    .ele('CalculationType')
                                                                    .txt("FIXEDAMOUNT") 
                                                                    .up()
                                                                    .ele('Amount')
                                                                    .txt(fee) 
                                                    }                  

                                        //Write ductions back to Xero
                                        headers["Content-Type"] = "application/xml";
                                        headers["Accept"] = "application/json";
                                        var newPayslip = await new Promise((resolve, reject) => {
                                                        request({url: url, method: 'POST', headers: headers, body: doc.toString({ pretty: true })}, function (error, res, body) {
                                                            if (!error) {
                                                                resolve(body);
                                                            } else {
                                                                reject(error);
                                                            }
                                                        });
                                                }).catch((error) => {
                                                    
                                                });
                                                
                                        var newPayslipJson = null
                                        try {
                                            newPayslipJson = JSON.parse(newPayslip) 
                                        } catch (e) {
                                            newPayslipJson = null
                                        }
                                        if(newPayslipJson != null && newPayslipJson.Status === "OK"){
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

                                            isDeductionWrite = true
                                        } else {
                                            var errorMessage = staff.fullname
                                            if(newPayslipJson.Message != null){
                                                errorMessage += ": " + newPayslipJson.Message
                                            }
                                            arraysEmployeesFail.push(errorMessage)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        await DeductionFilePeriodModel.findOneAndUpdate({"_id": deductionFilePeriod._id}, {$set: {deduction_total_amount: deductionTotalAmount}});
        
        await PayPeriod.findOneAndUpdate({"_id": currentPeriod._id}, {$set: {is_write_deductions_back_system: true, write_deductions_date: new Date(), is_prevent_withdrawals: isPreventWithdrawals}});
        if(isDeductionWrite){
            //Generate ABA file
            try {
                await generateDeductionABAFile(currentPeriod, company, automatcherBSBLender, automatcherAccountNumberLender)
            } catch (error) {
                console.log(error);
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
        var pushEmployers = await StaffModel.find({company_id: new mongoose.Types.ObjectId(company._id), is_allow_login_other_system: 1}, {_id:1})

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
            var body = "Added deductions to back Xero successfully"
            await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "XERO", "", "WRITE_DEDUCTIONS", "", "", "", JSON.stringify(arraysEmployeesFail))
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
                alertNotifications.system_code = "XERO"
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
module.exports.runDeductionsBackToXeroOnePayPeriod = runDeductionsBackToXeroOnePayPeriod;

async function getAccessToken(systemObj, company) {
    var accessToken = null
    if(company.system_refresh_token != null){
        let headers = {
            Authorization: "Basic " + Buffer.from(process.env.XERO_CLIENT_ID + ":" + process.env.XERO_CLIENT_SECRET).toString('base64'),
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let body = {
            grant_type: "refresh_token",
            refresh_token: company.system_refresh_token
        }
        var formData = querystring.stringify(body);
        let urlRefreshToken = "https://identity.xero.com/connect/token";
        var refreshTokenResult = await new Promise((resolve, reject) => {
                        request({url: urlRefreshToken, method: 'POST', headers: headers, body: formData}, function (error, res, body) {
                            if (!error) {
                                resolve(body);
                            } else {
                                reject(error);
                            }
                        });
                }).catch((error) => {
                    
                });
        
        if(refreshTokenResult != null) {
            var refreshTokenJson = null
            try {
                refreshTokenJson = JSON.parse(refreshTokenResult) 
            } catch (e) {
                refreshTokenJson = null
            }            
            if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
                //Update new refresh token for company
                await CompanyModel.findOneAndUpdate({"_id": company._id}, 
                { $set: {
                        system_refresh_token: refreshTokenJson.refresh_token
                    }});

                accessToken =  "Bearer " + refreshTokenJson.access_token
            }
        }
    }
    return { access_token: accessToken, end_point_url: null}
}
module.exports.getAccessToken = getAccessToken;

async function generateDeductionABAFile(currentPeriod, company, automatcherBSBLender, automatcherAccountNumberLender){
        let sharedFolderPath = path.resolve("./", configModel.PRIVATE_SHARED_FILES_URL)
        var parentCSVFolder = `/files/csv/deductions/` + company._id
        var parentABAFolder = `/files/aba/deductions/` + company._id
        if (!fs.existsSync(`${sharedFolderPath}${parentCSVFolder}`)){
            fs.mkdirSync(`${sharedFolderPath}${parentCSVFolder}`, { recursive: true });
        }
        if (!fs.existsSync(`${sharedFolderPath}${parentABAFolder}`)){
            fs.mkdirSync(`${sharedFolderPath}${parentABAFolder}`, { recursive: true });
        }
        var fileName = "Deduction_File_" + currentPeriod._id + "_" + new Date().toISOString().replace(/T/, '_').replace(/\..+/, '') + "_GMT+00"
        var csvPath = parentCSVFolder + "/" + fileName.replace(":", "").replace(":", "") + ".csv";
        var abaPath = parentABAFolder + "/" + fileName.replace(":", "").replace(":", "") + ".aba";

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
                                                            // ,
                                                            // {
                                                            //     "$eq": [ "$is_monoova_live_mode",  company.is_monoova_live_mode]
                                                            // }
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
                            "total_deductions_sent": {
                                "$sum": "$deduction_file_periods.deduction_file_staff.deduction_total_amount"
                            }
                        }
            },
            {$project : {deduction_file_periods: 0, pay_deductions: 0, astute_rate: 0, xero_salary_earnings_rates:0, working_days_of_week:0} },
            {$sort: { 'staff.fullname' : -1 }}
            ])        

        var companyBank = await bankInforModel.findOne({"_id": company.bank_account_id}) //await bankInforModel.findOne({ "is_cashd_admin": 0, "company_id": company._id})

        if(companyBank != null){
            if (automatcherBSBLender  != null && !automatcherBSBLender.includes('-') && automatcherBSBLender.length > 3) {
                automatcherBSBLender = automatcherBSBLender.slice(0, 3) + "-" + automatcherBSBLender.slice(3);
            }   
            var bsbCompany = companyBank.bank_bsb_number
            var bankAccountNumberCompany = companyBank.bank_account_number
            if(companyBank.bank_account_number_encryption != null){
                var setting = await SettingsModel.findOne({})
                if(setting != null){
                    bsbCompany = await CommonController.decryption(setting.encryption_key, companyBank.bank_bsb_number_encryption)
                    bankAccountNumberCompany = await CommonController.decryption(setting.encryption_key, companyBank.bank_account_number_encryption)
                }
            }
            if (bsbCompany != null && !bsbCompany.includes('-') && bsbCompany.length > 3) {
                bsbCompany = bsbCompany.slice(0, 3) + "-" + bsbCompany.slice(3);
            }           
            //Decript bank account
            var today = new Date();
            var todayString = dateFormat(today, "ddmmyy")
            var contentOfHeader01 = [];
            contentOfHeader01.push(0);
            contentOfHeader01.push(1);
            contentOfHeader01.push(companyBank.bank_name); //pemitterInfor.name_of_user_bank
            contentOfHeader01.push(companyBank.bank_user_id); //pemitterInfor.name_of_supplying_file
            contentOfHeader01.push(companyBank.bank_apca_id); //pemitterInfor.apca_number
            contentOfHeader01.push(companyBank.bank_description); //pemitterInfor.description
            contentOfHeader01.push(todayString); //pemitterInfor.date_processed
            contentOfHeader01.push("");
            contentOfHeader01.push("");
            contentOfHeader01.push("");
            contentOfHeader01.push("");
            contentOfHeader01.push("");

            var contentItemArrays = [];
            for(var j = 0; j < payCalculates.length; j++){
                var payCalculate = payCalculates[j]
                // newLine.push(payCalculate.staff.deputy_payroll_id)
                // newLine.push(payCalculate.total_deductions_sent.toFixed(2))
                var content = [];
                content.push(1);
                content.push(automatcherBSBLender); //item.bsb
                content.push(automatcherAccountNumberLender); //item.account_number
                content.push("");
                content.push("13");
                //Need *100 by bank requirement
                content.push(parseFloat(payCalculate.total_deductions_sent.toFixed(2)) * 100); //item.amount
                content.push("\"" + payCalculate.staff.fullname + "\""); //item.title_of_account
                content.push("\"" + "LODGEMENT-TEST" + "\""); //item.lodgement_reference
                
                content.push(bsbCompany); //pemitterInfor.trace_record
                content.push(bankAccountNumberCompany); //pemitterInfor.account_number
                content.push("\"" + companyBank.bank_company_name + "\""); //pemitterInfor.name_of_remitter
                content.push("0"); //item.amount_of_withholding_tax
                contentItemArrays.push(content)
            }

            var contentArrays = await userController.createContentOfAbaFile(contentOfHeader01, contentItemArrays)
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
                    await writeFile(`${sharedFolderPath}${abaPath}`, fileResult.content);
                    if(currentPeriod.deduction_file_path != null){
                        let currentCSVLink = `${sharedFolderPath}${currentPeriod.deduction_file_path}`
                        if (fs.existsSync(currentCSVLink)) {
                            fs.unlinkSync(currentCSVLink);
                        }
                    }
                    if(currentPeriod.deduction_aba_file_path != null){
                        let currentABALink = `${sharedFolderPath}${currentPeriod.deduction_aba_file_path}`
                        if (fs.existsSync(currentABALink)) {
                            fs.unlinkSync(currentABALink);
                        }
                    }
                    //Update new links
                    await PayPeriod.findOneAndUpdate({"_id": currentPeriod._id}, 
                                                        {$set: {deduction_file_path: csvPath, deduction_aba_file_path: abaPath}}
                                                    ); 
                } else {
                    fs.unlinkSync(`${sharedFolderPath}${csvPath}`);
                }
            })
            .on('error', (err) => {
                fs.unlinkSync(`${sharedFolderPath}${csvPath}`);
            });
    }       
}

exports.syncXeroSalaryPayRunPayslipHistory = async function(req, res) {
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.body.salary_payrun_payslips){
        return res.status(400).json({success: false, result: null, message: 'The field "salary_payrun_payslips" is required.', code: 400, errorCode: "REQUIRE_SALARY_PAYRUN_PAYSLIP"});
    }

    await syncXeroSalaryPayRunPayslipHistoryFunction(new mongoose.Types.ObjectId(req.body.company_id), req.body.salary_payrun_payslips, req.body.payroll_calendars, req.body.payslips_history, req.body.employees, req.body.deduction_types)
    return res.json({success: true, result: [], message: 'Sync successfully', code: 200});
}

async function syncXeroSalaryPayRunPayslipHistoryFunction(companyId, salaryPayrunPayslips, payrollCalendars, payslipsHistory, employeesList, deductionTypes){
	//Update Payroll Calendars
    if(payrollCalendars?.length > 0){
        for(var i = 0; i < payrollCalendars.length; i++){
            var payrollCalendarXero = payrollCalendars[i];
            var conditionPayrollCalendar = {
                "company_id": companyId,
                "PayrollCalendarID": payrollCalendarXero.PayrollCalendarID
              }
              var payRollCalendar = await PayrollCalendarModel.findOne(conditionPayrollCalendar)
              if(payRollCalendar == null){
                  var newPayRollCalendar = new PayrollCalendarModel({
                      company_id: companyId,
                      PayrollCalendarID: payrollCalendarXero?.PayrollCalendarID || null,
                      Name: payrollCalendarXero?.Name|| null,
                      CalendarType: payrollCalendarXero?.CalendarType || null,
                      StartDateTimestamp: payrollCalendarXero?.StartDateTimestamp || null
                  });
                  payRollCalendar = await newPayRollCalendar.save();
              } else {
                  await PayrollCalendarModel.findOneAndUpdate({"_id": payRollCalendar._id}, 
                      { $set: {
                            Name: payrollCalendarXero?.Name || null,
                            CalendarType: payrollCalendarXero?.CalendarType || null,
                            StartDateTimestamp: payrollCalendarXero?.StartDateTimestamp || null
                      }});
              }  

            //General default period by payroll calendar ID
            var startDate = new Date(payrollCalendarXero.StartDateTimestamp)
            var today = new Date()

            var diffTime = today.getTime() - startDate.getTime();
            var diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            if(diffTime > 0){
                diffDays = diffDays - 1
            }

            var startNewPeriod = null
            var endNewPeriod = null
            if(payrollCalendarXero.CalendarType === "WEEKLY"){
                // Week
                var divDays = parseInt(diffDays/7)
                if(diffTime < 0){
                    divDays = divDays - 1
                }
                startNewPeriod = startDate.addDays(divDays*7).getTime()
                endNewPeriod = startDate.addDays(divDays*7 + 6).getTime()
            } else if(payrollCalendarXero.CalendarType === "FORTNIGHTLY"){
                // 2 Weeks
                var totalDaysOfPeriod = 7 * 2
                var divDays = parseInt(diffDays/totalDaysOfPeriod)
                if(diffTime < 0){
                    divDays = divDays - 1
                }
                startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
                endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
            } else if(payrollCalendarXero.CalendarType === "FOURWEEKLY"){
                // 4 Weeks
                var totalDaysOfPeriod = 7 * 4
                var divDays = parseInt(diffDays/totalDaysOfPeriod)
                if(diffTime < 0){
                    divDays = divDays - 1
                }
                startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
                endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
            } else if(payrollCalendarXero.CalendarType === "MONTHLY"){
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
                    "xero_pay_calendar_id": payRollCalendar._id
                }
                var payPeriod = await PayPeriod.findOne(conditionPeriod)
                if(payPeriod == null){
                    var newPayPeriod = new PayPeriod({
                        company_id: companyId,
                        start_date: firstDayString,
                        end_date: lastDayString,
                        xero_pay_calendar_id: payRollCalendar._id,
                        pay_calendar_type: payrollCalendarXero.CalendarType,
                        type_period: 1,
                        created_date: new Date()
                      });
                      payPeriodObj = await newPayPeriod.save(); 
                }
            }
        } 
    }

    var hmSalaryWageTypeNotRegister = {}
    for(var i = 0; i < salaryPayrunPayslips.length; i++){
        var salaryPayrunPayslip = salaryPayrunPayslips[i]
        //Set default
        if(salaryPayrunPayslip.is_payslip_history == null){
            salaryPayrunPayslip.is_payslip_history = 0
        }
        if(salaryPayrunPayslip.salary_wag == null){
            //Salary:1, Timesheet/Wage: 2
            salaryPayrunPayslip.salary_wag = 1
        }

        var staffs = await StaffModel.find({system_employee_id: salaryPayrunPayslip.employee_system_id, company_id: companyId})
        if(staffs.length == 0){
            //For staff which don't register on CashD
            hmSalaryWageTypeNotRegister[salaryPayrunPayslip.employee_system_id] = salaryPayrunPayslip.salary_wag
        }
        for(var j = 0; j < staffs.length; j++){
            var staff = staffs[j];
            //update to each employee
            var status = staff.is_active
            if(status == StaffStatus.TERMINATED.value){
                status = StaffStatus.ACTIVE.value
            }
            await StaffModel.findOneAndUpdate({"_id": staff._id}, 
                    { $set: {
                        is_payslip_history: salaryPayrunPayslip.is_payslip_history,
                        salary_wag: salaryPayrunPayslip.salary_wag,
                        xero_salary_earnings_rates: salaryPayrunPayslip.xero_salary_earnings_rates,
                        is_active: status
                    }});   

            var today = new Date();
            var currentPeriodsArrs = await PayPeriod.aggregate([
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

            var currentPeriods = null;
            if(currentPeriodsArrs.length > 0){
                currentPeriods = currentPeriodsArrs[0];
                await PayCalculate.findOneAndUpdate({"_id": currentPeriods.pay_calculates._id}, 
                    { $set: {
                        is_payslip_history: salaryPayrunPayslip.is_payslip_history,
                        salary_wag: salaryPayrunPayslip.salary_wag,
                        xero_salary_earnings_rates: salaryPayrunPayslip.xero_salary_earnings_rates
                    }});
            } 
        }
    }

    //Update Payslip History
    if(payslipsHistory?.length > 0){
        for(var i = 0; i < payslipsHistory.length; i++){
            var payslipsHistoryXero = payslipsHistory[i];
            //Set default
            if(payslipsHistoryXero.PayRunPeriodStartDateTimestamp == null){
                payslipsHistoryXero.PayRunPeriodStartDateTimestamp == 0
            }
            if(payslipsHistoryXero.PayRunPeriodEndDateTimestamp == null){
                payslipsHistoryXero.PayRunPeriodEndDateTimestamp == 0
            }
            if(payslipsHistoryXero.NetPay == null){
                payslipsHistoryXero.NetPay == 0
            }  
        } 
    }

    //Update employee and general default periods for each employee
    if(employeesList?.length > 0){
        for(var i = 0; i < employeesList.length; i++){
            var employee = employeesList[i];
            var conditionPayrollCalendar = {
                "company_id": companyId,
                "PayrollCalendarID": employee.PayrollCalendarID
              }
            var payRollCalendar = await PayrollCalendarModel.findOne(conditionPayrollCalendar)
            if(payRollCalendar != null) {
                    //Get current period
                    var today = new Date();
                    today.setUTCHours(0, 0, 0, 0)
                    var conditionPeriod = {
                        "company_id": companyId,
                        "start_date":  {$lte: today},
                        "end_date":  {$gte: today},
                        "xero_pay_calendar_id": payRollCalendar._id
                    }
                    var payPeriod = await PayPeriod.findOne(conditionPeriod)
                    if(payPeriod != null){
                        var staffs = await StaffModel.find({"system_employee_id" : employee.EmployeeID, "company_id": companyId})
                        for(var k = 0; k < staffs.length; k++){
                            var conditionPayCalculate = {
                                "pay_period_id": payPeriod._id,
                                "staff_id": staffs[k]._id
                            }
                            const payCalculatePromise = PayCalculate.findOne(conditionPayCalculate)

                            //condition period
                            const conditionPeriod = {
                                "_id": {$ne: payPeriod._id},
                                "company_id": companyId,
                                "start_date":  {$lte: today},
                                "end_date":  {$gte: today}
                            }
                            //get pay period
                            const currentPeriodsPromise = PayPeriod.aggregate([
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
                                {$match : {"pay_calculate.staff_id": staffs[k]._id}}
                            ]);

                            const [payCalculate, currentPeriods] = await Promise.all([payCalculatePromise, currentPeriodsPromise]);

                            if(payCalculate == null){
                                var newPayCalculate = new PayCalculate({
                                    pay_period_id: payPeriod._id,
                                    staff_id: staffs[k]._id
                                });
                                await newPayCalculate.save();
                            }
                            if(currentPeriods.length > 0){
                                for(var v = 0; v < currentPeriods.length; v++){
                                    var p = currentPeriods[v]
                                    if(p.pay_calculate != null && payPeriod != null){
                                        //Update deduction to new pay period, only deductions that are not sent back to the payroll system
                                        await PayDeduction.updateMany({"pay_period_id": p._id, "staff_id": staffs[k]._id, is_write_back_system: 0}, 
                                                { $set: {
                                                        "pay_period_id": payPeriod._id
                                                    }
                                                });
                                        const sentDeductionsCountRes = await PayDeduction.countDocuments({"pay_period_id": p._id, "staff_id": staffs[k]._id, is_write_back_system: 1})
                                        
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

            //Sync employee infor
            var conditionEmployee = {
                "company_id": companyId,
                "system_employee_id": employee.EmployeeID
            }
            
            var employeeObj = await StaffModel.findOne(conditionEmployee)
            if(employeeObj != null) {
                    var payrollCalendarId = null
                    if(payRollCalendar != null){
                        payrollCalendarId = payRollCalendar._id
                    }
                    var terminationDate = null;
                    if(employee?.TerminationDateTimestamp > 0){
                        terminationDate = new Date(employee.TerminationDateTimestamp)
                    }
                    var startDateEmployee = null;
                    if(employee?.StartDateTimestamp > 0){
                        startDateEmployee = new Date(employee.StartDateTimestamp).toISOString()
                    }

                    var suburb = null;
                    if(employee?.HomeAddress){
                        suburb = employee.HomeAddress.Region 
                    }

                    //Need to remove this employee on Tmp staff collection
                    await UnregisteredStaffModel.deleteMany({  "company_id": companyId,
                                                            "system_employee_id": employee.EmployeeID});

                    //Update bank infor
                    if(employee?.BankAccounts?.length > 0){
                        // Add new and update existing numbers
                        var accountNumbers = new Array()
                        var isEncrypted = employeeObj.encryption_key != null && employeeObj.is_bank_account_encrypted != null && employeeObj.is_bank_account_encrypted
                        for(var p = 0; p < employee.BankAccounts.length; p++){
                            if(isEncrypted){
                                accountNumbers.push(await CommonController.encryption(employeeObj.encryption_key, employee.BankAccounts[p].AccountNumber))
                            } else {
                                accountNumbers.push(employee.BankAccounts[p].AccountNumber)
                            }
                        }
                        var filters = {
                            staff_id: employeeObj._id, is_from_other_system : true
                        }
                        if(isEncrypted){
                            filters["bank_account_number_encryption"] = {$in : accountNumbers}
                        } else {
                            filters["bank_account_number"] = {$in : accountNumbers}
                        }
                        var bankNumbers = await BankInforModel.find(filters)
                        var arrayBankIds = new Array()
                        for(var p = 0; p < employee.BankAccounts.length; p++){
                            var hidenBankNumber = await CommonController.generateBankNumber(employee?.BankAccounts[p]?.AccountNumber || "")
                            var encryptionBankNumber = await CommonController.encryption(employeeObj.encryption_key, employee?.BankAccounts[p]?.AccountNumber || "")
                            var encryptionbsbNumber = await CommonController.encryption(employeeObj.encryption_key, employee?.BankAccounts[p]?.BSB || "")
                            var isAdded = false
                            for(var l = 0; l < bankNumbers.length; l++){
                                if(isEncrypted){
                                    if(encryptionBankNumber == bankNumbers[l].bank_account_number_encryption){
                                        isAdded = true;
                                        break
                                    }
                                } else {
                                    if(employee.BankAccounts[p].AccountNumber == bankNumbers[l].bank_account_number){
                                        isAdded = true;
                                        break
                                    }
                                }
                            } 
                            if(!isAdded){
                                var newBankInforModel = new BankInforModel({
                                    staff_id: employeeObj._id,
                                    bank_name: "",
                                    bank_bsb_number: "",
                                    bank_bsb_number_encryption: encryptionbsbNumber,
                                    bank_account_name: employee?.BankAccounts[p]?.AccountName || null,
                                    bank_account_number: hidenBankNumber,
                                    bank_account_number_encryption: encryptionBankNumber,
                                    is_from_other_system : true
                                });
                                newBankInforModel = await newBankInforModel.save();
                                arrayBankIds.push(newBankInforModel._id)
                            } else {
                                arrayBankIds.push(bankNumbers[l]._id)
                                await BankInforModel.updateMany({_id: bankNumbers[l]._id}, 
                                { $set: {
                                        bank_name: "",
                                        bank_bsb_number: "",
                                        bank_bsb_number_encryption: encryptionbsbNumber,
                                        bank_account_name: employee?.BankAccounts[p]?.AccountName || null,
                                        bank_account_number: hidenBankNumber,
                                        bank_account_number_encryption: encryptionBankNumber
                                }});
                            }
                        }
                        //remove bank numbers which are removed on Xero system
                        await BankInforModel.deleteMany({_id: {$nin: arrayBankIds}, staff_id: employeeObj._id});
                    }

                    await StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                    { $set: {
                            first_name: employee?.FirstName || null,
                            last_name: employee?.LastName || null,
                            fullname: employee?.FirstName + " " + employee?.LastName,
                            xero_pay_calendar_id: payrollCalendarId,
                            termination_date: terminationDate,
                            start_date: startDateEmployee,
                            suburb: suburb,
                            is_bank_account_encrypted: true
                    }});

            } else {
                // Add to TMP table
                var conditionEmployee = {
                    "company_id": companyId,
                    "system_employee_id": employee.EmployeeID
                }
                var salaryWageType = hmSalaryWageTypeNotRegister[employee.EmployeeID]
                if(salaryWageType == null){
                    //Salary:1, Timesheet/Wage: 2
                    salaryWageType = 1
                }
                var suburb = null;
                if(employee?.HomeAddress){
                    suburb = employee?.HomeAddress?.Region || null
                }
                
                var startDateEmployee = null;
                if(employee?.StartDateTimestamp > 0){
                    startDateEmployee = new Date(employee.StartDateTimestamp).toISOString()
                }            
                var employeeObj = await UnregisteredStaffModel.findOne(conditionEmployee)
                if(employeeObj != null){
                    await UnregisteredStaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                    { $set: {
                            first_name: employee?.FirstName || null,
                            last_name: employee?.LastName || null,
                            fullname: employee?.FirstName + " " + employee?.LastName,
                            email: employee?.Email || null ,
                            salary_wag: salaryWageType,
                            suburb: suburb,
                            start_date: startDateEmployee,
                            mobile: employee?.Mobile || null
                    }});
                } else {
                    var keyPayTmpStaff = new UnregisteredStaffModel();
                    keyPayTmpStaff.company_id = companyId,
                    keyPayTmpStaff.first_name = employee?.FirstName || null,
                    keyPayTmpStaff.last_name = employee?.LastName || null,
                    keyPayTmpStaff.email = employee?.Email || null,
                    keyPayTmpStaff.system_user_id = employee?.EmployeeID || null,
                    keyPayTmpStaff.system_employee_id = employee?.EmployeeID || null,
                    keyPayTmpStaff.fullname = employee?.FirstName + " " + employee?.LastName,
                    keyPayTmpStaff.salary_wag = salaryWageType,
                    keyPayTmpStaff.suburb = suburb,
                    keyPayTmpStaff.start_date = startDateEmployee,
                    keyPayTmpStaff.mobile = employee?.Mobile || null       
                    await keyPayTmpStaff.save()
                }
            }
        }
    }

    //Update deductions type list
    var companyObject = await CompanyModel.findOne({_id: companyId})
    if(deductionTypes?.length > 0){
        var deductionTypeIds = Array()
        for(var k = 0; k < deductionTypes.length; k++) {
                var deductionType = deductionTypes[k];
                var conditionDeductionType = {
                    company_id: companyObject._id,
                    "DeductionTypeID": deductionType.DeductionTypeID
                }
                var deductionTypeObj = await DeductionTypeModel.findOne(conditionDeductionType)
                if(deductionTypeObj == null){
                    var newDeductionType = new DeductionTypeModel({
                        company_id: companyObject._id,
                        DeductionTypeID: deductionType?.DeductionTypeID || null,
                        DeductionCategory: deductionType?.DeductionCategory || null,
                        Name: deductionType?.Name || null,
                        AccountCode: deductionType?.AccountCode || null,
                        ReducesTax: deductionType?.ReducesTax || null,
                        ReducesSuper: deductionType?.ReducesSuper || null,
                        IsExemptFromW1: deductionType?.IsExemptFromW1 || null,
                        CurrentRecord: deductionType?.CurrentRecord || null
                    });
                    deductionTypeObj = await newDeductionType.save();
                } else {
                    await DeductionTypeModel.findOneAndUpdate({"_id": deductionTypeObj._id}, 
                        { $set: {
                                company_id: companyObject._id,
                                DeductionCategory: deductionType?.DeductionCategory || null,
                                Name: deductionType?.Name || null,
                                AccountCode: deductionType?.AccountCode || null,
                                ReducesTax: deductionType?.ReducesTax || null,
                                ReducesSuper: deductionType?.ReducesSuper || null,
                                IsExemptFromW1: deductionType?.IsExemptFromW1 || null,
                                CurrentRecord: deductionType?.CurrentRecord || null
                        }});
                }
                deductionTypeIds.push(deductionTypeObj._id)
        }
    
        await DeductionTypeModel.deleteMany({_id: {$nin: deductionTypeIds}, company_id: companyObject._id});
    }
}

exports.getXeroTimesheets = async function(req, res) {
    if(!req.query.staff_id && !req.query.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" or "company_id"  is required.', code: 400, errorCode: "REQUIRE_STAFF_OR_COMPANY_ID"});
    }
    if(req.query.time_offset == null){
        return res.status(400).json({success: false, result: null, message: 'The field "time_offset" is required.', code: 400, errorCode: "REQUIRE_TIME_OFFSET"});
    }

    var staffObject = null
    if(req.query.staff_id != null){
        staffObject = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.query.staff_id)});
    }
    var companyId =  null
    var systemStaffId = null
    if(staffObject != null){
        if(staffObject.is_allow_login_other_system == 0){
            systemStaffId = staffObject.system_employee_id
        }
        companyId = staffObject.company_id
    }
    if(req.query.company_id != null){
        companyId = new mongoose.Types.ObjectId(req.query.company_id)
    }

    // var staffObject = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.query.staff_id)});
    // var staffSystemIds = new Array();
    // if(staffObject.is_allow_login_other_system == 1){
    //     //[Employer] Get all timesheets of their employees
    //     var staffs = await StaffModel.find({company_id: staffObject.company_id}, {"system_employee_id": 1, "_id" : 0})
    //     for(var i = 0; i < staffs.length ; i++) {
    //         if(staffSystemIds.indexOf(staffs[i].system_employee_id) == -1){
    //             staffSystemIds.push(staffs[i].system_employee_id);
    //         }
    //     }
    // } else {
    //     staffSystemIds.push(staffObject.system_employee_id);
    // }

    var timeOffset = 0
    if(req.query.time_offset != null){
        timeOffset = req.query.time_offset
    }
    var nowUtc = new Date();
    var today = new Date(nowUtc.getTime() + parseInt(timeOffset));
    today.setUTCHours(0, 0, 0, 0)

    var timesheetExistedOfPeriodConditions = {
        company_id: companyId,
        StartDateTimestamp: { $lte: today.getTime()},
        EndDateTimestamp: { $gte: today.getTime()},
        $or : [
            {
                Status: "DRAFT"
            },
            {
                Status: "APPROVED"
            }
        ]
    }

    if(systemStaffId != null){
        timesheetExistedOfPeriodConditions = {
            ...timesheetExistedOfPeriodConditions,
            EmployeeID: systemStaffId
        };
    }

    var timesheetExistedOfPeriod = await XeroTimesheetModel.find(timesheetExistedOfPeriodConditions);
    //Get all deductions of each pay periods of each timesheets for employer
    // if(staffObject.is_allow_login_other_system == 1){
    //     for(var i=0; i < timesheetExistedOfPeriod.length; i++){
    //         if(timesheetExistedOfPeriod[i].pay_period_id != null){
    //             var deductions = await Deduction.aggregate([
    //                 {$lookup:
    //                   {
    //                     from: "pay_deductions",
    //                     localField: '_id',
    //                     foreignField: 'deduction_id',
    //                     as: 'pay_deductions'
    //                   }
    //                 },
    //                 {$lookup:
    //                     {
    //                       from: "staffs",
    //                       localField: 'pay_deductions.staff_id',
    //                       foreignField: '_id',
    //                       as: 'staff'
    //                     }
    //                 },
    //                 {$unwind : "$staff"},
    //                 {$match : { "staff.system_employee_id": timesheetExistedOfPeriod[i].EmployeeID,
    //                             "staff.company_id": timesheetExistedOfPeriod[i].company_id
    //                         }
    //                 },
    //                 {$unwind : "$pay_deductions"},
    //                 {$match : { "pay_deductions.pay_period_id": timesheetExistedOfPeriod[i].pay_period_id}}
    //               ]);

    //               timesheetExistedOfPeriod[i].Deductions = deductions
    //         } else {
    //             timesheetExistedOfPeriod[i].Deductions = []
    //         }
    //     }
    // }

    var timesheetIds = new Array();
    for(var i = 0; i < timesheetExistedOfPeriod.length ; i++) {
        timesheetIds.push(timesheetExistedOfPeriod[i]._id);
    }

    // var date = new Date();
    // var firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
    // var lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
    // var firstDayString = dateFormat(firstDay, "yyyy-mm-dd")
    // var lastDayString = dateFormat(lastDay, "yyyy-mm-dd")          
    var timesheetRequests = await XeroTimesheetRequestModel.aggregate([
        {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
        {$match : {timesheet_id: {$in : timesheetIds}}},//, "createdDateTmp":  {$gte: firstDayString, $lte: lastDayString}
        {$lookup:
          {
            from: "xero_timesheets",
            localField: 'timesheet_id',
            foreignField: '_id',
            as: 'timesheet'
          }
        },
        {$unwind : "$timesheet"},
        {$sort: {'created_date': -1}}
    ]);  
    var data = new Object();
    data.timesheets = timesheetExistedOfPeriod;
    data.request_timesheets = timesheetRequests;
    return res.json({success: true, result: data, message: 'Get successfully', code: 200});
}

exports.getXeroWalletOfEmployees = async function(req, res) {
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
                totalCount = await getXeroPayPeriods(companyId, null, req.query.time_offset, -1, -1, req.query.search_key)
            }
        //}
    }

    var payPeriods = await getXeroPayPeriods(companyId, null, req.query.time_offset, req.query.page, req.query.page_size, req.query.search_key)
    for(var i = 0; i < payPeriods.length; i++){
        payPeriods[i] = await calculateWallet(parseInt(req.query.time_offset), payPeriods[i].pay_calculates.staff, payPeriods[i])
    }
    return res.json({success: true, result: payPeriods, totalCount: totalCount, message: 'Get successfully', code: 200});
}

async function getXeroPayPeriods(companyId, staffId, timeOffset, prPage, prPageSize, searchKey = ""){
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
                "xero_pay_calendar_id" : {$ne : null},
                start_date: { $lte: today},
                end_date: { $gte: today},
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
                                        },
                                { "$lookup": {
                                    "from": "xero_timesheets",
                                    "let": { "pay_period_id": "$pay_period_id",
                                             "staff_id": "$staff_id",
                                            "system_employee_id": "$staff.system_employee_id" },
                                    "pipeline": [
                                      { "$match": { "$expr": { 
                                                                "$and": [
                                                                          {
                                                                            "$eq": [ "$pay_period_id", "$$pay_period_id" ]
                                                                          },
                                                                          {
                                                                            "$eq": [ "$EmployeeID", "$$system_employee_id" ]
                                                                          }
                                                                        ]
                                                            } } },
                                    ],
                                    "as": "xero_timesheets"
                              }}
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

async function getXeroWalletOfEmployee(companyId, staffId, timeOffset){
    var payPeriods = await getXeroPayPeriods(companyId, staffId, timeOffset, null, null)
    var payPeriod = null
    if(payPeriods.length > 0) {
        var pos = payPeriods.length - 1
        payPeriod = await calculateWallet(timeOffset, payPeriods[pos].pay_calculates.staff, payPeriods[pos])
    }

    return payPeriod;
}
module.exports.getXeroWalletOfEmployee = getXeroWalletOfEmployee;
 
async function calculateWallet(timeOffset, staff, payPeriod){
    var allowanceRatio = 50
    var accuredAmountAvailable = 0
    var limitAmount = 0
    var amountAvailable = 0

    var accuredAmount = 0
    var totalDeductionAmount = 0
    if(staff.salary_wag == 2){
        //Calculate wage by timesheet
        if(payPeriod.pay_calculates != null && payPeriod.pay_calculates.xero_timesheets.length > 0){
            var timesheet = payPeriod.pay_calculates.xero_timesheets[0]
            //Sum money from timesheet
            for(var j = 0; j < timesheet.TimesheetLineStatus.length; j++){
                //Calculate with days are approved
                if(timesheet.TimesheetLineStatus[j] == 1){
                    for(var k = 0; k < timesheet.TimesheetLines.length; k++){
                        var timesheetLine = timesheet.TimesheetLines[k];
                        if(j < timesheetLine.NumberOfUnits.length){
                            accuredAmount += timesheetLine.NumberOfUnits[j] * timesheetLine.EarningsRate.RatePerUnit
                        }
                    }
                }
            }
        }
    } else {
        //Calculate salary
        accuredAmount = await calculateSalary(timeOffset, payPeriod.start_date, payPeriod.end_date, staff.working_days_of_week, staff.xero_salary_earnings_rates, staff)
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

async function calculateSalary(timeOffset, startDateString, endDateString, workingDayPerWeekOfCompany, xeroSalaryEarningsRate, staff){
    var startDate = new Date(startDateString)
    var endDate = new Date(endDateString)
    var today = new Date(new Date().getTime() + timeOffset);
    // today.setUTCHours(0, 0, 0, 0)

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

        var currentEarningRate = null
        for(var i = 0; i < xeroSalaryEarningsRate.length; i++){
            if(xeroSalaryEarningsRate[i].earnings_type == "ORDINARYTIMEEARNINGS"){// && xeroSalaryEarningsRate[i].account_code == 477
                currentEarningRate = xeroSalaryEarningsRate[i]
                if(xeroSalaryEarningsRate[i].calculation_type == "ANNUALSALARY"){
                    break
                }
            }
        }

        if(currentEarningRate != null){
            var totalWorkedDate = 0
            while (startDate.getTime() <= endDate.getTime()) {
                //Need to compare after 05:00 PM to get worked day
                var isValidDate = (startDate.getTime() + timeAccrueWages) <= today.getTime()
                var isHasData = false
                if(isValidDate){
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
                }

                var dateIndex = 0
                var dayofweek = startDate.getDay()
                switch(dayofweek){
                    case 0://Sunday
                        dateIndex += hmWorkingDayInWeek[6]
                    break
                    case 1://Monday
                        dateIndex += hmWorkingDayInWeek[0]
                    break
                    case 2:
                        dateIndex += hmWorkingDayInWeek[1]
                    break
                    case 3:
                        dateIndex += hmWorkingDayInWeek[2]
                    break
                    case 4:
                        dateIndex += hmWorkingDayInWeek[3]
                    break
                    case 5:
                        dateIndex += hmWorkingDayInWeek[4]
                    break
                    case 6:
                        dateIndex += hmWorkingDayInWeek[5]
                    break
                } 

                if(currentEarningRate.calculation_type == "ANNUALSALARY"){
                    if(!isValidDate){
                        break
                    }
                    if(!isHasData){
                        numberOfWorkedDayInMonth += dateIndex
                    }
                } else if(currentEarningRate.calculation_type == "ENTEREARNINGSRATE"){
                    if(isValidDate && !isHasData){
                        numberOfWorkedDayInMonth += dateIndex
                    }
                    totalWorkedDate += dateIndex
                }
                startDate = startDate.addDays(1)
            }
            if(currentEarningRate != null) {
                if(currentEarningRate.calculation_type == "ANNUALSALARY"){
                    var weekOfYear = 365/(7*1.0)
                    var hoursPerYear = currentEarningRate.number_of_units_per_week * weekOfYear
                    var ratePerHours = currentEarningRate.annual_salary / hoursPerYear
                    var hoursPerDays = currentEarningRate.number_of_units_per_week / numberOfWorkingDayInWeek
                    var ratePerDay = ratePerHours * hoursPerDays
                    return numberOfWorkedDayInMonth * ratePerDay
                } else if(currentEarningRate.calculation_type == "ENTEREARNINGSRATE"){
                    var hoursPerDays = currentEarningRate.normal_number_of_units / totalWorkedDate
                    var ratePerDay = currentEarningRate.rate_per_unit * hoursPerDays
                    return numberOfWorkedDayInMonth * ratePerDay 
                }
            }
        }
    }
    return 0
}


exports.sendXeroTimesheetRequest = async function(req, res) {
    if(!req.body.timesheet_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_ID"});
    }
    if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }
    if(req.body.position_in_timesheetline == null){
        return res.status(400).json({success: false, result: null, message: 'The field "position in timesheetline" is required.', code: 400, errorCode: "REQUIRE_POSITION_IN_TIMESHEETLINE"});
    }
    var conditionRequest = {
        "staff_id" : req.body.staff_id,
        "timesheet_id" : req.body.timesheet_id,
        "position_in_timesheetline" : req.body.position_in_timesheetline
      }
    var requestObject = await XeroTimesheetRequestModel.findOne(conditionRequest);
    if(requestObject == null){
        var newRequestModel = new XeroTimesheetRequestModel();
        newRequestModel.staff_id = req.body.staff_id;
        newRequestModel.timesheet_id = req.body.timesheet_id;
        newRequestModel.status = TimesheetStatus.PENDING.key;
        newRequestModel.position_in_timesheetline = req.body.position_in_timesheetline;
        newRequestModel.request_lines = req.body.request_lines;
        newRequestModel.created_date = new Date();
        requestObject = await newRequestModel.save();
    } else {
        await XeroTimesheetRequestModel.findOneAndUpdate({"_id": requestObject._id}, 
                  { $set: {
                        request_lines: req.body.request_lines
                  }});
    }
    var timesheet = await XeroTimesheetModel.findOne({"_id": requestObject.timesheet_id});
        if(timesheet != null) {
            if(timesheet.TimesheetLineStatus != null 
                && timesheet.TimesheetLineStatus.length > 0 
                && req.body.position_in_timesheetline < timesheet.TimesheetLineStatus.length){
                    //Sent Request
                    timesheet.TimesheetLineStatus[req.body.position_in_timesheetline] = TimesheetStatus.REQUESTED.value;
                    await XeroTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                        { $set: {
                            TimesheetLineStatus: timesheet.TimesheetLineStatus
                        }});
                }
    }
    
    //Push notification to employer when employee send request
    var startDate = new Date(timesheet.StartDateTimestamp);
    startDate.setDate(startDate.getDate() + req.body.position_in_timesheetline)
    var dateString = dateFormat(startDate, "dd/mm/yyyy")
    var sender = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.staff_id)})
    if(sender != null) {
        //get employer list and push to each employer
        var employers = await StaffModel.find({company_id: sender.company_id, is_allow_login_other_system: 1}, {_id:1})
        var employerIds = new Array()
        for (var i = 0; i < employers.length; i++){
            employerIds.push(employers[i]._id)
        }
        var arrayAndroidTokens = new Array()
        var arrayIOSTokens = new Array()
        var tokens = await DeviceModel.find({staff_id: {$in : employerIds}}, {device_token : 1, os: 1, _id : 0})
        for (var i = 0; i < tokens.length; i++){
            if(tokens[i].os == 1){
                arrayIOSTokens.push(tokens[i].device_token)
            } else {
                arrayAndroidTokens.push(tokens[i].device_token)
            }
        }
        for (var i = 0; i < employerIds.length; i++) {
            var alertNotifications = new AlertNotificationModel()
            alertNotifications.sender_staff_id = sender._id
            alertNotifications.receiver_staff_id = employerIds[i]
            alertNotifications.system_code = "XERO"
            alertNotifications.type = "SEND_NEW_TIMESHEET_REQUEST"
            alertNotifications.type_name = "Timesheet"
            alertNotifications.entity_name = sender.fullname
            alertNotifications.from = "COMPANY"
            alertNotifications.request_date = dateString
            alertNotifications.reference_timsheet_id = null
            alertNotifications.reference_request_id = requestObject._id
            alertNotifications.position_in_timesheetline = req.body.position_in_timesheetline
            alertNotifications.created_date = new Date()
            await alertNotifications.save()
        }
        if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
            // var title = "CashD"
            // var body = sender.fullname + " sent a request to approve the timesheet on " + dateString
            // await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "XERO", sender.fullname, "SEND_NEW_TIMESHEET_REQUEST", dateString, "", requestObject.id) 
        }
    }
    //=========================End Push===================================
    var timesheetRequests = await XeroTimesheetRequestModel.aggregate([
        {$match : {_id: requestObject._id}},
        {$lookup:
          {
            from: "xero_timesheets",
            localField: 'timesheet_id',
            foreignField: '_id',
            as: 'timesheet'
          }
        },
        {$unwind : "$timesheet"},
        {$sort: {'created_date': -1}}
    ]); 
    if(timesheetRequests.length > 0){
        requestObject  = timesheetRequests[0]
    }
    return res.json({success: true, result: requestObject, message: 'Added timesheet request successfully', code: 200});
}

exports.sendXeroMultipleTimesheetRequest = async function(req, res) {
    if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }
    if(!req.body.arrs_timesheets){
        return res.status(400).json({success: false, result: null, message: 'The field "arrs_timesheets" is required.', code: 400, errorCode: "REQUIRE_ARRS_TIMESHEETS"});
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

    for(var i = 0; i < req.body.arrs_timesheets.length ; i++) {
        var timesheetObj = req.body.arrs_timesheets[i];
        var timesheet = await XeroTimesheetModel.findOne({"_id": timesheetObj.id});
        if(timesheet != null){
            for(var j = 0; j < timesheetObj.arr_position_in_timesheetline.length ; j++) {
                var conditionRequest = {
                    "staff_id" : req.body.staff_id,
                    "timesheet_id" : timesheetObj.id,
                    "position_in_timesheetline" : timesheetObj.arr_position_in_timesheetline[j]
                }
                var requestObject = await XeroTimesheetRequestModel.findOne(conditionRequest);
                if(requestObject == null){
                    var newRequestModel = new XeroTimesheetRequestModel();
                    newRequestModel.staff_id = req.body.staff_id;
                    newRequestModel.timesheet_id = timesheetObj.id;
                    newRequestModel.status = "PENDING";
                    newRequestModel.position_in_timesheetline = timesheetObj.arr_position_in_timesheetline[j];
                    newRequestModel.created_date = new Date();
                    requestObject = await newRequestModel.save();
                    requestObjectIds.push(requestObject._id);
                } else {
                    requestObjectIds.push(requestObject._id);
                }

                if(timesheetObj.arr_position_in_timesheetline[j] < timesheet.TimesheetLineStatus.length){
                    timesheet.TimesheetLineStatus[timesheetObj.arr_position_in_timesheetline[j]] = TimesheetStatus.REQUESTED.value
                }
                await XeroTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                        { $set: {
                            TimesheetLineStatus: timesheet.TimesheetLineStatus
                        }});

                //Push notification to employer when employee send request
                if(sender != null){
                    var startDate = new Date(timesheet.StartDateTimestamp);
                    startDate.setDate(startDate.getDate() + timesheetObj.arr_position_in_timesheetline[j])
                    var dateString = dateFormat(startDate, "dd/mm/yyyy")
                    // if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                    //     var title = "CashD"
                    //     var body = sender.fullname + " sent a request to approve the timesheet on " + dateString
                    //     await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "XERO", sender.fullname, "SEND_NEW_TIMESHEET_REQUEST", dateString, "", requestObject.id)
                    // }
                    for (var k = 0; k < employerIds.length; k++) {
                        var alertNotifications = new AlertNotificationModel()
                        alertNotifications.sender_staff_id = sender._id
                        alertNotifications.receiver_staff_id = employerIds[k]
                        alertNotifications.system_code = "XERO"
                        alertNotifications.type = "SEND_NEW_TIMESHEET_REQUEST"
                        alertNotifications.type_name = "Timesheet"
                        alertNotifications.entity_name = sender.fullname
                        alertNotifications.from = "COMPANY"
                        alertNotifications.request_date = dateString
                        alertNotifications.reference_timsheet_id = null
                        alertNotifications.reference_request_id = requestObject._id
                        alertNotifications.position_in_timesheetline = timesheetObj.arr_position_in_timesheetline[j]
                        alertNotifications.created_date = new Date()
                        await alertNotifications.save()
                    }
                }
            }
        }
        
    }
    var timesheetRequests = await XeroTimesheetRequestModel.aggregate([
        {$match : {_id: {$in : requestObjectIds}}},
        {$lookup:
          {
            from: "xero_timesheets",
            localField: 'timesheet_id',
            foreignField: '_id',
            as: 'timesheet'
          }
        },
        {$unwind : "$timesheet"},
        {$sort: {'created_date': -1}}
    ]); 
    return res.json({success: true, result: timesheetRequests, message: 'Added timesheet request successfully', code: 200});
}

exports.acceptXeroTimesheetRequest = async function(req, res){
    if(!req.body.timesheet_request_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_request_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_REQUEST_ID"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }
    await XeroTimesheetRequestModel.findOneAndUpdate({"_id": req.body.timesheet_request_id}, 
                    { $set: {
                        status: TimesheetStatus.ACCEPTED.key
                        }});
    var requestObject = await XeroTimesheetRequestModel.findOne({"_id": req.body.timesheet_request_id});
    if(requestObject != null) {
        var timesheet = await XeroTimesheetModel.findOne({"_id": requestObject.timesheet_id});
        if(timesheet != null) {
            if(timesheet.TimesheetLineStatus != null 
                && timesheet.TimesheetLineStatus.length > 0 
                && requestObject.position_in_timesheetline < timesheet.TimesheetLineStatus.length){
                    timesheet.TimesheetLineStatus[requestObject.position_in_timesheetline] = TimesheetStatus.APPROVED.value;
                    await XeroTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                        { $set: {
                            TimesheetLineStatus: timesheet.TimesheetLineStatus
                        }});
                        
                    //Push notification to employer when employee send request
                    var startDate = new Date(timesheet.StartDateTimestamp);
                    startDate.setDate(startDate.getDate() + requestObject.position_in_timesheetline)
                    var dateString = dateFormat(startDate, "dd/mm/yyyy")
                    var receiver = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(requestObject.staff_id)})
                    if(receiver != null) {
                        //get employer list and push to each employer
                        var sender = null
                        if(!req.body.employer_staff_id){
                            sender = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.employer_staff_id)})
                        } else {
                            var employers = await StaffModel.find({company_id: receiver.company_id, is_allow_login_other_system: 1}, {_id:1, fullname: 1})
                            if(employers.length > 0){
                                sender = employers[0]
                            }
                        }
                        var arrayAndroidTokens = new Array()
                        var arrayIOSTokens = new Array()
                        var tokens = await DeviceModel.find({staff_id: new mongoose.Types.ObjectId(requestObject.staff_id)}, {device_token : 1, os: 1, _id : 0})
                        if(tokens != null){
                            for (var i = 0; i < tokens.length; i++){
                                if(tokens[i].os == 1){
                                    arrayIOSTokens.push(tokens[i].device_token)
                                } else {
                                    arrayAndroidTokens.push(tokens[i].device_token)
                                }
                            }
                        }
                        var senderFullname = sender != null ? sender.fullname : ""
                        if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                            var title = "CashD"
                            var body = senderFullname + " approved your request on " + dateString
                            await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "XERO", senderFullname, "APPROVE_TIMESHEET_REQUEST", dateString, "", requestObject.id)
                        }
                        var alertNotifications = new AlertNotificationModel()
                        alertNotifications.sender_staff_id = sender != null ? sender._id : null
                        alertNotifications.receiver_staff_id = receiver._id
                        alertNotifications.system_code = "XERO"
                        alertNotifications.type = "APPROVE_TIMESHEET_REQUEST"
                        alertNotifications.type_name = "Timesheet"
                        alertNotifications.entity_name = senderFullname
                        alertNotifications.from = "COMPANY"
                        alertNotifications.request_date = dateString
                        alertNotifications.reference_timsheet_id = null
                        alertNotifications.reference_request_id = requestObject._id
                        alertNotifications.position_in_timesheetline = requestObject.position_in_timesheetline
                        alertNotifications.created_date = new Date()
                        await alertNotifications.save()
                    }
                    //=========================End Push===================================    
                }
        }
    }
    return res.json({success: true, result: requestObject, message: '', code: 200});
};

exports.acceptXeroMultipleTimesheetRequest = async function(req, res){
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
            var requestObject = await XeroTimesheetRequestModel.findOne({"_id": req.body.arrs_timesheet_request_ids[0]});
            var staff = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(requestObject.staff_id)})
            var employers = await StaffModel.find({company_id: staff.company_id, is_allow_login_other_system: 1}, {_id:1, fullname: 1})
            if(employers.length > 0){
                sender = employers[0]
            }
        }
    }
    for(var i = 0; i < req.body.arrs_timesheet_request_ids.length ; i++) {
        await XeroTimesheetRequestModel.findOneAndUpdate({"_id": req.body.arrs_timesheet_request_ids[i]}, 
                        { $set: {
                            status: TimesheetStatus.ACCEPTED.key
                            }});
        var requestObject = await XeroTimesheetRequestModel.findOne({"_id": req.body.arrs_timesheet_request_ids[i]});  
        timesheetRequests.push(requestObject)           
        if(requestObject != null) {
            var timesheet = await XeroTimesheetModel.findOne({"_id": requestObject.timesheet_id});
            if(timesheet != null) {
                if(timesheet.TimesheetLineStatus != null 
                    && timesheet.TimesheetLineStatus.length > 0 
                    && requestObject.position_in_timesheetline < timesheet.TimesheetLineStatus.length){
                        //Approve timesheet at position
                        timesheet.TimesheetLineStatus[requestObject.position_in_timesheetline] = TimesheetStatus.APPROVED.value;
                        await XeroTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                            { $set: {
                                TimesheetLineStatus: timesheet.TimesheetLineStatus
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
                        var startDate = new Date(timesheet.StartDateTimestamp);
                        startDate.setDate(startDate.getDate() + requestObject.position_in_timesheetline)
                        var dateString = dateFormat(startDate, "dd/mm/yyyy")
                        var senderFullname = sender != null ? sender.fullname : ""
                        if(receiver != null){
                            if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                                var title = "CashD"
                                var body = senderFullname + " approved your request on " + dateString
                                await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "XERO", senderFullname, "APPROVE_TIMESHEET_REQUEST", dateString, "", requestObject.id)
                            }
                            var alertNotifications = new AlertNotificationModel()
                            alertNotifications.sender_staff_id = sender != null ? sender._id : null
                            alertNotifications.receiver_staff_id = receiver._id
                            alertNotifications.system_code = "XERO"
                            alertNotifications.type = "APPROVE_TIMESHEET_REQUEST"
                            alertNotifications.type_name = "Timesheet"
                            alertNotifications.entity_name = senderFullname
                            alertNotifications.from = "COMPANY"
                            alertNotifications.request_date = dateString
                            alertNotifications.reference_timsheet_id = null
                            alertNotifications.reference_request_id = requestObject._id,
                            alertNotifications.position_in_timesheetline = requestObject.position_in_timesheetline
                            alertNotifications.created_date = new Date()
                            await alertNotifications.save()
                        }
                            
                    }
            }
        }
    }
    return res.json({success: true, result: timesheetRequests, message: '', code: 200});
};

exports.approveXeroTimesheet = async function(req, res){
    if(!req.body.timesheet_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_REQUEST_ID"});
    }
    if(req.body.position_in_timesheetline == null){
        return res.status(400).json({success: false, result: null, message: 'The field "position in timesheetline" is required.', code: 400, errorCode: "REQUIRE_POSITION_IN_TIMESHEETLINE"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }
    var sender = null
    var timesheet = await XeroTimesheetModel.findOne({"_id": req.body.timesheet_id});
    if(timesheet != null){
        if(!req.body.employer_staff_id){
            sender = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.employer_staff_id)})
        } else {
            var employers = await StaffModel.find({company_id: timesheet.company_id, is_allow_login_other_system: 1}, {_id:1, fullname: 1})
            if(employers.length > 0){
                sender = employers[0]
            }
        }

        if(timesheet.TimesheetLineStatus != null 
            && timesheet.TimesheetLineStatus.length > 0 
            && req.body.position_in_timesheetline < timesheet.TimesheetLineStatus.length){
                timesheet.TimesheetLineStatus[req.body.position_in_timesheetline] = TimesheetStatus.APPROVED.value;
                await XeroTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                    { $set: {
                        TimesheetLineStatus: timesheet.TimesheetLineStatus
                    }});
                
                //Push notification to employer when employee send request
                var startDate = new Date(timesheet.StartDateTimestamp);
                startDate.setDate(startDate.getDate() + req.body.position_in_timesheetline)
                var dateString = dateFormat(startDate, "dd/mm/yyyy")
                var receiver = await StaffModel.findOne({system_employee_id: timesheet.EmployeeID, company_id: timesheet.company_id})
                if(receiver != null) {
                    var arrayAndroidTokens = new Array()
                    var arrayIOSTokens = new Array()
                    var tokens = await DeviceModel.find({staff_id: receiver._id}, {device_token : 1, os: 1, _id : 0})
                    for (var m = 0; m < tokens.length; m++){
                        if(tokens[m].os == 1){
                            arrayIOSTokens.push(tokens[m].device_token)
                        } else {
                            arrayAndroidTokens.push(tokens[m].device_token)
                        }
                    }
                    var senderFullname = sender != null ? sender.fullname : ""
                    if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                        var title = "CashD"
                        var body = senderFullname + " approved your timesheet on " + dateString
                        await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "XERO", senderFullname, "APPROVE_TIMESHEET", dateString, "", timesheet.id)
                    }
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.sender_staff_id = sender != null ? sender._id : null
                    alertNotifications.receiver_staff_id = receiver._id
                    alertNotifications.system_code = "XERO"
                    alertNotifications.type = "APPROVE_TIMESHEET"
                    alertNotifications.type_name = "Timesheet"
                    alertNotifications.entity_name = senderFullname
                    alertNotifications.from = "COMPANY"
                    alertNotifications.request_date = dateString
                    alertNotifications.reference_timsheet_id = timesheet.id
                    alertNotifications.reference_request_id = null
                    alertNotifications.position_in_timesheetline = req.body.position_in_timesheetline
                    alertNotifications.created_date = new Date()
                    await alertNotifications.save()
                }
                //=========================End Push===================================  
            }

        //Update relating request
        await XeroTimesheetRequestModel.findOneAndUpdate({"timesheet_id": timesheet._id, "position_in_timesheetline" : req.body.position_in_timesheetline}, 
            { $set: {
                status: TimesheetStatus.ACCEPTED.key
                }});        
    }
    var requestObject = await XeroTimesheetModel.findOne({"_id": req.body.timesheet_id})
    return res.json({success: true, result: requestObject, message: '', code: 200});
};

exports.approveXeroMultipleTimesheets = async function(req, res){
    if(!req.body.arrs_timesheets){
        return res.status(400).json({success: false, result: null, message: 'The field "arrs_timesheets" is required.', code: 400, errorCode: "REQUIRE_ARRS_TIMESHEET_ID"});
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
            var tsObject = await XeroTimesheetModel.findOne({"_id": req.body.arrs_timesheets[0].id});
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
        var timesheetObj = req.body.arrs_timesheets[i];
        var timesheet = await XeroTimesheetModel.findOne({"_id": timesheetObj.id});
        if(timesheet != null){
            for (var j = 0; j < timesheetObj.arr_position_in_timesheetline.length ; j++) {
                if(timesheetObj.arr_position_in_timesheetline[j] < timesheet.TimesheetLineStatus.length){
                    timesheet.TimesheetLineStatus[timesheetObj.arr_position_in_timesheetline[j]] = TimesheetStatus.APPROVED.value
                }
                await XeroTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                        { $set: {
                            TimesheetLineStatus: timesheet.TimesheetLineStatus
                        }});
                //Push notification to employer when employee send request
                var startDate = new Date(timesheet.StartDateTimestamp);
                startDate.setDate(startDate.getDate() + timesheetObj.arr_position_in_timesheetline[j])
                var dateString = dateFormat(startDate, "dd/mm/yyyy")
                var receiver = await StaffModel.findOne({system_employee_id: timesheet.EmployeeID, company_id: timesheet.company_id})
                if(receiver != null) {
                    var arrayAndroidTokens = new Array()
                    var arrayIOSTokens = new Array()
                    var tokens = await DeviceModel.find({staff_id: receiver._id}, {device_token : 1, os: 1, _id : 0})
                    for (var m = 0; m < tokens.length; m++){
                        if(tokens[m].os == 1){
                            arrayIOSTokens.push(tokens[m].device_token)
                        } else {
                            arrayAndroidTokens.push(tokens[m].device_token)
                        }
                    }
                    if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                        var title = "CashD"
                        var body = senderFullname + " approved your timesheet on " + dateString
                        await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "XERO", senderFullname, "APPROVE_TIMESHEET", dateString, "", timesheet.id)
                    }
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.sender_staff_id = sender != null ? sender._id : null
                    alertNotifications.receiver_staff_id = receiver._id
                    alertNotifications.system_code = "XERO"
                    alertNotifications.type = "APPROVE_TIMESHEET"
                    alertNotifications.type_name = "Timesheet"
                    alertNotifications.entity_name = senderFullname
                    alertNotifications.from = "COMPANY"
                    alertNotifications.request_date = dateString
                    alertNotifications.reference_timsheet_id = timesheet.id
                    alertNotifications.reference_request_id = null
                    alertNotifications.position_in_timesheetline = timesheetObj.arr_position_in_timesheetline[j]
                    alertNotifications.created_date = new Date()
                    await alertNotifications.save()
                }
                //=========================End Push===================================                        
            }
            timesheetIds.push(timesheet._id)             
        } 
    }
    var timesheetExistedOfPeriod = await XeroTimesheetModel.find({_id: {$in : timesheetIds}});
    return res.json({success: true, result: timesheetExistedOfPeriod, message: '', code: 200});
};

exports.rejectXeroTimesheetRequest = async function(req, res){
    if(!req.body.timesheet_request_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_request_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_REQUEST_ID"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }
    
    await XeroTimesheetRequestModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.timesheet_request_id)}, 
    { $set: {
        status: TimesheetStatus.REJECTED.key
        }});

    var timesheetRequests = await XeroTimesheetRequestModel.aggregate([
        {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
        {$match : {"_id": new mongoose.Types.ObjectId(req.body.timesheet_request_id)}},
        {$lookup:
        {
            from: "xero_timesheets",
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

    var requestObject = null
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
        var startDate = new Date(requestObject.timesheet.StartDateTimestamp);
        startDate.setDate(startDate.getDate() + requestObject.position_in_timesheetline)
        var dateString = dateFormat(startDate, "dd/mm/yyyy")
        if(receiver != null){
            if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                var title = "CashD"
                var body = senderFullname + " rejected your request on " + dateString
                await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "XERO", senderFullname, "REJECTED_TIMESHEET_REQUEST", dateString, "", requestObject._id.toString())
            }
            var alertNotifications = new AlertNotificationModel()
            alertNotifications.sender_staff_id = sender != null ? sender._id : null
            alertNotifications.receiver_staff_id = receiver._id
            alertNotifications.system_code = "XERO"
            alertNotifications.type = "REJECTED_TIMESHEET_REQUEST"
            alertNotifications.type_name = "Timesheet"
            alertNotifications.entity_name = senderFullname
            alertNotifications.from = "COMPANY"
            alertNotifications.request_date = dateString
            alertNotifications.reference_timsheet_id = requestObject.timesheet.id
            alertNotifications.reference_request_id = null
            alertNotifications.position_in_timesheetline = requestObject.position_in_timesheetline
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
        if(req.body.is_fee != null && req.body.is_fee == true){
            await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, 
            { $set: {
                deduction_type_xero_fee_id: deductionType._id
            }});
        } else {
            await CompanyModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.company_id)}, 
            { $set: {
                deduction_type_xero_id: deductionType._id
            }});
        }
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
            Authorization: "Basic " + Buffer.from(process.env.XERO_CLIENT_ID + ":" + process.env.XERO_CLIENT_SECRET).toString('base64'),
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let body = {
            grant_type: "refresh_token",
            refresh_token: companyObj.system_refresh_token
        }
        let formData = querystring.stringify(body);
        let urlRefreshToken = "https://identity.xero.com/connect/token";
        let refreshTokenResult = await new Promise((resolve, reject) => {
                        request({url: urlRefreshToken, method: 'POST', headers: headers, body: formData}, function (error, res, body) {
                            if (!error) {
                                resolve(body);
                            } else {
                                reject(error);
                            }
                        });
                }).catch((error) => {
                    
                });
        
        if(refreshTokenResult != null) {
            let refreshTokenJson = null
            try {
                refreshTokenJson = JSON.parse(refreshTokenResult) 
            } catch (e) {
                refreshTokenJson = null
            }
            
            let date = new Date();
            let firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
            let lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
            let firstDayString = dateFormat(firstDay, "yyyy,mm,dd")
            let firstDayStringCashD = dateFormat(firstDay, "yyyy-mm-dd")
            let lastDayString = dateFormat(lastDay, "yyyy,mm,dd")
            let lastDayStringCashD = dateFormat(lastDay, "yyyy-mm-dd")

            let xeroTimsheets = new Array()
            if(refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
                
                let newAccessToken = refreshTokenJson.access_token
                let headers = {
                    Authorization: "Bearer " + newAccessToken,
                    "Accept" : "application/json",
                    "Xero-tenant-id": companyObj.system_tenant_id
                } 

                let companyUpdatingData = {
                                        system_refresh_token: refreshTokenJson.refresh_token,
                                        "is_fail_system_refresh_token": false
                                        }         
                //Update refresh token
                await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                                                    { $set: companyUpdatingData});   

                //Get timesheets in current month
                let urlTimesheets = "https://api.xero.com/payroll.xro/1.0/Timesheets?where=EmployeeID=GUID(\"" + employee.system_employee_id + "\") AND ((StartDate<=DateTime(" + firstDayString + ") AND EndDate>=DateTime(" + firstDayString + ")) OR (StartDate>=DateTime(" + firstDayString + ") AND EndDate<=DateTime(" + lastDayString + ")) OR (StartDate<=DateTime(" + lastDayString + ") AND EndDate>=DateTime(" + lastDayString + ")))" 

                //Get employee list 
                let urlEmployeeDetail = "https://api.xero.com/payroll.xro/1.0/Employees/" +  employee.system_employee_id
                let employeesDetailPromise = requestXeroApi(urlEmployeeDetail, headers)

                //Get pay items list
                let urlPayItemList = "https://api.xero.com/payroll.xro/1.0/PayItems" 
                let payItemListJsonPromise = requestXeroApi(urlPayItemList, headers) 

                const [employeesDetailJson, payItemListJson] = await Promise.all([employeesDetailPromise, payItemListJsonPromise]);

                let hmStartDayPayslipHistoryOfEmployees = {}
                let weeksToCheckPayslipHistory = 4
                if(employee.weeks_checking_payslip_history > weeksToCheckPayslipHistory){
                    weeksToCheckPayslipHistory = employee.weeks_checking_payslip_history
                }
                let dataTmp = new Date()
                dataTmp = dataTmp.addDays(-1 * employee.weeks_checking_payslip_history * 7)
                hmStartDayPayslipHistoryOfEmployees[employee.system_employee_id] = dataTmp.getTime()
                
                let hmSalaryWagePayItem = {}
                //Only get EarningsType = ORDINARYTIMEEARNINGS/OVERTIMEEARNINGS
                if(payItemListJson != null && payItemListJson.PayItems != null && payItemListJson.PayItems.EarningsRates != null){
                    for(let k = 0; k < payItemListJson.PayItems.EarningsRates.length; k++){
                        let earningRate = payItemListJson.PayItems.EarningsRates[k]
                        if(earningRate.EarningsType == "ORDINARYTIMEEARNINGS" || earningRate.EarningsType == "OVERTIMEEARNINGS"){
                            earningRate.AccountCode = 477// default
                            hmSalaryWagePayItem[earningRate.EarningsRateID] = earningRate
                        }
                    }
                }
                
                let hmEmployeeDetectionData = {}
                let employeesList = new Array()
                if(employeesDetailJson != null && employeesDetailJson.Employees != null && employeesDetailJson.Employees.length > 0){
                    let employeeDetail = employeesDetailJson.Employees[0]

                    //Need update time for terminationDate and startDate to template
                    if(employeeDetail.StartDate != null){
                        let startDateEmployeeString = employeeDetail.StartDate.replace("/Date(", '').replace(")/", '')
                        if(startDateEmployeeString.indexOf("+") > -1) {
                            employeeDetail.StartDateTimestamp = Number(startDateEmployeeString.substring(0, startDateEmployeeString.indexOf("+")))
                        } else {
                            employeeDetail.StartDateTimestamp = Number(startDateEmployeeString)
                        }
                    }
                    if(employeeDetail.TerminationDate != null){
                        let terminationDateString = employeeDetail.TerminationDate.replace("/Date(", '').replace(")/", '')
                        if(terminationDateString.indexOf("+") > -1) {
                            employeeDetail.TerminationDateTimestamp = Number(terminationDateString.substring(0, terminationDateString.indexOf("+")))
                        } else {
                            employeeDetail.TerminationDateTimestamp = Number(terminationDateString)
                        }
                    }

                    //Save earning rate for each employee
                    let arrSalaryEarningsRate = new Array()
                    if(employeeDetail.PayTemplate != null && employeeDetail.PayTemplate.EarningsLines != null){
                        for(let k = 0; k < employeeDetail.PayTemplate.EarningsLines.length; k++){
                            let earningsLine = employeeDetail.PayTemplate.EarningsLines[k]
                            if((earningsLine.CalculationType == "ANNUALSALARY" || earningsLine.CalculationType == "ENTEREARNINGSRATE") && hmSalaryWagePayItem.hasOwnProperty(earningsLine.EarningsRateID)){
                                let earningsRate = hmSalaryWagePayItem[earningsLine.EarningsRateID]
                                let salaryEarningsRate = {}
                                salaryEarningsRate.earnings_rate_id = earningsRate.EarningsRateID
                                salaryEarningsRate.name = earningsRate.Name
                                salaryEarningsRate.account_code = earningsRate.AccountCode
                                salaryEarningsRate.earnings_type = earningsRate.EarningsType
                                salaryEarningsRate.calculation_type = earningsLine.CalculationType
                                //ANNUALSALARY
                                salaryEarningsRate.annual_salary = earningsLine.AnnualSalary
                                salaryEarningsRate.number_of_units_per_week = earningsLine.NumberOfUnitsPerWeek
                                //ENTEREARNINGSRATE
                                salaryEarningsRate.rate_per_unit = earningsLine.RatePerUnit
                                salaryEarningsRate.normal_number_of_units = earningsLine.NormalNumberOfUnits
                                arrSalaryEarningsRate.push(salaryEarningsRate)
                            }
                        }
                    }
                    if(hmEmployeeDetectionData.hasOwnProperty(employeeDetail.EmployeeID)){
                        hmEmployeeDetectionData[employeeDetail.EmployeeID].xero_salary_earnings_rates = arrSalaryEarningsRate
                    } else {
                        let xeroSalaryPayrunPayslip = {}
                        xeroSalaryPayrunPayslip.employee_system_id = employeeDetail.EmployeeID
                        xeroSalaryPayrunPayslip.xero_salary_earnings_rates = arrSalaryEarningsRate
                        hmEmployeeDetectionData[employeeDetail.EmployeeID] = xeroSalaryPayrunPayslip
                    }

                    employeesList.push(employeeDetail)
                }
                
                //Decrease number of weeks to get start date
                let startDate = new Date(date.getFullYear(), date.getMonth(), 1)
                startDate = startDate.addDays(-1 * weeksToCheckPayslipHistory * 7)
                let startDateString = dateFormat(startDate, "yyyy,mm,dd")

                //Get history payslip to check Working status of each employee -> go to today
                let endDateStringofPayslip = dateFormat(date, "yyyy,mm,dd")
                //Check timesheets to check payroll type Timesheet/Salary for each employee
                lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
                let endDateStringOfTimeshet = dateFormat(lastDay, "yyyy,mm,dd")

                //Check payslips history
                let arrayPayslipHistoryList = new Array()
                
                //get payrun xero
                let urlPayrunList = "https://api.xero.com/payroll.xro/1.0/PayRuns?where=(PayRunPeriodStartDate<=DateTime(" + startDateString + ") AND PayRunPeriodEndDate>=DateTime(" + startDateString + ")) OR (PayRunPeriodStartDate>=DateTime(" + startDateString + ") AND PayRunPeriodEndDate<=DateTime(" + endDateStringofPayslip + ")) OR (PayRunPeriodStartDate<=DateTime(" + endDateStringofPayslip + ") AND PayRunPeriodEndDate>=DateTime(" + endDateStringofPayslip + "))"
                let payrunListJsonPromise = requestXeroApi(urlPayrunList, headers);

                //get timesheet xero
                let urlTimesheetList = "https://api.xero.com/payroll.xro/1.0/Timesheets?where=EmployeeID=GUID(\"" + employee.system_employee_id + "\") AND ((StartDate<=DateTime(" + startDateString + ") AND EndDate>=DateTime(" + startDateString + ")) OR (StartDate>=DateTime(" + startDateString + ") AND EndDate<=DateTime(" + endDateStringOfTimeshet + ")) OR (StartDate<=DateTime(" + endDateStringOfTimeshet + ") AND EndDate>=DateTime(" + endDateStringOfTimeshet + ")))"
                let timesheetListJsonPromise = requestXeroApi(urlTimesheetList, headers);

                //get payroll calendar xero
                let urlPayrollCalendar = "https://api.xero.com/payroll.xro/1.0/PayrollCalendars"
                let payrollCalendarJsonPromise = requestXeroApi(urlPayrollCalendar, headers);
                //call api parallel
                const [payrunListJson, 
                    timesheetListJson, 
                    payrollCalendarJson] = await Promise.all([
                        payrunListJsonPromise,
                        timesheetListJsonPromise,
                        payrollCalendarJsonPromise
                    ])
                await sleep(2000);
                //check payrun 
                if(payrunListJson != null && payrunListJson.PayRuns != null){
                    await sleep(1000);
                    var curTime = new Date().getTime()
                    for(var m = 0; m < payrunListJson.PayRuns.length; m++){
                        var payrunObj = payrunListJson.PayRuns[m]
                        //Get Payrun Detail
                        var urlPayrunDetail = "https://api.xero.com/payroll.xro/1.0/PayRuns/" + payrunObj.PayRunID
                        var payrunDetailJson = await requestXeroApi(urlPayrunDetail, headers)
                        if(payrunDetailJson != null && payrunDetailJson.PayRuns != null){
                            var payslipIds = Array()
                            for(var l = 0; l < payrunDetailJson.PayRuns.length; l++){
                                var payrun = payrunDetailJson.PayRuns[l]
                                if(payrun.Payslips != null){
                                    for(var n = 0; n < payrun.Payslips.length; n++){
                                        var payslip = payrun.Payslips[n]
                                        //Check payslip history
                                        if(payslip.NetPay > 0){
                                            if(hmStartDayPayslipHistoryOfEmployees.hasOwnProperty(payslip.EmployeeID)){
                                                var endDateTimestampString = payrunObj.PayRunPeriodEndDate.replace("/Date(", '').replace(")/", '').replace("+0000", '')
                                                //Only check paysplips which have startdate in range of empployee
                                                if(endDateTimestampString != null && hmStartDayPayslipHistoryOfEmployees[payslip.EmployeeID] < Number(endDateTimestampString) && hmEmployeeDetectionData.hasOwnProperty(payslip.EmployeeID)){
                                                    //Have payslip history and allow withdraw money on CashD
                                                    hmEmployeeDetectionData[payslip.EmployeeID].is_payslip_history = 1
                                                }
                                            }
                                        }

                                        //Add to array to save payslip history to server
                                        payslip.PayRunID = payrunObj.PayRunID
                                        payslip.PayrollCalendarID = payrunObj.PayrollCalendarID
                                        var startTimeString = payrunObj.PayRunPeriodStartDate.replace("/Date(", '').replace(")/", '')
                                        if(startTimeString.indexOf("+") > -1) {
                                            payslip.PayRunPeriodStartDateTimestamp = Number(startTimeString.substring(0, startTimeString.indexOf("+")))
                                        } else {
                                            payslip.PayRunPeriodStartDateTimestamp = Number(startTimeString)
                                        }
                                        var endTimeString = payrunObj.PayRunPeriodEndDate.replace("/Date(", '').replace(")/", '')
                                        if(endTimeString.indexOf("+") > -1) {
                                            payslip.PayRunPeriodEndDateTimestamp = Number(endTimeString.substring(0, endTimeString.indexOf("+")))
                                        } else {
                                            payslip.PayRunPeriodEndDateTimestamp = Number(endTimeString)
                                        }
                                        arrayPayslipHistoryList.push(payslip)

                                        //Add payslip to database
                                        if(hmStartDayPayslipHistoryOfEmployees.hasOwnProperty(payslip.EmployeeID)){
                                            var payslipObject = await PayslipModel.findOne({company_id: companyObj._id, system_employee_id: payslip.EmployeeID, system_pay_run_id: payrunObj.PayRunID, payslip_id: payslip.PayslipID});
                                            if(payslipObject == null){
                                                var pl = new PayslipModel();
                                                pl.payslip_id = payslip.PayslipID;
                                                pl.company_id = companyObj._id;
                                                pl.system_employee_id = payslip.EmployeeID;
                                                pl.net_earning = payslip.NetPay;
                                                pl.gross_earnings = payslip.Wages;
                                                pl.system_pay_run_id = payrunObj.PayRunID;
                                                pl.system_pay_schedule_id = payrunObj.PayrollCalendarID;
                                                payslipObject = await pl.save()
                                            } else {
                                                await PayslipModel.findOneAndUpdate({"_id": payslipObject._id}, 
                                                { $set: {
                                                    net_earning : payslip.NetPay,
                                                    gross_earnings: payslip.Wages,
                                                    system_pay_schedule_id : payrunObj.PayrollCalendarID,
                                                    modified_at: new Date()
                                                }});
                                            }
                                            payslipIds.push(payslipObject._id)
                                        }
                                    }
                                }
                            }
                            //Remove other payslips
                            await PayslipModel.deleteMany({company_id: companyObj._id, system_pay_run_id: payrunObj.PayRunID, system_employee_id: employee.system_employee_id, _id: {$nin: payslipIds}})
                        }
                        var sub = new Date().getTime() - curTime;
                        //KeyPay API limit 4 requests/1s
                        if(sub < 1050){
                            await sleep(1050 - sub);
                        }
                        curTime = new Date().getTime()
                    } 
                }
                
                //Check timesheet to get Salary or Timesheet TYPE
                if(timesheetListJson != null && timesheetListJson.Timesheets != null){
                    for(let m = 0; m < timesheetListJson.Timesheets.length; m++){
                        let item = timesheetListJson.Timesheets[m]
                        if(hmStartDayPayslipHistoryOfEmployees.hasOwnProperty(item.EmployeeID)){
                            let endDateTimestampString = item.EndDate.replace("/Date(", '').replace(")/", '').replace("+0000", '')
                            //Only check paysplips which have startdate in range of empployee
                            if(endDateTimestampString != null && hmStartDayPayslipHistoryOfEmployees[item.EmployeeID] < Number(endDateTimestampString) && hmEmployeeDetectionData.hasOwnProperty(item.EmployeeID)){
                                //Have timesheet, so TYPE = 2
                                hmEmployeeDetectionData[item.EmployeeID].salary_wag = 2
                            }
                        }
                    }
                }
                //Get Payroll Calendar
                if(payrollCalendarJson != null && payrollCalendarJson.PayrollCalendars != null){
                    for(let m = 0; m < payrollCalendarJson.PayrollCalendars.length; m++){
                        let item = payrollCalendarJson.PayrollCalendars[m]
                        let startDateStringCalendar = item.StartDate.replace("/Date(", '').replace(")/", '')
                        if(startDateStringCalendar.indexOf("+") > -1) {
                            item.StartDateTimestamp = Number(startDateStringCalendar.substring(0, startDateStringCalendar.indexOf("+")))
                        } else {
                            item.StartDateTimestamp = Number(startDateStringCalendar)
                        }
                    }
                }
                
                let salaryPayrunPayslips = new Array()
                Object.keys(hmEmployeeDetectionData).forEach(key => {
                    salaryPayrunPayslips.push(hmEmployeeDetectionData[key]) 
                })

                let deductionTypes = new Array()
                if(payItemListJson != null && payItemListJson.PayItems != null && payItemListJson.PayItems.DeductionTypes != null){
                    deductionTypes = payItemListJson.PayItems.DeductionTypes
                }

                if(payrollCalendarJson != null){
                    await syncXeroSalaryPayRunPayslipHistoryFunction(companyObj._id, salaryPayrunPayslips, payrollCalendarJson.PayrollCalendars, arrayPayslipHistoryList, employeesList, deductionTypes)
                } else {
                    console.log("Fail: 429 Too Many Requests");
                }

                //Sync all timesheets
                let timesheetsJson = await requestXeroApi(urlTimesheets, headers)
                if(timesheetsJson?.Timesheets?.length > 0){
                    for(let k = 0; k < timesheetsJson.Timesheets.length; k++){
                        let timesheet = timesheetsJson.Timesheets[k]
                        if(employeesDetailJson?.Employees?.length > 0){
                            let empObj = employeesDetailJson.Employees[0]
                            if(timesheet.EmployeeID == empObj.EmployeeID){
                                timesheet.Employee = empObj
                                timesheet.StartDateTimestamp = timesheet.StartDate.replace("/Date(", '').replace(")/", '')
                                timesheet.EndDateTimestamp = timesheet.EndDate.replace("/Date(", '').replace(")/", '')
                                for(let m = 0; m < timesheet.TimesheetLines.length; m++){
                                    timesheet.TimesheetLines[m].EarningsRate = getEarningRateById(timesheet.TimesheetLines[m].EarningsRateID, payItemListJson.PayItems.EarningsRates)
                                }
                                xeroTimsheets.push(timesheet)
                            }
                        }
                    }
                }
                //Start to sync data
                const syncXeroTimesheets = syncXeroTimesheetsFunction(xeroTimsheets, companyObj._id, firstDayStringCashD, lastDayStringCashD, employee.system_employee_id)

                const findAndUpdateCompany = CompanyModel.findOneAndUpdate({"_id": companyObj._id}, {$set: {last_synced: new Date()}});

                await Promise.all([syncXeroTimesheets, findAndUpdateCompany])
            } else {
                //Send mail to request Refresh Token
                await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                    { $set: {
                        "is_fail_system_refresh_token": true
                    }});
                if(companies != null && companies.length == 1){
                    return false
                }
            }
        } else {
            //Send mail to request Refresh Token
            await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                { $set: {
                    "is_fail_system_refresh_token": true
                }});
            if(companies != null && companies.length == 1){
                return false
            }
        }
    } else {
        //Send mail to request Refresh Token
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