const ITEM_COUNT = 50 //paging 50 items per page
const EMPLOYEE_SYNC_THRESH = 5 //Sync each 5 employees each time
const mongoose = require('mongoose');
const passport = require('passport');
const config = require('../config/database');
require('../config/passport')(passport);
const express = require('express');
const jwt = require('jsonwebtoken');
const configModel = require('../config/config');
const router = express.Router();
const StaffModel = require("../models/staff");
const SystemModel = require("../models/system");
const CompanyModel = require("../models/company");
const PayPeriod = require("../models/pay_period");
const Deduction = require("../models/deduction");
const PayDeduction = require("../models/pay_deduction");
const PayCalculate = require("../models/pay_calculate");
const DeviceModel = require("../models/device");
const BankInforModel = require("../models/bank_infor");
const AlertNotificationModel = require("../models/alert_notification");
const dateFormat = require('dateformat');
const pushNotification = require("../config/pushNotification");
const request = require('request');
const querystring = require('querystring');
const builder = require('xmlbuilder');
const Enum = require('enum');
const fs = require('fs');
const staffService = require('../service/staffService');
const deviceService = require('../service/deviceService');
const alertNotificationService = require('../service/alertNotificationService');
const payPeriodService = require('../service/payPeriodService');
const deductionFileService = require('../service/deductionFileService');
const CommonController = require('./commonController');
const hr3ApiService = require('../service/payrollsystems/hr3ApiService');
const hr3Service = require('../service/hr3Service');

exports.syncDataOfHr3Service = async function(req, res){
    //Increase timeout to 2 hours
    if(req != null){
        req.setTimeout(7200000)
    }
    await syncDataOfHr3ServiceFunction();
    
    return res.json({success: true, result: []});
}

async function syncDataOfHr3ServiceFunction(){
    let systemObj = await SystemModel.findOne({code :"HR3"})
    if(systemObj == null){
        return
    }
    let companies = await CompanyModel.find({system_id: systemObj._id})
    await syncDataOfHr3ServiceMethod(null, systemObj, companies)
}
module.exports.syncDataOfHr3ServiceFunction = syncDataOfHr3ServiceFunction;

async function syncDataOfHr3ServiceMethod(req, systemObj, companies) {
    let Hr3ApiService =  new hr3ApiService()
    for(let i =0; i < companies.length; i++){
        let companyObj = companies[i]
        //0 = Pending, 1 = Active, 2 Inactive
        if(companyObj.is_active != 1){
            continue
        }
        
        if(companyObj.system_company_id != null && companyObj.system_api_username != null) {
            try {
                //Get access token
                const accessToken = await Hr3ApiService.getHR3AccessToken(companyObj)
                //Init headers
                await Hr3ApiService.initializeHeaders(accessToken)

                // Get employment conditions
                const employmentConditions = await Hr3ApiService.getEmploymentCondition(companyObj)
                let hasData = true
                let currentPage = 1;
                while(hasData){
                    //Get employee list 
                    const employeesListJson = await Hr3ApiService.getEmployeeList(companyObj, currentPage, ITEM_COUNT)
                    currentPage++;
                    if(employeesListJson == null || employeesListJson.length == 0){
                        break
                    }
                    hasData = employeesListJson.length == ITEM_COUNT

                    //Sync employee
                    for(let k = 0; k < employeesListJson.length; k += EMPLOYEE_SYNC_THRESH){
                        let tasks = employeesListJson.slice(k, k + EMPLOYEE_SYNC_THRESH).map(async employee => {    
                            await hr3Service.syncEmployeeFromPayrollSystem(Hr3ApiService, employmentConditions, companyObj, employee)
                        })
                        await Promise.all(tasks).then( (result) => { });
                    }
                }

                await CompanyModel.findOneAndUpdate({"_id": companyObj._id}, {$set: {last_synced: new Date()}});

            } catch(error){
                if(companies.length == 1){
                    return false
                }
            }
        } else {
            if(companies.length == 1){
                return false
            }
        }
    }
    return true
}
module.exports.syncDataOfHr3ServiceMethod = syncDataOfHr3ServiceMethod;

function unescapeHTML(escapedHTML) {
    return escapedHTML.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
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