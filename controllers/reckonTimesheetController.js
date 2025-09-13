require('dotenv').config();
var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var configModel = require('../config/config');
var router = express.Router();
var StaffModel = require("../models/staff");
var SystemModel = require("../models/system");
var CompanyModel = require("../models/company");
var PayPeriod = require("../models/pay_period");
var PayDeduction = require("../models/pay_deduction");
var PayCalculate = require("../models/pay_calculate");
var DeviceModel = require("../models/device");
var AlertNotificationModel = require("../models/alert_notification");
var dateFormat = require('dateformat');
var pushNotification = require("../config/pushNotification");
var request = require('request');
var querystring = require('querystring');
var builder = require('xmlbuilder');
var Enum = require('enum');
var PayrollCalendarModel = require("../models/xero/xero_payroll_calendar");

var ReckonTimesheetModel = require("../models/reckon/reckon_timesheet");
var ReckonTimesheetRequestModel = require("../models/reckon/reckon_timesheet_request");

var XeroSalaryEarningsRate = require("../models/xero/xero_salary_earnings_rate");
var XeroDeductionTypeModel = require("../models/xero/xero_deduction_type");

var UnregisteredStaffModel = require("../models/keypay/unregistered_staff");
var WorkingDayMark = require("../models/working_day_mark");
var BankAccountModel = require("../models/bank_infor");
var DeductionFileModel = require("../models/deduction_file");
var DeductionFilePeriodModel = require("../models/deduction_file_period");
var DeductionFileStaffModel = require("../models/deduction_file_staff");
var SettingsModel = require("../models/setting");
var userController = require('./userController');
var deductionFileController = require('./deductionFileController');
var DeductionMappingModel = require("../models/deduction_mapping");
var GlobalModel = require("../config/global");
var LenderLinkCompanyModel = require("../models/lender_link_company");
var LenderModel = require("../models/lender");

var CommonController = require("./commonController");
const deduction = require('../models/deduction');
var TimesheetStatus = new Enum({'PENDING': 0, 'APPROVED': 1, 'ACCEPTED': 2, 'REJECTED': 3, 'REQUESTED': 4});
var StaffStatus = new Enum({'SUSPEND': 0, 'ACTIVE': 1, 'UNINVITE': 2, 'TERMINATED': 3});

function sleep(ms) {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
}

exports.syncDataOfReckonService = async function(req, res) {
    //Inrease timeout to 2 hours
    if(req != null){
        req.setTimeout(7200000)
    }

    var systemObj = await SystemModel.findOne({code :"RECKON"})
    if(systemObj == null){
        return;
    }
    var companies = await CompanyModel.find({system_id: systemObj._id})
    await syncDataOfReckonServiceMethod(req, systemObj, companies)
    if(res != null){
        return res.json({success: true, data: true, result: "Synced Reckon."});
    }
}

async function syncDataOfReckonServiceMethod(req, systemObj, companies){
    var mainUrl = "https://api.reckon.com/r1/"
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
                Authorization: "Basic " + Buffer.from(process.env.RECKON_CLIENT_ID + ":" + process.env.RECKON_CLIENT_SECRET).toString('base64'),
                "Content-Type" : "application/x-www-form-urlencoded"
            }
            let body = {
                grant_type: "refresh_token",
                refresh_token: companyObj.system_refresh_token
            }
            var formData = querystring.stringify(body);
            let urlRefreshToken = "https://identity.reckon.com/connect/token";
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
                var schedulePayrunDay = new Date();
                schedulePayrunDay.addMonths(-2)
                //Set to end of day
                lastDay = lastDay.addHours(23)
                var firstDayString = dateFormat(firstDay, "yyyy-mm-dd")
                var lastDayString = dateFormat(lastDay, "yyyy-mm-dd")
                var schedulePayrunDayString = dateFormat(schedulePayrunDay, "yyyy-mm-dd")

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
                let urlCompanyInfo = mainUrl + companyObj.system_company_id + "/companyinfo"
                let companyInfoSystemJson = await requestPayrollApi(urlCompanyInfo, headers)
                if(companyInfoSystemJson?.CompanyId){
                    companyUpdatingData = {
                        ...companyUpdatingData,
                        company_name: companyInfoSystemJson.CompanyName,
                        abn: companyInfoSystemJson.TaxNumber,
                        email_company: companyInfoSystemJson.ReplyToEmailAddress,
                        phone_company: companyInfoSystemJson.PhoneCode != null && companyInfoSystemJson.PhoneNumber != null ? companyInfoSystemJson.PhoneCode + companyInfoSystemJson.PhoneNumber : null,
                        address: companyInfoSystemJson.LegalAddress?.Line1 || null,
                        state: companyInfoSystemJson.LegalAddress?.State || null,
                        suburb: companyInfoSystemJson.LegalAddress?.Suburb || null,
                        postcode: companyInfoSystemJson.LegalAddress?.Postcode || null,
                    }
                }      
                //Update company info
                await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                                                    { $set: companyUpdatingData});                      

                //Get timesheets in current month
                const urlTimesheets = mainUrl + companyObj.system_company_id + "/timesheets/entry?$filter= Date ge " + firstDayString  +" and Date le " + lastDayString
                
                const timesheetsJsonPromise = requestPayrollApi(urlTimesheets, headers)    

                //Sync deduction category
                const urlDeductionCategoryList = mainUrl + companyObj.system_company_id + "/payroll/payrollitems" 
                const payDeductionCategoryListJsonPromise = requestPayrollApi(urlDeductionCategoryList, headers);

                const [ timesheetsJson, 
                        payDeductionCategoryListJson] = await Promise.all([
                                                            timesheetsJsonPromise, 
                                                            payDeductionCategoryListJsonPromise
                                                        ]);
                
                var expenseAccountId = null
                var expenseItemIds = Array()
                
                //check pay deduction category
                if(payDeductionCategoryListJson != null) {
                    for(var q = 0; q < payDeductionCategoryListJson.length; q++){
                        var deductionCategory = payDeductionCategoryListJson[q]
                        if(deductionCategory.PayItemTypeName == "Deduction"){
                            var conditionDeductionCategory = {
                                "company_id": companyObj._id,
                                "DeductionTypeID": deductionCategory.Id
                            }
                            var deductionCategoryObj = await XeroDeductionTypeModel.findOne(conditionDeductionCategory)
                            if(deductionCategoryObj == null){
                                var deductionCategoryModel = new XeroDeductionTypeModel();
                                deductionCategoryModel.company_id = companyObj._id;
                                deductionCategoryModel.DeductionTypeID = deductionCategory.Id;
                                deductionCategoryModel.Name = deductionCategory.FullName;
                                deductionCategoryModel.PayItemTypeName = deductionCategory.PayItemTypeName;
                                deductionCategoryModel.PayItemTypeId = deductionCategory.PayItemTypeId;
                                deductionCategoryModel.IncludeInTimeAccruals = deductionCategory.IncludeInTimeAccruals;
                                deductionCategoryObj = await deductionCategoryModel.save()
                            } else {
                                await XeroDeductionTypeModel.findOneAndUpdate({"_id": deductionCategoryObj._id}, 
                                { $set: {
                                        Name : deductionCategory.FullName,
                                        PayItemTypeName : deductionCategory.PayItemTypeName,
                                        PayItemTypeId : deductionCategory.PayItemTypeId,
                                        IncludeInTimeAccruals: deductionCategory.IncludeInTimeAccruals
                                    }});
                            }
                        } else if(deductionCategory.PayItemTypeName == "Earnings"){
                            expenseAccountId = deductionCategory.ExpenseAccountId
                            expenseItemIds.push(deductionCategory.Id)
                        }
                    }
                }

                //Sync all employees from Reckon to CashD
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
                var lenderOfCompany = null                
                if(lendeLinks.length > 0){
                    lenderOfCompany = lendeLinks[0].lender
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
                    var urlEmployeesList = mainUrl + companyObj.system_company_id + "/contacts/" + ITEM_COUNT + "?$filter=IsEmployee eq true&$skip=" + (currentPage*ITEM_COUNT)
                    var employeesListJson = await requestPayrollApi(urlEmployeesList, headers)
                    currentPage++;
                    if(employeesListJson.Items == null || employeesListJson.Items.length == 0){
                        break
                    }
                    hasData = employeesListJson.Items.length == ITEM_COUNT

                    
                    //Sync employee (information and payrate)
                    var currentTime = new Date().getTime()
                    for(var k = 0; k < employeesListJson.Items.length; k+=5){
                        var tasks = employeesListJson.Items.slice(k, k + 5).map(async employee => {
                            
                            var isSalaryWage = 1

                            var conditionEmployee = {
                                "company_id": companyObj._id,
                                "system_employee_id": employee.ContactId
                            }
                            var employeeObj = await StaffModel.findOne(conditionEmployee)

                            var employeeId = null

                            var postalState = null
                            if(Array.isArray(employee.Addresses) && employee.Addresses.length > 0){
                                postalState = employee?.Addresses[0]?.State || "";
                            }
                            if(employeeObj != null){
                                //Get employee detail
                                var urlEmployeeDetail = mainUrl + companyObj.system_company_id + "/payroll/contacts/" + employee.ContactId
                                var employeeDetailJson = await requestPayrollApi(urlEmployeeDetail, headers)
                                if(employeeDetailJson != null){
                                    employee = employeeDetailJson
                                }
                                
                                employeeId = employeeObj._id

                                var status = employeeObj.is_active
                                if(employeeObj.is_allow_login_other_system == 0 && !employee.IsActive){
                                    //Only for employee
                                    status = StaffStatus.TERMINATED.value
                                } else {
                                    if(employeeObj.is_active == StaffStatus.TERMINATED.value){
                                        status = StaffStatus.ACTIVE.value
                                    }
                                }
                                
                                //Need to remove this employee on Tmp staff collection
                                const deleteUnregisteredStaff = UnregisteredStaffModel.deleteMany({  "company_id": companyObj._id,
                                                                        "system_employee_id": employee.ContactId});
                                
                                var rates = Array()
                                if(employee?.EmployeeData?.PaySetup != null){
                                    var rateArray = employee.EmployeeData.PaySetup?.Earnings || []
                                    for(var l = 0; l < rateArray.length; l++){
                                        if(expenseItemIds.includes(rateArray[l].PayItemsEarningsId)){
                                            var rate  = new XeroSalaryEarningsRate()
                                            rate.earnings_rate_id = rateArray[l].Id
                                            rate.payroll_payitem_id = rateArray[l].PayItemsEarningsId
                                            rate.name = rateArray[l].PayItemName
                                            rate.qty = rateArray[l].Qty
                                            rate.rate = rateArray[l].Rate
                                            rate.is_base_rate = rateArray[l].IsBaseRate
                                            rate.rate_basis = rateArray[l].RateBasis
                                            rates.push(rate)
                                        }
                                    }
                                }

                                var paySchedule = null
                                //Save pay schedule
                                if(employee?.EmployeeData?.PayScheduleId != null){
                                    paySchedule = await PayrollCalendarModel.findOne({company_id: companyObj._id, PayrollCalendarID: employee.EmployeeData.PayScheduleId})
                                    if(paySchedule == null){
                                        var payScheduleObj =  new PayrollCalendarModel()
                                        payScheduleObj.company_id = companyObj._id
                                        payScheduleObj.PayrollCalendarID = employee.EmployeeData.PayScheduleId
                                        payScheduleObj.CalendarType = employee.EmployeeData.PayFrequencyId
                                        payScheduleObj.Name = employee.EmployeeData.PaySchedule
                                        paySchedule = await payScheduleObj.save()
                                    }
                                }

                                // //Remove banks which are deleted from Reckon
                                // const deleteBankAccount = BankAccountModel.deleteMany({staff_id : employeeObj._id, is_from_other_system: true, _id: {$nin: bankIds}})
                                let address = ""
                                if(employee?.Addresses?.length > 0){
                                    let addressObj = employee.Addresses[0]
                                    address += addressObj.Line1 != null ? addressObj.Line1 + ", " : ""
                                    address += addressObj.Suburb != null ? addressObj.Suburb + ", " : ""
                                    address += addressObj.State != null ? addressObj.State + ", " : ""
                                    address += addressObj.Postcode != null ? addressObj.Postcode + ", " : ""
                                    address += addressObj.Country != null ? addressObj.Country + ", " : ""

                                    if(address.length > 0){
                                        address = address.substring(0, address.length-2)
                                    }
                                }
                                const updateStaff = StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                                    { $set: {
                                            first_name: employee.FirstNameBranchName,
                                            last_name: employee.SurnameBusinessName,
                                            fullname: employee.FirstNameBranchName + " " + employee.SurnameBusinessName,
                                            xero_salary_earnings_rates: rates,
                                            xero_pay_calendar_id: paySchedule?._id || null,
                                            suburb: postalState,
                                            is_active: status,
                                            start_date: employee?.EmployeeData?.HireDate || null,
                                            mobile: employee.MobileCode != null && employee.MobileNumber != null ? employee.MobileCode + employee.MobileNumber : null,
                                            phone: employee.AreaCode != null && employee.PhoneNumber != null ? employee.AreaCode + employee.PhoneNumber : null,
                                            address: address,
                                            system_payroll_calendar_id: paySchedule?.PayrollCalendarID || null
                                    }});
                                await Promise.all([updateStaff, deleteUnregisteredStaff])

                                //Sync bank account
                                if(employee?.EmployeeData?.Payments != null){
                                    var bankIds = Array()
                                    for(var u = 0; u < employee.EmployeeData.Payments.length; u++){
                                        var bank = employee.EmployeeData.Payments[u]
                                        if(bank?.AccountNumber?.length > 0){
                                            var conditionBank = {
                                                "staff_id": employeeObj._id,
                                                "bank_system_id": bank.BankAccountID
                                            } 
                                            var bankObj = await BankAccountModel.findOne(conditionBank)
                                            var hidenBankNumber = await CommonController.generateBankNumber(bank.AccountNumber)
                                            var encryptionBankNumber = await CommonController.encryption(employeeObj.encryption_key, bank.AccountNumber)
                                            var encryptionbsbNumber = await CommonController.encryption(employeeObj.encryption_key, bank.Bsb)
    
                                            if(bankObj != null){
                                                await BankAccountModel.findOneAndUpdate({"_id": bankObj._id}, 
                                                { $set: {
                                                        bank_name: bank.BankName,
                                                        bank_account_name: bank.AccountName,
                                                        bank_bsb_number: "",
                                                        bank_bsb_number_encryption: encryptionbsbNumber,
                                                        bank_account_number: hidenBankNumber,
                                                        bank_account_number_encryption: encryptionBankNumber,
                                                        is_from_other_system: true
                                                }});
                                                bankIds.push(bankObj._id)
                                            } else {
                                                var bankAccount = new BankAccountModel();
                                                bankAccount.staff_id = employeeObj._id,
                                                bankAccount.bank_system_id = bank.BankAccountID,
                                                bankAccount.bank_name = bank.BankName,
                                                bankAccount.bank_account_name = bank.AccountName,
                                                bankAccount.bank_bsb_number = "",
                                                bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
                                                bankAccount.bank_account_number = hidenBankNumber,
                                                bankAccount.bank_account_number_encryption = encryptionBankNumber,
                                                bankAccount.is_from_other_system = true      
                                                var ba = await bankAccount.save()
                                                bankIds.push(ba._id)
                                            }
                                        }
                                    }
                                    //Remove banks which are deleted from Reckon
                                    const deleteBankAccount = BankAccountModel.deleteMany({staff_id : employeeObj._id, is_from_other_system: true, _id: {$nin: bankIds}})
                                    const updateStaff = StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                                        { $set: {
                                                is_bank_account_encrypted: true
                                        }});
                                    await Promise.all([deleteBankAccount, updateStaff])
                                }
                                
                            } else {
                                if(employee.IsActive){
                                    // Add to TMP table
                                    var conditionEmployee = {
                                        "company_id": companyObj._id,
                                        "system_employee_id": employee.ContactId
                                    }
                                    var employeeObj = await UnregisteredStaffModel.findOne(conditionEmployee)
                                    if(employeeObj != null){
                                        tmpEmployeeId = employeeObj._id;
                                        await UnregisteredStaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                                        { $set: {
                                                first_name: employee.FirstNameBranchName,
                                                last_name: employee.SurnameBusinessName,
                                                fullname: employee.FirstNameBranchName + " " + employee.SurnameBusinessName,
                                                email: employee.Email ,
                                                salary_wag: isSalaryWage,
                                                suburb: postalState,
                                                start_date: employee.EmployeeData?.HireDate || null
                                        }});
                                    } else {
                                        var tmpStaff = new UnregisteredStaffModel();
                                        tmpStaff.company_id = companyObj._id
                                        tmpStaff.first_name = employee.FirstNameBranchName
                                        tmpStaff.last_name = employee.SurnameBusinessName
                                        tmpStaff.email = employee.Email
                                        tmpStaff.system_user_id = employee.ContactId
                                        tmpStaff.system_employee_id = employee.ContactId
                                        tmpStaff.fullname = employee.FirstNameBranchName + " " + employee.SurnameBusinessName
                                        tmpStaff.salary_wag = isSalaryWage
                                        tmpStaff.suburb = postalState       
                                        tmpStaff.start_date = employee?.EmployeeData?.HireDate || null
                                        var emp = await tmpStaff.save()
                                        tmpEmployeeId = emp._id
                                    }
                                } else {
                                    await UnregisteredStaffModel.deleteOne({"company_id": companyObj._id, "system_employee_id": employee.ContactId})
                                }
                            }
                        })
                        await Promise.all(tasks).then( (result) => { });

                        var sub = new Date().getTime() - currentTime;
                        //Reckon API limit 4 requests/1s
                        if(sub < 1050){
                            await sleep(1050 - sub);
                        }
                        currentTime = new Date().getTime()
                    }
                }

                //Sync bank accounts of company
                var setting = await SettingsModel.findOne({})
                if(setting != null){
                    const urlCompanyBankList = mainUrl + "v2/"+ companyObj.system_company_id + "/ledgeraccounts?$filter=accountType eq 'CurrentAsset_Bank'" 
                    const companyBankListJson = await requestPayrollApi(urlCompanyBankList, {...headers, "Ocp-Apim-Subscription-Key" : process.env.RECKON_SUBSCRIPTIONS_PRIMARY_KEY});
                    if(companyBankListJson != null && companyBankListJson.list != null){
                        var bankIds = Array()
                        for(var l = 0; l < companyBankListJson.list.length; l++){
                            var bank = companyBankListJson.list[l] || [];
                            if(bank?.bankAccount?.bankAccountNumber != null){
                                var conditionBank = {
                                    "company_id": companyObj._id,
                                    "bank_system_id": bank.id
                                } 
                                var bankObj = await BankAccountModel.findOne(conditionBank)
                                var hidenBankNumber = await CommonController.generateBankNumber(bank.bankAccount.bankAccountNumber)
                                var encryptionBankNumber = await CommonController.encryption(setting.encryption_key, bank.bankAccount.bankAccountNumber)
                                var encryptionbsbNumber = await CommonController.encryption(setting.encryption_key, bank.bankAccount.bankBranchNumber)

                                var bankName = null
                                if(bank?.bankAccount?.financialInstitution?.name != null){
                                    bankName = bank.bankAccount.financialInstitution.name.split(' ').map(function(item){return item[0]}).join('');
                                }

                                if(bankObj != null){
                                    await BankAccountModel.findOneAndUpdate({"_id": bankObj._id}, 
                                    { $set: {
                                            bank_name: bankName,
                                            bank_account_name: bank.name.replace("Bank - ", ""),
                                            bank_bsb_number: "",
                                            bank_bsb_number_encryption: encryptionbsbNumber,
                                            bank_account_number: hidenBankNumber,
                                            bank_account_number_encryption: encryptionBankNumber,
                                            bank_apca_id: bank?.bankAccount?.payerIdentifier || null,
                                            bank_company_name: companyObj.company_name,
                                            is_from_other_system: true
                                    }});
                                    bankIds.push(bankObj._id)
                                } else {
                                    var bankAccount = new BankAccountModel();
                                    bankAccount.company_id = companyObj._id,
                                    bankAccount.bank_system_id = bank.id,
                                    bankAccount.bank_name = bankName,
                                    bankAccount.bank_account_name =  bank.name.replace("Bank - ", ""),
                                    bankAccount.bank_bsb_number = "",
                                    bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
                                    bankAccount.bank_account_number = hidenBankNumber,
                                    bankAccount.bank_account_number_encryption = encryptionBankNumber,
                                    bankAccount.bank_apca_id = bank?.bankAccount?.payerIdentifier || null,
                                    bankAccount.bank_company_name = companyObj.company_name,
                                    bankAccount.is_from_other_system = true      
                                    var ba = await bankAccount.save()
                                    bankIds.push(ba._id)
                                }
                            }
                        }
                        await BankAccountModel.deleteMany({company_id : companyObj._id, is_from_other_system: true, _id: {$nin: bankIds}})
                    }
                }

                var timesheetExistedOfCurrentMonthCondition = {
                    company_id : companyObj._id,
                    date: { $gte: firstDayString },
                    date: { $lte: lastDayString }
                }
                var timesheetExistedOfCurrentMonth = await ReckonTimesheetModel.find(timesheetExistedOfCurrentMonthCondition, {timesheetId: 1});
                var existedTimesheetIds = Array()
                for(var l = 0; l < timesheetExistedOfCurrentMonth.length; l++){
                    existedTimesheetIds.push(timesheetExistedOfCurrentMonth[l].timesheetId)
                }

                var systemEmployeeIds = Array()
                if(timesheetsJson != null){
                    for(var m = 0;  m < timesheetsJson.length; m+=10){
                        var timesheeetTasks = timesheetsJson.slice(m, m + 10).map(async timesheet => {
                            var timesheetConditions = {
                                company_id : companyObj._id,
                                timesheetId: timesheet.TimesheetEntryId
                            }
                            var timesheetExisted = await ReckonTimesheetModel.findOne(timesheetConditions);
                            
                            existedTimesheetIds = existedTimesheetIds.filter(function(item) {
                                return item != timesheet.TimesheetEntryId
                            })
                            //Calculate:  Total hours and total breaks of each timesheet
                            var times = timesheet.Time.split(':')
                            
                            var workedHours = Number(times[0]) + Number(times[1])/60
                            if(timesheetExisted == null){
                                var cashDStatus = TimesheetStatus.PENDING.value
                                if(timesheet.ApprovalStatus == 3){
                                    cashDStatus = TimesheetStatus.APPROVED.value
                                }
                                var timesheetObject = new ReckonTimesheetModel();
                                timesheetObject.company_id = companyObj._id;
                                timesheetObject.timesheetId = timesheet.TimesheetEntryId;
                                timesheetObject.CasdDStatus = cashDStatus;
                                timesheetObject.employeeId = timesheet.EmployeeId;
                                timesheetObject.date = timesheet.Date.substring(0,19);
                                timesheetObject.workedHours = workedHours.toFixed(5),
                                timesheetObject.status = timesheet.ApprovalStatus;
                                timesheetObject.payrollPayItemId = timesheet.PayrollPayItemId
                                await timesheetObject.save()
                            } else {
                                var cashDStatus = timesheetExisted.CasdDStatus
                                if(timesheet.ApprovalStatus == 3){
                                    if(cashDStatus != TimesheetStatus.APPROVED.value){
                                        cashDStatus = TimesheetStatus.APPROVED.value
                                        //Update all requests with PENDING status of this timesheet to Accepted
                                        await ReckonTimesheetModel.findOneAndUpdate({"timesheet_id": timesheetExisted._id}, 
                                            { $set: {
                                                status: TimesheetStatus.ACCEPTED.key
                                            }});
                                    }
                                }
                                // else if (timesheet.ApprovalStatus < 3){
                                //     if(cashDStatus != TimesheetStatus.PENDING.value){
                                //         cashDStatus = TimesheetStatus.PENDING.value
                                //         //Update all requests to PENDING
                                //         await ReckonTimesheetModel.findOneAndUpdate({"timesheet_id": timesheetExisted._id}, 
                                //             { $set: {
                                //                 status: TimesheetStatus.PENDING.key
                                //             }});
                                //     }
                                // }
                                await ReckonTimesheetModel.findOneAndUpdate({"_id": timesheetExisted._id}, 
                                { $set: {
                                        CasdDStatus: cashDStatus,
                                        date : timesheet.Date.substring(0,19),
                                        workedHours: workedHours.toFixed(5),
                                        status : timesheet.ApprovalStatus,
                                        payrollPayItemId : timesheet.PayrollPayItemId
                                    }});
                            }
                            if(systemEmployeeIds.indexOf(timesheet.EmployeeId) == -1){
                                systemEmployeeIds.push(timesheet.EmployeeId)
                            }
                        })
                        await Promise.all(timesheeetTasks)
                    }
                }

                if(systemEmployeeIds.length > 0){
                    await StaffModel.updateMany({"company_id": companyObj._id, "system_employee_id": {$in : systemEmployeeIds}}, 
                                                    { $set: {
                                                            "salary_wag": 2
                                                        }
                                                });
                }
                
                if(existedTimesheetIds.length > 0){
                    await ReckonTimesheetModel.deleteMany({company_id : companyObj._id, timesheetId: {$in: existedTimesheetIds}});
                } 

                await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, {$set: {last_synced: new Date()}});


                var scheduleNotConfigs = await PayrollCalendarModel.aggregate([
                                                    {$match : {StartDateTimestamp: {$in: [null, 0]}} },
                                                    {$lookup:
                                                        {
                                                            from: "staffs",
                                                            let : {
                                                                "payrollCalendarID": "$PayrollCalendarID"
                                                              },
                                                            pipeline: [
                                                                            {
                                                                              "$match": {
                                                                                "$expr": {
                                                                                  "$and": [
                                                                                    {
                                                                                      "$eq": ["$system_payroll_calendar_id", "$$payrollCalendarID"]
                                                                                    },
                                                                                    {
                                                                                      "$eq": ["$company_id", companyObj._id]
                                                                                    }
                                                                                  ]
                                                                                }
                                                                              }
                                                                            }																	
                                                                      ],
                                                            as: 'staffs'
                                                        }
                                                    }
                                        ]);
                if(scheduleNotConfigs.length > 0){
                    //Get pay schedule
                    var urlPayRunList = mainUrl + companyObj.system_company_id + "/payroll/payruns?$filter= PayEndingDate gt " + schedulePayrunDayString
                    var payRunJson = await requestPayrollApi(urlPayRunList, headers)
                    if(payRunJson != null){
                        var hmSchedules = {}
                        for(var p = 0; p < scheduleNotConfigs.length; p++){
                            var employeeSystemIds = new Array()
                            for(var h = 0; h < scheduleNotConfigs[p].staffs.length; h++){
                                employeeSystemIds.push(scheduleNotConfigs[p].staffs[h].system_employee_id)
                            }
                            if(employeeSystemIds.length > 0){
                                hmSchedules[scheduleNotConfigs[p].PayrollCalendarID] = employeeSystemIds
                            }
                        }
                        
                        for(var p = 0; p < payRunJson.length > 0; p++){
                            var urlPayRunDetail = mainUrl + companyObj.system_company_id + "/payroll/payruns/" + payRunJson[p].Id
                            var payrunDetail = await requestPayrollApi(urlPayRunDetail, headers)
                            if(payrunDetail != null && payrunDetail.EmployeeData != null){
                                Object.keys(hmSchedules).forEach(async (key) => {
                                    var empIds = hmSchedules[key]
                                    var count = 0
                                    for(var t = 0; t < payrunDetail.EmployeeData.length; t++){
                                        if(empIds.includes(payrunDetail.EmployeeData[t]?.EmployeeId)){
                                            count++
                                            if(count == 5){
                                                break
                                            }
                                        }
                                    }
                                    //Least 5 employees(or 65%) appears in this payrun, then we will update schedule
                                    if((count == 5) || (count/empIds.length > 0.65)){
                                        var startTime = new Date(payRunJson[p].PayStartingDate)
                                        await PayrollCalendarModel.findOneAndUpdate({PayrollCalendarID: key, company_id: companyObj._id}, {StartDateTimestamp: startTime.getTime()})
                                        delete hmSchedules[key]
                                    }
                                })
                            }
                            if(Object.size(hmSchedules) == 0){
                                break
                            }
                        }
                    }
                }                        
                

                const getPaySchedules = PayrollCalendarModel.find({company_id: companyObj._id, StartDateTimestamp: {$ne: null}});
                const getStaffs = StaffModel.find({company_id: companyObj._id})

                const [
                    listSchedules,
                    staffs,
                ] = await Promise.all([
                    getPaySchedules,
                    getStaffs
                ])
                //General Pay Period default
                for(var h = 0; h < listSchedules.length; h++){
                    var schedule = listSchedules[h]
                    //General default period by payroll calendar ID
                    var startDate = new Date(schedule.StartDateTimestamp)
                    var today = new Date()

                    var diffTime = today.getTime() - startDate.getTime();
                    var diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                    if(diffTime > 0){
                        diffDays = diffDays - 1
                    }

                    var startNewPeriod = null
                    var endNewPeriod = null
                    if(schedule.CalendarType === "1"){
                        // Week
                        var divDays = parseInt(diffDays/7)
                        if(diffTime < 0){
                            divDays = divDays - 1
                        }
                        startNewPeriod = startDate.addDays(divDays*7).getTime()
                        endNewPeriod = startDate.addDays(divDays*7 + 6).getTime()
                    } else if(schedule.CalendarType === "2"){
                        // Forninghtly
                        var totalDaysOfPeriod = 7 * 2
                        var divDays = parseInt(diffDays/totalDaysOfPeriod)
                        if(diffTime < 0){
                            divDays = divDays - 1
                        }
                        startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
                        endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
                    } else if(schedule.CalendarType === "3"){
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
                            "xero_pay_calendar_id": schedule._id
                        }
                        var payPeriod = await PayPeriod.findOne(conditionPeriod)
                        if(payPeriod == null){
                            var newPayPeriod = new PayPeriod({
                                company_id: companyObj._id,
                                start_date: firstDayString,
                                end_date: lastDayString,
                                xero_pay_calendar_id: schedule._id,
                                pay_calendar_type: schedule.CalendarType,
                                type_period: 1,
                                created_date: new Date()
                            });
                            payPeriodObj = await newPayPeriod.save(); 
                        }
                    }
                }

                //General default periods for each employee
                for(var s = 0; s < staffs.length; s++){
                    var staff = staffs[s]
                    if(staff.xero_pay_calendar_id == null){
                        continue
                    }
                    var paySchedule = await PayrollCalendarModel.findOne({"_id": staff.xero_pay_calendar_id, StartDateTimestamp: {$ne: null}})
                    if(paySchedule != null) {
                        //Get current period
                        var today = new Date();
                        today.setUTCHours(0, 0, 0, 0)
                        var conditionPeriod = {
                            "company_id": companyObj._id,
                            "start_date":  {$lte: today},
                            "end_date":  {$gte: today},
                            "xero_pay_calendar_id": paySchedule._id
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
module.exports.syncDataOfReckonServiceMethod = syncDataOfReckonServiceMethod;

exports.addDeductionsBackToReckonOnePayPeriod = async function(req, res) {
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
        return await runDeductionsBackToReckonOnePayPeriod(res, company, new mongoose.Types.ObjectId(req.body.pay_period_id), req.body.is_prevent_withdrawals)
    }
    return res.status(400).json({success: false, result: null, message: 'The field "company id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
}

async function runDeductionsBackToReckonOnePayPeriod(res, company, payPeriodId, isPreventWithdrawals, isRunByScheduler = false) { 
    var arraysEmployeesFail = new Array();
	var systemObj = await SystemModel.findOne({code :"RECKON"})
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

	if(company.deduction_type_xero_id != null && company.deduction_type_xero_fee_id != null){
        var deductionCategory = await XeroDeductionTypeModel.findOne({_id: company.deduction_type_xero_id})
        var deductionCategoryId = null
        var deductionCategoryFeeId = null
        if(deductionCategory != null){
            deductionCategoryId = deductionCategory.DeductionTypeID;
        } else {
            if(isRunByScheduler){
                await PayPeriod.findOneAndUpdate({"_id": payPeriodId}, {$set: {is_scheduler_run_deduction: true}});
                //Send mail to employers
                if(employers.length > 0){
                    var subject = payPeriodString + ' URGENT: Deduction Category Type error'
                    var emails = new Array()
                    for(var s = 0; s < employers.length; s++){
                        if(employers[s]?.user?.email && emails.indexOf(employers[s].user.email) == -1){
                            emails.push(employers[s].user.email)
                            await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                        }
                    }
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.system_code = "RECKON"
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
                return res.status(400).json({success: false, result: null, message: 'The field "Deduction Category" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_CATEGORY"});
            }
        }
        var deductionCategoryFee = await XeroDeductionTypeModel.findOne({_id: company.deduction_type_xero_fee_id})
        if(deductionCategoryFee != null){
            deductionCategoryFeeId = deductionCategoryFee.DeductionTypeID;
        } else {
            if(isRunByScheduler){
                await PayPeriod.findOneAndUpdate({"_id": payPeriodId}, {$set: {is_scheduler_run_deduction: true}});
                //Send mail to employers
                if(employers.length > 0){
                    var subject = payPeriodString + ' URGENT: Deduction Category Type error'
                    var emails = new Array()
                    for(var s = 0; s < employers.length; s++){
                        if(employers[s]?.user?.email && emails.indexOf(employers[s].user.email) == -1){
                            emails.push(employers[s].user.email)
                            await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                        }
                    }
                }
                return
            } else {
                return res.status(400).json({success: false, result: null, message: 'The field "Deduction Category" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_CATEGORY"});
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
                    if(employers[s]?.user?.email && emails.indexOf(employers[s].user.email) == -1){
                        emails.push(employers[s].user.email)
                        await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                    }
                }
            }
            return
        } else {
            return res.status(400).json({success: false, result: null, message: 'The field "Deduction Category" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_CATEGORY"});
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
            Authorization: "Basic " + Buffer.from(process.env.RECKON_CLIENT_ID + ":" + process.env.RECKON_CLIENT_SECRET).toString('base64'),
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let body = {
            grant_type: "refresh_token",
            refresh_token: company.system_refresh_token
        }
        var formData = querystring.stringify(body);
        let urlRefreshToken = "https://identity.reckon.com/connect/token";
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
        var refreshTokenJson = null
        try {
            refreshTokenJson = JSON.parse(refreshTokenResult);
        } catch (e) {
            refreshTokenJson = null
        }
         
        var mainUrl = "https://api.reckon.com/r1/"
        if(refreshTokenJson?.refresh_token != null) {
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

            //Get Payrun
            var urlPayRuns = mainUrl + company.system_company_id + "/payroll/payruns?$filter= PayStartingDate eq " + new Date(currentPeriod.start_date).toISOString().substr(0,10) + " and PayEndingDate eq " + new Date(currentPeriod.end_date).toISOString().substr(0,10) + " and Status eq '1'"
            let headers = {
                Authorization: "Bearer " + newAccessToken,
                "Accept" : "application/json"
            }
            var payrunResultJson = await requestPayrollApi(urlPayRuns, headers)

            //Get employees of company
            var staffs = await StaffModel.aggregate([
                {$match : { company_id: company._id }
                },
                {$lookup:
                    {
                        from: "pay_calculates",
                        localField: '_id',
                        foreignField: 'staff_id',
                        as: 'pay_calculate'
                    }
                },
                {$unwind : "$pay_calculate"},
                {$match : { "pay_calculate.pay_period_id": currentPeriod._id }}
                // {$lookup:
                //     {
                //         from: "bank_infors",
                //         localField: 'cashd_bank_account_id',
                //         foreignField: '_id',
                //         as: 'bank_infors'
                //     }
                // },
                // {$lookup:
                //     {
                //         from: "bank_infors",
                //         localField: 'cashd_bank_account_test_id',
                //         foreignField: '_id',
                //         as: 'bank_test_infors'
                //     }
                // }
              ]);

            var empSystemIds = Array()
            for(var l = 0; l < staffs.length; l++){
                empSystemIds.push(staffs[l].system_employee_id)
            }  

            if(payrunResultJson?.length > 0 && empSystemIds?.length > 0){
                var deductionFilePeriod = new DeductionFilePeriodModel()
                deductionFilePeriod.pay_period_id = currentPeriod._id
                deductionFilePeriod.deduction_total_amount = 0
                deductionFilePeriod.created_date = new Date()
                deductionFilePeriod = await deductionFilePeriod.save()

                var deductionTotalAmount = 0
                
                for(var i = 0; i < payrunResultJson.length; i++){
                    var payrun = payrunResultJson[i];
                    if(payrun.Id != null) {
                        //Get Payrun Detail, has payslips of each employees
                        var urlPayslip = mainUrl + company.system_company_id + "/payroll/payruns/" + payrun.Id
                        var payrunDetailJson = await requestPayrollApi(urlPayslip, headers)                         
                        
                        if(payrunDetailJson?.EmployeeData?.length > 0){
                            var payslips = payrunDetailJson.EmployeeData
                            var count = 0
                            for(var t = 0; t < payslips.length; t++){
                                if(empSystemIds.includes(payslips[t].EmployeeId)){
                                    count++
                                    if(count == 5){
                                        break
                                    }
                                }
                            }
                            //Least 5 employees(or 65%) appears in this payrun, then we will update schedule
                            if((count == 5) || (count/empSystemIds.length > 0.65)){
                                for(var e = 0; e < staffs.length; e++){
                                    var staff = staffs[e]
                                    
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
                                    var payDeductionIDs = Array()
                                    for(var m = 0; m < payDeductions.length; m++){
                                        totalAmount += payDeductions[m]?.deduction?.total_deduction || 0;
                                        amount += payDeductions[m]?.deduction?.amount || 0
                                        fee += parseFloat(payDeductions[m]?.deduction?.fee_amount?.toFixed(2) || 0)
                                        payDeductionIDs.push(payDeductions[m]._id)
                                    }
                                    
                                    if(totalAmount > 0){

                                            var bodyJson = {
                                                "PayItemId": deductionCategoryId,
                                                "Qty": 1,
                                                "Rate": amount
                                            }

                                            //Write ductions back to Key
                                            headers["Content-Type"] = "application/json";
                                            headers["Accept"] = "application/json";
                                            var urlAddDeduction = mainUrl + company.system_company_id + "/payroll/payruns/" + payrun.Id + "/employees/" + staff.system_employee_id + "/deductions"
                                            var result = await new Promise((resolve, reject) => {
                                                            request({url: urlAddDeduction, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
                                                                if (!error) {
                                                                    resolve({code: res.statusCode, body: body});
                                                                } else {
                                                                    reject(error);
                                                                }
                                                            });
                                                    }).catch((error) => {
                                                        
                                                    });
                                            if(result.code != null && result.code == "200"){
                                                //Save to deduction staffs
                                                var deductionFileStaff = new DeductionFileStaffModel()
                                                deductionFileStaff.deduction_period_id = deductionFilePeriod._id
                                                deductionFileStaff.staff_id = staff._id
                                                deductionFileStaff.staff_fullname = staff.first_name + " " + staff.last_name
                                                deductionFileStaff.deduction_amount = amount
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

                                                //Submit Fee
                                                bodyJson = {
                                                    "PayItemId": deductionCategoryFeeId,
                                                    "Qty": 1,
                                                    "Rate": fee
                                                }
                                                var urlAddDeduction = mainUrl + company.system_company_id + "/payroll/payruns/" + payrun.Id + "/employees/" + staff.system_employee_id + "/deductions"
                                                await new Promise((resolve, reject) => {
                                                                request({url: urlAddDeduction, method: 'POST', headers: headers, json: bodyJson}, function (error, res, body) {
                                                                    if (!error) {
                                                                        deductionFileStaff.deduction_fee = fee
                                                                        resolve({code: res.statusCode, body: body});
                                                                    } else {
                                                                        totalAmount  = totalAmount - fee
                                                                        reject(error);
                                                                    }
                                                                });
                                                        }).catch((error) => {
                                                            
                                                        });
                                                deductionFileStaff = await deductionFileStaff.save()
                                                deductionTotalAmount += totalAmount        
                                            } else {
                                                /*
                                                if(deductionMappingAdvance != null){
                                                    await DeductionMappingModel.findByIdAndDelete({_id: deductionMappingAdvance._id});
                                                }
                                                if(deductionMappingFee != null){
                                                    await DeductionMappingModel.findByIdAndDelete({_id: deductionMappingFee._id});
                                                }*/
                                                arraysEmployeesFail.push(staff.fullname + ": " + result.body)
                                            }
                                    }
                                }

                                break   
                            }
                            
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
                            if(employers[s]?.user?.email && emails.indexOf(employers[s].user.email) == -1){
                                emails.push(employers[s].user.email)
                                await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                            }
                        }
                        var alertNotifications = new AlertNotificationModel()
                        alertNotifications.system_code = "RECKON"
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
            var notificationBody = "Added deductions to back Reckon successfully"
            await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, notificationBody, "RECKON", "", "WRITE_DEDUCTIONS", "", "", "", JSON.stringify(arraysEmployeesFail))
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
                    if(employers[s]?.user?.email && emails.indexOf(employers[s].user.email) == -1){
                        emails.push(employers[s].user.email)
                        await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, isSuccess, deductionTotalAmount, arraysEmployeesFail)
                    }
                }
                var alertNotifications = new AlertNotificationModel()
                alertNotifications.system_code = "RECKON"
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
                    if(employers[s]?.user?.email && emails.indexOf(employers[s].user.email) == -1){
                        emails.push(employers[s].user.email)
                        await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, false, 0, [])
                    }
                }
                var alertNotifications = new AlertNotificationModel()
                alertNotifications.system_code = "RECKON"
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
module.exports.runDeductionsBackToReckonOnePayPeriod = runDeductionsBackToReckonOnePayPeriod;

async function getAccessToken(systemObj, company) {
    var accessToken = null
    if(company.system_refresh_token != null){
        let headers = {
            Authorization: "Basic " + Buffer.from(process.env.RECKON_CLIENT_ID + ":" + process.env.RECKON_CLIENT_SECRET).toString('base64'),
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let body = {
            grant_type: "refresh_token",
            refresh_token: company.system_refresh_token
        }
        var formData = querystring.stringify(body);
        let urlRefreshToken = "https://identity.reckon.com/connect/token";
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

async function getReckonWalletOfEmployee(companyId, staffId, timeOffset){
    var payPeriods = await getReckonPayPeriodsDashboard(companyId, staffId, timeOffset, null, null)
    var payPeriod = null
    if(payPeriods.length > 0) {
        var pos = payPeriods.length - 1
        payPeriod = await calculateWallet(timeOffset, payPeriods[pos]?.pay_calculates?.staff, payPeriods[pos])
    }

    return payPeriod;
}
module.exports.getReckonWalletOfEmployee = getReckonWalletOfEmployee;

exports.getReckonWalletOfEmployees = async function(req, res) {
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
                totalCount = await getReckonPayPeriods(companyId, null, req.query.time_offset, -1, -1)
            }
        //}
    }
    var payPeriods = await getReckonPayPeriods(companyId, null, req.query.time_offset, req.query.page, req.query.page_size)
    for(var i = 0; i < payPeriods.length ; i++){
        payPeriods[i] = await calculateWallet(parseInt(req.query.time_offset), payPeriods[i].pay_calculates.staff, payPeriods[i])
        payPeriods[i].pay_calculates.pay_deductions = null
    }

    return res.json({success: true, result: payPeriods, totalCount: totalCount, message: 'Get successfully', code: 200});
}

async function getReckonPayPeriods(companyId, staffId, timeOffset, prPage, prPageSize){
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
                                                } } },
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

async function getReckonPayPeriodsDashboard(companyId, staffId, timeOffset, prPage, prPageSize){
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
        var today = new Date(new Date().getTime() + timeOffset);
        var endDate = new Date(payPeriod.end_date);
        endDate.setUTCHours(23, 59, 59, 0)
        var company = await CompanyModel.findOne({_id: staff.company_id})
        var isSystemApproveProcess = true
        var currentEarningRate = null
        if(company != null && (company.is_system_approve_process == null || company.is_system_approve_process == false)){
            var hour = 17, minute = 0
            if(staff.time_accrue_wages){
                hour = (Number(staff.time_accrue_wages) - Number(staff.time_accrue_wages)%60)/60; 
                minute = Number(staff.time_accrue_wages)%60;
            }
            var workedDate = new Date(new Date().getTime() + timeOffset) 
            workedDate.setUTCHours(17, 30, 0, 0)
            //Need to calculate salary before 17h30 each day
            if(today.getTime() < workedDate.getTime()){
                today = today.addDays(-1)
            }
            isSystemApproveProcess = false

            //Get default rate for Timesheet employee
            if(staff.xero_salary_earnings_rates != null){
                for(var i = 0; i < staff.xero_salary_earnings_rates.length; i++){
                    if(staff.xero_salary_earnings_rates[i].rate_basis == 2){//Is Ordinary
                        currentEarningRate = staff.xero_salary_earnings_rates[i]
                        break
                    }
                }
            }
        }
        var timesheetExistedOfPeriodConditions = {
                employeeId: staff.system_employee_id,
                date: { $gte: new Date(payPeriod.start_date).toISOString().replace(/\..+/, ''), $lte: endDate.toISOString().replace(/\..+/, '')
                                , $lte: today.toISOString().replace(/\..+/, '')}
        }
        var timesheetExistedOfPeriods = await ReckonTimesheetModel.find(timesheetExistedOfPeriodConditions);
        for(var j = 0; j < timesheetExistedOfPeriods.length; j++){
                var ts = timesheetExistedOfPeriods[j]
                if(isSystemApproveProcess){
                    if(ts.CasdDStatus == TimesheetStatus.APPROVED.value || ts.status == "3"){
                        if(ts.payrollPayItemId != null){
                            for(var k = 0; k < staff.xero_salary_earnings_rates.length; k++){
                                if(staff.xero_salary_earnings_rates[k].payroll_payitem_id == ts.payrollPayItemId){//Is wage type
                                    currentEarningRate = staff.xero_salary_earnings_rates[k]
                                    break
                                }
                            }
                        }
                        
                        if(ts.workedHours > 0 && currentEarningRate != null){
                            accuredAmount += ts.workedHours * currentEarningRate.rate
                        }
                    }
                } else {
                    if(ts.workedHours > 0 && currentEarningRate != null){
                        accuredAmount += ts.workedHours * currentEarningRate.rate
                    }
                }
        }
    } else {
        //Calculate salary
        accuredAmount = await calculateSalary(timeOffset, payPeriod.start_date, payPeriod.end_date, staff.working_days_of_week, staff.xero_salary_earnings_rates, staff)
    }
    if(payPeriod?.pay_calculates?.pay_deductions != null){
        for(var j = 0; j < payPeriod.pay_calculates.pay_deductions.length; j++){
            totalDeductionAmount += payPeriod?.pay_calculates?.pay_deductions[j]?.deduction?.total_deduction || 0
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
    payPeriod.pay_calculates.amount_available = amountAvailable - payPeriod?.pay_calculates?.current_fee || 0
    payPeriod.staff_infor = staff
    return payPeriod
}

async function calculateSalary(timeOffset, startDateString, endDateString, workingDayPerWeekOfCompany, xeroSalaryEarningsRate, staff){
    var startDate = new Date(startDateString)
    var endDate = new Date(endDateString)
    var today = new Date(new Date().getTime() + timeOffset);
    // today.setUTCHours(0, 0, 0, 0)
    
    //Get payschedule
    var payrollCalendarModel = null
    if(staff.xero_pay_calendar_id != null){
        payrollCalendarModel = await PayrollCalendarModel.findOne({_id: staff.xero_pay_calendar_id})
        if(payrollCalendarModel == null){
            return 0
        }
    } else {
        return 0
    }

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
            if(xeroSalaryEarningsRate[i].rate_basis == 1){//Is salary
                currentEarningRate = xeroSalaryEarningsRate[i]
                if(xeroSalaryEarningsRate[i].is_base_rate){
                    break
                }
            }
        }
        //If no Salary type, we will use Ordinary type
        if(currentEarningRate == null){
            for(var i = 0; i < xeroSalaryEarningsRate.length; i++){
                if(xeroSalaryEarningsRate[i].rate_basis == 2){//Is Ordinary
                    currentEarningRate = xeroSalaryEarningsRate[i]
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

                if(payrollCalendarModel.CalendarType === "1" || payrollCalendarModel.CalendarType === "2"){//Week or Fortnight
                    if(!isValidDate){
                        break
                    }
                    if(!isHasData){
                        numberOfWorkedDayInMonth += dateIndex
                    }
                } else if(payrollCalendarModel.CalendarType === "3"){//Month
                    if(isValidDate && !isHasData){
                        numberOfWorkedDayInMonth += dateIndex
                    }
                    totalWorkedDate += dateIndex
                }
                startDate = startDate.addDays(1)
            }
            
            var hoursPerDays = 0
            if(payrollCalendarModel.CalendarType === "1"){//Week
                hoursPerDays =  currentEarningRate.qty / numberOfWorkingDayInWeek
            } else if(payrollCalendarModel.CalendarType === "2"){//Fortnight = 2 * week
                hoursPerDays = (currentEarningRate.qty / 2) / numberOfWorkingDayInWeek
            } else if(payrollCalendarModel.CalendarType === "3"){//Month
                hoursPerDays = currentEarningRate.qty / totalWorkedDate
            }

            if(currentEarningRate != null) {
                if(currentEarningRate.rate_basis == 1){//ANNUALSALARY
                    var ratePerHours = 0
                    if(payrollCalendarModel.CalendarType === "1"){//Week
                        ratePerHours = currentEarningRate.rate / (52 * currentEarningRate.qty)
                    } else if(payrollCalendarModel.CalendarType === "2"){//Fortnight = 2 * week
                        ratePerHours = currentEarningRate.rate / (52 * (currentEarningRate.qty / 2))
                    } else if(payrollCalendarModel.CalendarType === "3"){//Month
                        ratePerHours = currentEarningRate.rate / (12 * currentEarningRate.qty)
                    }
                    var ratePerDay = ratePerHours * hoursPerDays
                    return numberOfWorkedDayInMonth * ratePerDay
                } else {//Hourly
                    var ratePerDay = currentEarningRate.rate * hoursPerDays
                    return numberOfWorkedDayInMonth * ratePerDay 
                }
            }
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
                    var fullname = staffs[i]?.user?.first_name || "" + " " + staffs[i]?.user?.last_name || ""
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

async function requestPayrollApi(url, headers){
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
module.exports.requestPayrollApi = requestPayrollApi;

exports.getReckonTimesheets = async function(req, res) {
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
        var company = await CompanyModel.findOne({_id: staffObject.company_id})
        if(company != null && (company.is_system_approve_process == null || company.is_system_approve_process == false)){
            var hour = 17, minute = 0
            if(staffObject.time_accrue_wages){
                hour = (Number(staffObject.time_accrue_wages) - Number(staffObject.time_accrue_wages)%60)/60; 
                minute = Number(staffObject.time_accrue_wages)%60;
            }
            var workedDate = new Date(nowUtc.getTime() + parseInt(timeOffset)) 
            workedDate.setUTCHours(hour, minute, 0, 0)
            //Need to calculate salary before 17h30 each day
            if(today.getTime() < workedDate.getTime()){
                today = today.addDays(-1)
            }
        }
    }
    today.setUTCHours(23, 59, 59, 0)
    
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
                                                        "$ne": ["$xero_pay_calendar_id", null]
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
            timesheetExistedOfPeriodConditions.push({employeeId: payPeriod?.pay_calculate?.staff?.system_employee_id, 
                                                    date: { $gte: new Date(payPeriod.start_date).toISOString().replace(/\..+/, ''), $lte: today.toISOString().replace(/\..+/, '')}})
        }

        var timesheetExistedOfPeriod = await ReckonTimesheetModel.aggregate([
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
            
        var timesheetRequests = await ReckonTimesheetRequestModel.aggregate([
            {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
            {$match : {timesheet_id: {$in : timesheetIds}}},
            {$lookup:
            {
                from: "reckon_timesheets",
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

exports.sendReckonMultipleTimesheetRequest = async function(req, res) {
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
        var timesheet = await ReckonTimesheetModel.findOne({"_id": timesheetId});
        if(timesheet != null){
            var conditionRequest = {
                "staff_id" : req.body.staff_id,
                "timesheet_id" : timesheetId
            }
            var requestObject = await ReckonTimesheetRequestModel.findOne(conditionRequest);
            if(requestObject == null){
                var newRequestModel = new ReckonTimesheetRequestModel();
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
            await ReckonTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                    { $set: {
                        CasdDStatus: timesheet.CasdDStatus
                    }});

            //Push notification to employer when employee send request
            if(sender != null){
                var startDate = new Date(timesheet.date);
                var dateString = dateFormat(startDate, "dd/mm/yyyy")
                // if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                //     var title = "CashD"
                //     var body = sender.fullname + " sent a request to approve the timesheet on " + dateString
                //     await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "RECKON", sender.fullname, "SEND_NEW_TIMESHEET_REQUEST", dateString, "", requestObject.id)
                // }
                for (var j = 0; j < employerIds.length; j++) {
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.sender_staff_id = sender._id
                    alertNotifications.receiver_staff_id = employerIds[j]
                    alertNotifications.system_code = "RECKON"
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
    var timesheetRequests = await ReckonTimesheetRequestModel.aggregate([
        {$match : {_id: {$in : requestObjectIds}}},
        {$lookup:
          {
            from: "reckon_timesheets",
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

exports.acceptReckonMultipleTimesheetRequest = async function(req, res){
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
        if(req.body?.arrs_timesheet_request_ids?.length > 0){
            var requestObject = await ReckonTimesheetRequestModel.findOne({"_id": req.body.arrs_timesheet_request_ids[0]});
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
    var timesheetRequests = await ReckonTimesheetRequestModel.aggregate([
        {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
        {$match : {_id: {$in : arrayIds}}},
        {$lookup:
        {
            from: "reckon_timesheets",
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
        await ReckonTimesheetRequestModel.findOneAndUpdate({"_id": requestObject._id}, 
                        { $set: {
                            status: requestObject.status
                            }});
                             
        if(requestObject != null) {
            var timesheet = await ReckonTimesheetModel.findOne({"_id": requestObject.timesheet_id});
            if(timesheet != null) {
                //Approve timesheet at position
                timesheet.CasdDStatus = TimesheetStatus.APPROVED.value;
                await ReckonTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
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
                var startDate = new Date(timesheet.date);
                var dateString = dateFormat(startDate, "dd/mm/yyyy")
                var senderFullname = sender != null ? sender.fullname : ""
                if(receiver != null){
                    if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                        var title = "CashD"
                        var body = senderFullname + " approved your request on " + dateString
                        await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "RECKON", senderFullname, "APPROVE_TIMESHEET_REQUEST", dateString, "", requestObject._id.toString())
                    }
                    var alertNotifications = new AlertNotificationModel()
                    alertNotifications.sender_staff_id = sender != null ? sender._id : null
                    alertNotifications.receiver_staff_id = receiver._id
                    alertNotifications.system_code = "RECKON"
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

exports.approveReckonMultipleTimesheets = async function(req, res){
    if(!req.body.arrs_timesheet_ids){
        return res.status(400).json({success: false, result: null, message: 'The field "arrs_timesheet_ids" is required.', code: 400, errorCode: "REQUIRE_ARRS_TIMESHEET_ID"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }
    var timesheetIds = new Array()
    var sender = null
    if(!req.body.employer_staff_id){
        sender = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.employer_staff_id)})
    } else {
        if(req.body.arrs_timesheet_ids.length > 0){
            var tsObject = await ReckonTimesheetModel.findOne({"_id": req.body.arrs_timesheet_ids[0]});
            if(tsObject != null){
                var employers = await StaffModel.find({company_id: tsObject.company_id, is_allow_login_other_system: 1}, {_id:1, fullname: 1})
                if(employers.length > 0){
                    sender = employers[0]
                }
            }
        }
    }
    var senderFullname = sender != null ? sender.fullname : ""
    for (var i = 0; i < req.body.arrs_timesheet_ids.length ; i++) {
        var timesheetId = req.body.arrs_timesheet_ids[i];
        var timesheet = await ReckonTimesheetModel.findOne({"_id": timesheetId});
        if(timesheet != null){
            await ReckonTimesheetModel.findOneAndUpdate({"_id": timesheet._id}, 
                        { $set: {
                            CasdDStatus: TimesheetStatus.APPROVED.value
                        }});
            timesheetIds.push(timesheet._id)
            //Update all requests with PENDING status of this timesheet to Accepted
            await ReckonTimesheetRequestModel.findOneAndUpdate({"timesheet_id": timesheet._id, "status" : TimesheetStatus.PENDING.key}, 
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
            var startDate = new Date(timesheet.date);
            var dateString = dateFormat(startDate, "dd/mm/yyyy")
            if(receiver != null){
                if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                    var title = "CashD"
                    var body = senderFullname + " approved your timesheet on " + dateString
                    await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "RECKON", senderFullname, "APPROVE_TIMESHEET", dateString, "", timesheetId)
                }
                var alertNotifications = new AlertNotificationModel()
                alertNotifications.sender_staff_id = sender != null ? sender._id : null
                alertNotifications.receiver_staff_id = receiver._id
                alertNotifications.system_code = "RECKON"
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
    var timesheetExistedOfPeriod = await ReckonTimesheetModel.aggregate([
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

exports.rejectReckonTimesheetRequest = async function(req, res){
    if(!req.body.timesheet_request_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_request_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_REQUEST_ID"});
    }
    if(!req.body.employer_staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "employer_staff_id" is required.', code: 400, errorCode: "REQUIRE_EMPLOYER_STAFF_ID"});
    }
    await ReckonTimesheetRequestModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.timesheet_request_id)}, 
                    { $set: {
                        status: TimesheetStatus.REJECTED.key
                        }});
    var requestObject = null;
    var timesheetRequests = await ReckonTimesheetRequestModel.aggregate([
        {$addFields: { "createdDateTmp":  {$dateToString:{format: "%Y-%m-%d", date: "$created_date"}}}},
        {$match : {"_id": new mongoose.Types.ObjectId(req.body.timesheet_request_id)}},
        {$lookup:
        {
            from: "reckon_timesheets",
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
        var startDate = new Date(requestObject.timesheet.date);
        var dateString = dateFormat(startDate, "dd/mm/yyyy")
        if(receiver != null){
            if(arrayAndroidTokens.length > 0 || arrayIOSTokens.length > 0){
                var title = "CashD"
                var body = senderFullname + " rejected your request on " + dateString
                await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, title, body, "RECKON", senderFullname, "REJECTED_TIMESHEET_REQUEST", dateString, "", requestObject._id.toString())
            }
            var alertNotifications = new AlertNotificationModel()
            alertNotifications.sender_staff_id = sender != null ? sender._id : null
            alertNotifications.receiver_staff_id = receiver._id
            alertNotifications.system_code = "RECKON"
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

Object.size = function(obj) {
    var size = 0, key;
    for (key in obj) {
      if (obj.hasOwnProperty(key)) size++;
    }
    return size;
};

async function syncDataForAnEmployee(employee, companyObj){
    var mainUrl = "https://api.reckon.com/r1/"
    if(companyObj.system_refresh_token != null){
            
        let headers = {
            Authorization: "Basic " + Buffer.from(process.env.RECKON_CLIENT_ID + ":" + process.env.RECKON_CLIENT_SECRET).toString('base64'),
            "Content-Type" : "application/x-www-form-urlencoded"
        }
        let body = {
            grant_type: "refresh_token",
            refresh_token: companyObj.system_refresh_token
        }
        let formData = querystring.stringify(body);
        let urlRefreshToken = "https://identity.reckon.com/connect/token";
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
        let refreshTokenJson = null
        try {
            refreshTokenJson = JSON.parse(refreshTokenResult);
        } catch (e) {
            refreshTokenJson = null
        }        
       if(refreshTokenJson?.refresh_token != null) {
            let date = new Date();
            let firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
            firstDay.addMonths(-1)
            let lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
            let schedulePayrunDay = new Date();
            schedulePayrunDay.addMonths(-2)
            //Set to end of day
            lastDay = lastDay.addHours(23)
            let firstDayString = dateFormat(firstDay, "yyyy-mm-dd")
            let lastDayString = dateFormat(lastDay, "yyyy-mm-dd")
            let schedulePayrunDayString = dateFormat(schedulePayrunDay, "yyyy-mm-dd")
            
            //Update new refresh token for company
            await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
            { $set: {
                    system_refresh_token: refreshTokenJson.refresh_token,
                    "is_fail_system_refresh_token": false
                }});

            let newAccessToken = refreshTokenJson.access_token

            //Get timesheets in current month
            const urlTimesheets = mainUrl + companyObj.system_company_id + "/timesheets/entry?$filter= EmployeeId eq " + employee.system_employee_id + " and Date ge " + firstDayString  +" and Date le " + lastDayString
            let headers = {
                Authorization: "Bearer " + newAccessToken,
                "Accept" : "application/json"
            }
            const timesheetsJsonPromise = requestPayrollApi(urlTimesheets, headers)    

            const urlDeductionCategoryList = mainUrl + companyObj.system_company_id + "/payroll/payrollitems" 
            const payDeductionCategoryListJsonPromise = requestPayrollApi(urlDeductionCategoryList, headers);

            const [ timesheetsJson, payDeductionCategoryListJson] = await Promise.all([
                                                        timesheetsJsonPromise, payDeductionCategoryListJsonPromise
                                                    ]);

            var expenseItemIds = Array()
            //check pay deduction category
            if(payDeductionCategoryListJson != null) {
                for(var q = 0; q < payDeductionCategoryListJson.length; q++){
                    var deductionCategory = payDeductionCategoryListJson[q]
                    if(deductionCategory.PayItemTypeName == "Earnings"){
                        expenseItemIds.push(deductionCategory.Id)
                    }
                }
            }
                                                    
            //Sync this employee from Reckon to CashD
            let conditionEmployee = {
                "company_id": companyObj._id,
                "system_employee_id": employee.system_employee_id
            }
            let employeeObj = await StaffModel.findOne(conditionEmployee)

            if(employeeObj != null){
                //Get employee detail
                let urlEmployeeDetail = mainUrl + companyObj.system_company_id + "/payroll/contacts/" + employee.system_employee_id
                let employeeDetail = await requestPayrollApi(urlEmployeeDetail, headers)
                if(employeeDetail == null){
                   return;
                }

                let postalState = null
                if(employee?.Addresses?.length > 0){
                    postalState = employee.Addresses[0].State
                }
                
                let status = employeeObj.is_active
                if(employeeObj.is_allow_login_other_system == 0 && !employeeDetail.IsActive){
                    //Only for employee
                    status = StaffStatus.TERMINATED.value
                } else {
                    if(employeeObj.is_active == StaffStatus.TERMINATED.value){
                        status = StaffStatus.ACTIVE.value
                    }
                }
                
                //Need to remove this employee on Tmp staff collection
                const deleteUnregisteredStaff = UnregisteredStaffModel.deleteMany({  "company_id": companyObj._id,
                                                        "system_employee_id": employeeDetail.ContactId});
                
                let rates = Array()
                if(employeeDetail?.EmployeeData?.PaySetup != null){
                    let rateArray = employeeDetail.EmployeeData.PaySetup.Earnings
                    for(let l = 0; l < rateArray.length; l++){
                        if(expenseItemIds.includes(rateArray[l].PayItemsEarningsId)){
                            let rate  = new XeroSalaryEarningsRate()
                            rate.earnings_rate_id = rateArray[l].Id || null
                            rate.payroll_payitem_id = rateArray[l].PayItemsEarningsId || null
                            rate.name = rateArray[l].PayItemName || null
                            rate.qty = rateArray[l].Qty || null
                            rate.rate = rateArray[l].Rate || null
                            rate.is_base_rate = rateArray[l].IsBaseRate || null
                            rate.rate_basis = rateArray[l].RateBasis || null
                            rates.push(rate)
                        }
                    }
                }

                let paySchedule = null
                //Save pay schedule
                if(employeeDetail?.EmployeeData?.PayScheduleId != null){
                    paySchedule = await PayrollCalendarModel.findOne({company_id: companyObj._id, PayrollCalendarID: employeeDetail.EmployeeData.PayScheduleId})
                    if(paySchedule == null){
                        let payScheduleObj =  new PayrollCalendarModel()
                        payScheduleObj.company_id = companyObj._id
                        payScheduleObj.PayrollCalendarID = employeeDetail.EmployeeData.PayScheduleId
                        payScheduleObj.CalendarType = employeeDetail.EmployeeData.PayFrequencyId || null
                        payScheduleObj.Name = employeeDetail.EmployeeData.PaySchedule || null
                        paySchedule = await payScheduleObj.save()
                    }
                }

                // //Remove banks which are deleted from Reckon
                // const deleteBankAccount = BankAccountModel.deleteMany({staff_id : employeeObj._id, is_from_other_system: true, _id: {$nin: bankIds}})
                const updateStaff = StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                    { $set: {
                            first_name: employeeDetail.FirstNameBranchName,
                            last_name: employeeDetail.SurnameBusinessName,
                            fullname: employeeDetail.FirstNameBranchName + " " + employeeDetail.SurnameBusinessName,
                            xero_salary_earnings_rates: rates,
                            xero_pay_calendar_id: paySchedule != null ? paySchedule._id : null,
                            suburb: postalState,
                            is_active: status,
                            system_payroll_calendar_id: paySchedule != null ? paySchedule.PayrollCalendarID : null
                    }});
                await Promise.all([updateStaff, deleteUnregisteredStaff])

                //Sync bank account
                if(employeeDetail?.EmployeeData?.Payments != null){
                    let bankIds = Array()
                    for(let u = 0; u < employeeDetail.EmployeeData.Payments.length; u++){
                        let bank = employeeDetail.EmployeeData.Payments[u]
                        if(bank?.AccountNumber?.length > 0){
                            let conditionBank = {
                                "staff_id": employeeObj._id,
                                "bank_system_id": bank.BankAccountID
                            } 
                            let bankObj = await BankAccountModel.findOne(conditionBank)
                            let hidenBankNumber = await CommonController.generateBankNumber(bank.AccountNumber)
                            let encryptionBankNumber = await CommonController.encryption(employeeObj.encryption_key, bank.AccountNumber)
                            let encryptionbsbNumber = await CommonController.encryption(employeeObj.encryption_key, bank.Bsb)

                            if(bankObj != null){
                                await BankAccountModel.findOneAndUpdate({"_id": bankObj._id}, 
                                { $set: {
                                        bank_name: bank.BankName,
                                        bank_account_name: bank.AccountName,
                                        bank_bsb_number: "",
                                        bank_bsb_number_encryption: encryptionbsbNumber,
                                        bank_account_number: hidenBankNumber,
                                        bank_account_number_encryption: encryptionBankNumber,
                                        is_from_other_system: true
                                }});
                                bankIds.push(bankObj._id)
                            } else {
                                let bankAccount = new BankAccountModel();
                                bankAccount.staff_id = employeeObj._id,
                                bankAccount.bank_system_id = bank.BankAccountID,
                                bankAccount.bank_name = bank.BankName,
                                bankAccount.bank_account_name = bank.AccountName,
                                bankAccount.bank_bsb_number = "",
                                bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
                                bankAccount.bank_account_number = hidenBankNumber,
                                bankAccount.bank_account_number_encryption = encryptionBankNumber,
                                bankAccount.is_from_other_system = true      
                                let ba = await bankAccount.save()
                                bankIds.push(ba._id)
                            }
                        }
                    }
                    //Remove banks which are deleted from Reckon
                    const deleteBankAccount = BankAccountModel.deleteMany({staff_id : employeeObj._id, is_from_other_system: true, _id: {$nin: bankIds}})
                    const updateStaff = StaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
                        { $set: {
                                is_bank_account_encrypted: true
                        }});
                    await Promise.all([deleteBankAccount, updateStaff])
                }
                
            }           

            let timesheetExistedOfCurrentMonthCondition = {
                company_id : companyObj._id,
                employeeId: employee.system_employee_id,
                date: { $gte: firstDayString },
                date: { $lte: lastDayString }
            }
            let timesheetExistedOfCurrentMonth = await ReckonTimesheetModel.find(timesheetExistedOfCurrentMonthCondition, {timesheetId: 1});
            let existedTimesheetIds = Array()
            for(let l = 0; l < timesheetExistedOfCurrentMonth.length; l++){
                existedTimesheetIds.push(timesheetExistedOfCurrentMonth[l].timesheetId)
            }

            if(timesheetsJson != null){
                let systemEmployeeIds = Array()
                for(let m = 0;  m < timesheetsJson.length; m+=10){
                    let timesheeetTasks = timesheetsJson.slice(m, m + 10).map(async timesheet => {
                        let timesheetConditions = {
                            company_id : companyObj._id,
                            timesheetId: timesheet.TimesheetEntryId
                        }
                        let timesheetExisted = await ReckonTimesheetModel.findOne(timesheetConditions);
                        
                        existedTimesheetIds = existedTimesheetIds.filter(function(item) {
                            return item != timesheet.TimesheetEntryId
                        })
                        //Calculate:  Total hours and total breaks of each timesheet
                        let times = timesheet.Time.split(':')
                        
                        let workedHours = Number(times[0]) + Number(times[1])/60
                        if(timesheetExisted == null){
                            let cashDStatus = TimesheetStatus.PENDING.value
                            if(timesheet.ApprovalStatus == 3){
                                cashDStatus = TimesheetStatus.APPROVED.value
                            }
                            let timesheetObject = new ReckonTimesheetModel();
                            timesheetObject.company_id = companyObj._id;
                            timesheetObject.timesheetId = timesheet.TimesheetEntryId;
                            timesheetObject.CasdDStatus = cashDStatus;
                            timesheetObject.employeeId = timesheet.EmployeeId;
                            timesheetObject.date = timesheet.Date.substring(0,19);
                            timesheetObject.workedHours = workedHours.toFixed(5),
                            timesheetObject.status = timesheet.ApprovalStatus;
                            timesheetObject.payrollPayItemId = timesheet.PayrollPayItemId
                            await timesheetObject.save()
                        } else {
                            let cashDStatus = timesheetExisted.CasdDStatus
                            if(timesheet.ApprovalStatus == 3){
                                if(cashDStatus != TimesheetStatus.APPROVED.value){
                                    cashDStatus = TimesheetStatus.APPROVED.value
                                    //Update all requests with PENDING status of this timesheet to Accepted
                                    await ReckonTimesheetModel.findOneAndUpdate({"timesheet_id": timesheetExisted._id}, 
                                        { $set: {
                                            status: TimesheetStatus.ACCEPTED.key
                                        }});
                                }
                            }
                            await ReckonTimesheetModel.findOneAndUpdate({"_id": timesheetExisted._id}, 
                            { $set: {
                                    CasdDStatus: cashDStatus,
                                    date : timesheet.Date.substring(0,19),
                                    workedHours: workedHours.toFixed(5),
                                    status : timesheet.ApprovalStatus,
                                    payrollPayItemId : timesheet.PayrollPayItemId
                                }});
                        }
                        if(systemEmployeeIds.indexOf(timesheet.EmployeeId) == -1){
                            systemEmployeeIds.push(timesheet.EmployeeId)
                        }
                    })
                    await Promise.all(timesheeetTasks)
                }
                if(systemEmployeeIds.length > 0){
                    await StaffModel.updateMany({"company_id": companyObj._id, "system_employee_id": employee.system_employee_id}, 
                                                    { $set: {
                                                            "salary_wag": 2
                                                        }
                                                });
                }
                if(existedTimesheetIds.length > 0){
                    await ReckonTimesheetModel.deleteMany({company_id : companyObj._id, employeeId: employee.system_employee_id, timesheetId: {$in: existedTimesheetIds}});
                } 
            }
            await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, {$set: {last_synced: new Date()}});


            let scheduleNotConfigs = await PayrollCalendarModel.aggregate([
                                                {$match : {StartDateTimestamp: {$in: [null, 0]}} },
                                                {$lookup:
                                                    {
                                                        from: "staffs",
                                                        let : {
                                                            "payrollCalendarID": "$PayrollCalendarID"
                                                          },
                                                        pipeline: [
                                                                        {
                                                                          "$match": {
                                                                            "$expr": {
                                                                              "$and": [
                                                                                {
                                                                                  "$eq": ["$system_payroll_calendar_id", "$$payrollCalendarID"]
                                                                                },
                                                                                {
                                                                                  "$eq": ["$company_id", companyObj._id]
                                                                                }
                                                                              ]
                                                                            }
                                                                          }
                                                                        }																	
                                                                  ],
                                                        as: 'staffs'
                                                    }
                                                }
                                    ]);
            if(scheduleNotConfigs.length > 0){
                //Get pay schedule
                let urlPayRunList = mainUrl + companyObj.system_company_id + "/payroll/payruns?$filter= PayEndingDate gt " + schedulePayrunDayString
                let payRunJson = await requestPayrollApi(urlPayRunList, headers)
                if(payRunJson != null){
                    let hmSchedules = {}
                    for(let p = 0; p < scheduleNotConfigs.length; p++){
                        let employeeSystemIds = new Array()
                        for(let h = 0; h < scheduleNotConfigs[p].staffs.length; h++){
                            employeeSystemIds.push(scheduleNotConfigs[p].staffs[h].system_employee_id)
                        }
                        if(employeeSystemIds.length > 0){
                            hmSchedules[scheduleNotConfigs[p].PayrollCalendarID] = employeeSystemIds
                        }
                    }
                    
                    for(let p = 0; p < payRunJson.length > 0; p++){
                        let urlPayRunDetail = mainUrl + companyObj.system_company_id + "/payroll/payruns/" + payRunJson[p].Id
                        let payrunDetail = await requestPayrollApi(urlPayRunDetail, headers)
                        if(payrunDetail != null && payrunDetail.EmployeeData != null){
                            Object.keys(hmSchedules).forEach(async (key) => {
                                let empIds = hmSchedules[key]
                                let count = 0
                                for(let t = 0; t < payrunDetail.EmployeeData.length; t++){
                                    if(empIds.includes(payrunDetail.EmployeeData[t].EmployeeId)){
                                        count++
                                        if(count == 5){
                                            break
                                        }
                                    }
                                }
                                //Least 5 employees(or 65%) appears in this payrun, then we will update schedule
                                if((count == 5) || (count/empIds.length > 0.65)){
                                    let startTime = new Date(payRunJson[p].PayStartingDate)
                                    await PayrollCalendarModel.findOneAndUpdate({PayrollCalendarID: key, company_id: companyObj._id}, {StartDateTimestamp: startTime.getTime()})
                                    delete hmSchedules[key]
                                }
                            })
                        }
                        if(Object.size(hmSchedules) == 0){
                            break
                        }
                    }
                }
            }                        
            

            const getPaySchedules = PayrollCalendarModel.find({company_id: companyObj._id, StartDateTimestamp: {$ne: null}});
            const getStaff = StaffModel.findOne({_id: employee._id})

            const [
                listSchedules,
                staff,
            ] = await Promise.all([
                getPaySchedules,
                getStaff
            ])
            //General Pay Period default
            for(let h = 0; h < listSchedules.length; h++){
                let schedule = listSchedules[h]
                //General default period by payroll calendar ID
                let startDate = new Date(schedule.StartDateTimestamp)
                let today = new Date()

                let diffTime = today.getTime() - startDate.getTime();
                let diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                if(diffTime > 0){
                    diffDays = diffDays - 1
                }

                let startNewPeriod = null
                let endNewPeriod = null
                if(schedule.CalendarType === "1"){
                    // Week
                    let divDays = parseInt(diffDays/7)
                    if(diffTime < 0){
                        divDays = divDays - 1
                    }
                    startNewPeriod = startDate.addDays(divDays*7).getTime()
                    endNewPeriod = startDate.addDays(divDays*7 + 6).getTime()
                } else if(schedule.CalendarType === "2"){
                    // Forninghtly
                    let totalDaysOfPeriod = 7 * 2
                    let divDays = parseInt(diffDays/totalDaysOfPeriod)
                    if(diffTime < 0){
                        divDays = divDays - 1
                    }
                    startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
                    endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
                } else if(schedule.CalendarType === "3"){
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
                        "xero_pay_calendar_id": schedule._id
                    }
                    let payPeriod = await PayPeriod.findOne(conditionPeriod)
                    if(payPeriod == null){
                        let newPayPeriod = new PayPeriod({
                            company_id: companyObj._id,
                            start_date: firstDayString,
                            end_date: lastDayString,
                            xero_pay_calendar_id: schedule._id,
                            pay_calendar_type: schedule.CalendarType,
                            type_period: 1,
                            created_date: new Date()
                        });
                        await newPayPeriod.save(); 
                    }
                }
            }

            //General default periods for each employee
            if(staff.xero_pay_calendar_id != null){
                let paySchedule = await PayrollCalendarModel.findOne({"_id": staff.xero_pay_calendar_id, StartDateTimestamp: {$ne: null}})
                if(paySchedule != null) {
                    //Get current period
                    let today = new Date();
                    today.setUTCHours(0, 0, 0, 0)
                    let conditionPeriod = {
                        "company_id": companyObj._id,
                        "start_date":  {$lte: today},
                        "end_date":  {$gte: today},
                        "xero_pay_calendar_id": paySchedule._id
                    }
                    //Only get lastest pay period
                    let payPeriods = await PayPeriod.find(conditionPeriod).sort({_id:-1}).limit(1)
                    // var payPeriod =  null
                    if(payPeriods.length > 0){
                        
                        let payPeriod = payPeriods[0]
                        let conditionPayCalculate = {
                            "pay_period_id": payPeriod._id,
                            "staff_id": staff._id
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
                            {$match : {"pay_calculate.staff_id": staff._id}}
                        ]);
                        
                        const [payCalculate, currentPeriods] = await Promise.all([payCalculatePromise, currentPeriodsPromise]);
                        //check null payCalculate
                        if(payCalculate == null){
                            let newPayCalculate = new PayCalculate({
                                pay_period_id: payPeriod._id,
                                staff_id: staff._id
                            });
                            await newPayCalculate.save();
                        } 
                        if(currentPeriods.length > 0){
                            for(let v = 0; v < currentPeriods.length; v++){
                                let p = currentPeriods[v]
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
        } else {
            await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                { $set: {
                        "is_fail_system_refresh_token": true
                }});
            return false    
        }
    } else {
        await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, 
                { $set: {
                        "is_fail_system_refresh_token": true
                }});
        return false        
    }
    return true
}
module.exports.syncDataForAnEmployee = syncDataForAnEmployee;