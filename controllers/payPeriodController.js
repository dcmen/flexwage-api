var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var PayPeriod = require("../models/pay_period");
var PayCalculate = require("../models/pay_calculate");
var Deduction = require("../models/deduction");
var Timesheet = require("../models/timesheet");
var StaffModel = require("../models/staff");
var CompanyModel = require("../models/company");
var PayrollCalendarModel = require("../models/xero/xero_payroll_calendar");
var dateFormat = require('dateformat');
var KeyPayTimesheetController = require("./keyPayTimesheetController");
var DeputyTimesheetController = require("./deputyTimesheetRequestController");
var XeroTimesheetController = require("./xeroTimesheetController");
var ReckonTimesheetController = require("./reckonTimesheetController");
var AstuteTimesheetController = require("./astuteTimesheetController");

exports.savePayPeriod = function(req, res, next) {

      if(req.body.default_current_pay_period != null){
            var conditionPayPeriod = {
              "company_id": req.local_company_id,
              "start_date": req.body.default_current_pay_period.start_date.trim(),
              "end_date": req.body.default_current_pay_period.end_date.trim(),
              "type_period": req.body.default_current_pay_period.type_period
            }
            PayPeriod.findOne(conditionPayPeriod, function (err, payPeriod) {
                if (err) {
                    return res.status(400).json({success: false, msg: 'Fail: Check PayPeriod'});
                }
                if(payPeriod == null){
                      var newPayPeriod = new PayPeriod({
                        company_id: req.local_company_id,
                        start_date: req.body.default_current_pay_period.start_date.trim(),
                        end_date: req.body.default_current_pay_period.end_date.trim(),
                        type_period: req.body.default_current_pay_period.type_period,
                        ppaynum: req.body.default_current_pay_period.ppaynum,
                        created_date: new Date()
                      });
                      newPayPeriod.save(function(err, payPeriod) {
                            if (err) {
                              return res.json({success: err, msg: 'Fail: Add PayPeriod'});
                            }
                            req.local_default_current_period_id = payPeriod._id;
                            next();
                      });     
                  } else {
                    req.local_default_current_period_id = payPeriod._id;
                    next();  
                  }
              });
      } else {
          req.local_default_current_period_id = null;
          next();      
      }
  };

  exports.getDashboardData = async function(req, res, next) {
      var userId = req.user_id;
      var allowanceRatio = req.allowance_ratio;
      var companyId = req.company_id;
      var staff = null
      var staffId = null;

      if(req.query.staff_id){
          staff = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.query.staff_id)});
      } else {
          staff = await StaffModel.findOne({user_id: userId});
      }

      if(req.query.time_offset == null){
        return res.status(400).json({success: false, result: null, message: 'The field "time_offset " is required.', code: 400, errorCode: "REQUIRE_TIME_OFFSET_OF_TIMEZONE"});
      }
      var nowUtc = new Date();
      var today = new Date(nowUtc.getTime() + parseInt(req.query.time_offset));
      today.setUTCHours(0, 0, 0, 0)

      if(staff != null){
        var company = await CompanyModel.findOne({_id: staff.company_id})
        if(staff.limit_allowable_percent_drawdown != null){
            allowanceRatio = staff.limit_allowable_percent_drawdown
        }
        staffId = staff._id;
        //Create period of Deputy automation
        var staffs = await StaffModel.aggregate([
          {$match : { "_id":  staffId}
                      },
                      {$lookup:
                          {
                            from: "companies",
                            localField: 'company_id',
                            foreignField: '_id',
                            as: 'company'
                          }
                      },
                      {$lookup:
                          {
                            from: "systems",
                            localField: 'company.system_id',
                            foreignField: '_id',
                            as: 'system'
                          }
                      },
                      {$unwind : "$company"},
                      {$unwind : "$system"}
                  ])
          if(staffs.length > 0){
            staff = staffs[0]
          }
          if(staff != null && staff.system != null){
            //(staff.system.code === "KEYPAY" && staff.is_allow_login_other_system == 1 && staff.keypay_pay_schedule_id == null) || (staff.system.code === "XERO" && staff.is_allow_login_other_system == 1 && staff.xero_pay_calendar_id == null) || (staff.system.code === "DEPUTY" && staff.is_allow_login_other_system == 1 && staff.pay_period_origination_id == null)
            if(staff.system.code === "ASTUTE" && staff.is_allow_login_other_system == 1){
                // if((staff.system.code === "KEYPAY" && staff.is_allow_login_other_system == 1 && staff.keypay_pay_schedule_id == null) 
                //           || (staff.system.code === "XERO" && staff.is_allow_login_other_system == 1 && staff.xero_pay_calendar_id == null)
                //           || (staff.system.code === "DEPUTY" && staff.is_allow_login_other_system == 1 && staff.pay_period_origination_id == null)
                //           || (staff.system.code === "ASTUTE" && staff.is_allow_login_other_system == 1)){
                    var date = new Date();
                    var firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
                    var lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
                    var firstDayString = dateFormat(firstDay, "yyyy-mm-dd")
                    var lastDayString = dateFormat(lastDay, "yyyy-mm-dd")
                    var conditionPayPeriod = {
                      "company_id": staff.company._id,
                      "start_date": firstDayString,
                      "end_date": lastDayString,
                      "type_period": 1
                    }
                    var payPeriodObj = await PayPeriod.findOne(conditionPayPeriod)
                    if(payPeriodObj == null){
                        var newPayPeriod = new PayPeriod({
                          company_id: staff.company._id,
                          start_date: firstDayString,
                          end_date: lastDayString,
                          type_period: 1,
                          created_date: new Date()
                        });
                        payPeriodObj = await newPayPeriod.save(); 
                    }

                    var conditionPayCalculate = {
                      "pay_period_id": payPeriodObj._id,
                      "staff_id": staff._id
                    }
                    var payCalculate = await PayCalculate.findOne(conditionPayCalculate)
                    if(payCalculate == null){
                        var newPayCalculate = new PayCalculate({
                            pay_period_id: payPeriodObj._id,
                            staff_id: staff._id,
                            total_by_type: "SALARY"
                        });
                        await newPayCalculate.save();
                    }
              } else if(staff.system.code === "XERO" && staff.xero_pay_calendar_id != null){
                  //General pay period for Xero by Calendar type
                  var payRollCalendar = await PayrollCalendarModel.findOne({_id: staff.xero_pay_calendar_id})
                  if(payRollCalendar != null){
                      //General default period by payroll calendar ID
                      var startDate = new Date(payRollCalendar.StartDateTimestamp)
          
                      var diffTime = today.getTime() - startDate.getTime();
                      var diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                      if(diffTime > 0){
                          diffDays = diffDays - 1
                      }
                      var startNewPeriod = null
                      var endNewPeriod = null
                      if(payRollCalendar.CalendarType === "WEEKLY"){
                          // Week
                          var divDays = parseInt(diffDays/7)
                          if(diffTime < 0){
                              divDays = divDays - 1
                          }
                          startNewPeriod = startDate.addDays(divDays*7).getTime()
                          endNewPeriod = startDate.addDays(divDays*7 + 6).getTime()
                      } else if(payRollCalendar.CalendarType === "FORTNIGHTLY"){
                          // 2 Weeks
                          var totalDaysOfPeriod = 7 * 2
                          var divDays = parseInt(diffDays/totalDaysOfPeriod)
                          if(diffTime < 0){
                              divDays = divDays - 1
                          }
                          startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
                          endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
                      } else if(payRollCalendar.CalendarType === "FOURWEEKLY"){
                          // 4 Weeks
                          var totalDaysOfPeriod = 7 * 4
                          var divDays = parseInt(diffDays/totalDaysOfPeriod)
                          if(diffTime < 0){
                              divDays = divDays - 1
                          }
                          startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
                          endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
                      } else if(payRollCalendar.CalendarType === "MONTHLY"){
                          // month
                          var divMonths = monthDiff(today, startDate)
                          
                          startNewPeriod = startDate.addMonths(divMonths).getTime()
                          startDate.addMonths(1)
                          endNewPeriod = startDate.addDays(-1)
                      }
                      if(startNewPeriod != null && endNewPeriod != null){
                          var firstDayString = dateFormat(startNewPeriod, "yyyy-mm-dd")
                          var lastDayString = dateFormat(endNewPeriod, "yyyy-mm-dd")
                          var conditionPeriod = {
                              "company_id": staff.company._id,
                              "start_date":  firstDayString,
                              "end_date":  lastDayString,
                              "xero_pay_calendar_id": payRollCalendar._id
                          }
                          var payPeriod = await PayPeriod.findOne(conditionPeriod)
                          if(payPeriod == null){
                              var newPayPeriod = new PayPeriod({
                                  company_id: staff.company._id,
                                  start_date: firstDayString,
                                  end_date: lastDayString,
                                  xero_pay_calendar_id: payRollCalendar._id,
                                  pay_calendar_type: payRollCalendar.CalendarType,
                                  type_period: 1,
                                  created_date: new Date()
                                });
                                payPeriod = await newPayPeriod.save(); 
                          }
                          var staffTmps = await StaffModel.find({"system_employee_id" : staff.system_employee_id})
                          for(var k = 0; k < staffTmps.length; k++){
                              var conditionPayCalculate = {
                                  "pay_period_id": payPeriod._id,
                                  "staff_id": staffTmps[k]._id
                              }
                              var payCalculate = await PayCalculate.findOne(conditionPayCalculate)
                              if(payCalculate == null){
                                  var newPayCalculate = new PayCalculate({
                                      pay_period_id: payPeriod._id,
                                      staff_id: staffTmps[k]._id
                                  });
                                  await newPayCalculate.save();
                              }
                          }
                      }
                  }
                  
              }
          } 
      }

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
            {$match : {"pay_calculates.staff_id": staffId}},
            { $project : {companies: 0} }
            // { $sort: { xero_pay_calendar_id : 1} }
        ]);

      var currentPeriods = null;
      if(currentPeriodsArrs.length > 0){
          currentPeriods = currentPeriodsArrs[currentPeriodsArrs.length - 1];
          var todayReturn = new Date(nowUtc.getTime() + parseInt(req.query.time_offset));
          currentPeriods.today = todayReturn;
          var deductions = await Deduction.aggregate([
            {$lookup:
              {
                from: "pay_deductions",
                localField: '_id',
                foreignField: 'deduction_id',
                as: 'pay_deductions'
              }
            },
            {$unwind : "$pay_deductions"},
            {$match : { "pay_deductions.pay_period_id": currentPeriods._id, 
                        "pay_deductions.staff_id": staffId
                      }}         
          ]);
          currentPeriods.deductions = deductions;

          if(staff.system.code === "KEYPAY"){
              var keyPayWalletOfEmployee = await KeyPayTimesheetController.getKeyPayWalletOfEmployee(staff.company._id, staff._id, parseInt(req.query.time_offset))
              if(keyPayWalletOfEmployee != null){
                currentPeriods.pay_calculates.accured_amount_total = keyPayWalletOfEmployee.pay_calculates.accured_amount_total
                currentPeriods.pay_calculates.withdrawals_total = keyPayWalletOfEmployee.pay_calculates.withdrawals_total
                currentPeriods.pay_calculates.accured_amount = keyPayWalletOfEmployee.pay_calculates.accured_amount
                currentPeriods.pay_calculates.limit_amount = keyPayWalletOfEmployee.pay_calculates.limit_amount
                currentPeriods.pay_calculates.amount_available = keyPayWalletOfEmployee.pay_calculates.amount_available
                currentPeriods.pay_calculates.current_fee = keyPayWalletOfEmployee.pay_calculates.current_fee
              }
          } else if(staff.system.code === "DEPUTY"){
              var deputyWalletOfEmployee = await DeputyTimesheetController.getDeputyWalletOfEmployee(staff.company._id, staff._id, parseInt(req.query.time_offset))
              if(deputyWalletOfEmployee != null){
                currentPeriods.pay_calculates.accured_amount_total = deputyWalletOfEmployee.pay_calculates.accured_amount_total
                currentPeriods.pay_calculates.withdrawals_total = deputyWalletOfEmployee.pay_calculates.withdrawals_total
                currentPeriods.pay_calculates.accured_amount = deputyWalletOfEmployee.pay_calculates.accured_amount
                currentPeriods.pay_calculates.limit_amount = deputyWalletOfEmployee.pay_calculates.limit_amount
                currentPeriods.pay_calculates.amount_available = deputyWalletOfEmployee.pay_calculates.amount_available
                currentPeriods.pay_calculates.current_fee = deputyWalletOfEmployee.pay_calculates.current_fee
              }
          } else if(staff.system.code === "XERO"){
              var xeroWalletOfEmployee = await XeroTimesheetController.getXeroWalletOfEmployee(staff.company._id, staff._id, parseInt(req.query.time_offset))
              if(xeroWalletOfEmployee != null){
                currentPeriods.pay_calculates.accured_amount_total = xeroWalletOfEmployee.pay_calculates.accured_amount_total
                currentPeriods.pay_calculates.withdrawals_total = xeroWalletOfEmployee.pay_calculates.withdrawals_total
                currentPeriods.pay_calculates.accured_amount = xeroWalletOfEmployee.pay_calculates.accured_amount
                currentPeriods.pay_calculates.limit_amount = xeroWalletOfEmployee.pay_calculates.limit_amount
                currentPeriods.pay_calculates.amount_available = xeroWalletOfEmployee.pay_calculates.amount_available
                currentPeriods.pay_calculates.current_fee = xeroWalletOfEmployee.pay_calculates.current_fee
              }
          } else if(staff.system.code === "RECKON"){
              var reckonWalletOfEmployee = await ReckonTimesheetController.getReckonWalletOfEmployee(staff.company._id, staff._id, parseInt(req.query.time_offset))
              if(reckonWalletOfEmployee != null){
                currentPeriods.pay_calculates.accured_amount_total = reckonWalletOfEmployee.pay_calculates.accured_amount_total
                currentPeriods.pay_calculates.withdrawals_total = reckonWalletOfEmployee.pay_calculates.withdrawals_total
                currentPeriods.pay_calculates.accured_amount = reckonWalletOfEmployee.pay_calculates.accured_amount
                currentPeriods.pay_calculates.limit_amount = reckonWalletOfEmployee.pay_calculates.limit_amount
                currentPeriods.pay_calculates.amount_available = reckonWalletOfEmployee.pay_calculates.amount_available
                currentPeriods.pay_calculates.current_fee = reckonWalletOfEmployee.pay_calculates.current_fee
              }
          } else if(staff.system.code === "ASTUTE"){
              var astuteWalletOfEmployee = await AstuteTimesheetController.getAstuteWalletOfEmployee(staff.company._id, staff._id, parseInt(req.query.time_offset))
              if(astuteWalletOfEmployee != null){
                currentPeriods.pay_calculates.accured_amount_total = astuteWalletOfEmployee.pay_calculates.accured_amount_total
                currentPeriods.pay_calculates.withdrawals_total = astuteWalletOfEmployee.pay_calculates.withdrawals_total
                currentPeriods.pay_calculates.accured_amount = astuteWalletOfEmployee.pay_calculates.accured_amount
                currentPeriods.pay_calculates.limit_amount = astuteWalletOfEmployee.pay_calculates.limit_amount
                currentPeriods.pay_calculates.amount_available = astuteWalletOfEmployee.pay_calculates.amount_available
                currentPeriods.pay_calculates.current_fee = astuteWalletOfEmployee.pay_calculates.current_fee
                
                let lastAstuteWalletOfEmployee = await AstuteTimesheetController.getAstuteWalletOfEmployee(staff.company._id, staff._id, parseInt(req.query.time_offset), astuteWalletOfEmployee.start_date)
                if(lastAstuteWalletOfEmployee != null && lastAstuteWalletOfEmployee.is_write_deductions_back_system == false && lastAstuteWalletOfEmployee.is_prevent_withdrawals == false){
                  currentPeriods.last_pay_period = {}
                  currentPeriods.last_pay_period._id = lastAstuteWalletOfEmployee._id
                  currentPeriods.last_pay_period.is_write_deductions_back_system = lastAstuteWalletOfEmployee.is_write_deductions_back_system
                  currentPeriods.last_pay_period.is_prevent_withdrawals = lastAstuteWalletOfEmployee.is_prevent_withdrawals
                  currentPeriods.last_pay_period.today = todayReturn
                  currentPeriods.last_pay_period.start_date = lastAstuteWalletOfEmployee.start_date
                  currentPeriods.last_pay_period.end_date = lastAstuteWalletOfEmployee.end_date
                  currentPeriods.last_pay_period.pay_calculates = {}
                  currentPeriods.last_pay_period.pay_calculates.accured_amount_total = lastAstuteWalletOfEmployee.pay_calculates.accured_amount_total
                  currentPeriods.last_pay_period.pay_calculates.withdrawals_total = lastAstuteWalletOfEmployee.pay_calculates.withdrawals_total
                  currentPeriods.last_pay_period.pay_calculates.accured_amount = lastAstuteWalletOfEmployee.pay_calculates.accured_amount
                  currentPeriods.last_pay_period.pay_calculates.limit_amount = lastAstuteWalletOfEmployee.pay_calculates.limit_amount
                  currentPeriods.last_pay_period.pay_calculates.amount_available = lastAstuteWalletOfEmployee.pay_calculates.amount_available
                  currentPeriods.last_pay_period.pay_calculates.current_fee = lastAstuteWalletOfEmployee.pay_calculates.current_fee
                }
              }
          } else if(staff.system.code === "MYOBEXO"){ 
                var currentPayCalculate = await PayCalculate.findById(currentPeriods.pay_calculates._id);
                if(currentPayCalculate != null){

                  if(allowanceRatio == null){
                      allowanceRatio = 50
                  }

                  //get timesheet to get number of worked day of this pay period
                  var numberOfWorkedday = await Timesheet.countDocuments({"staff_id" : staffId,
                                              "pay_period_id" : currentPeriods._id})

                  //Tính tiền tích lũy, limit
                  var startDate = new Date(currentPeriods.start_date);
                  var endDate = new Date(currentPeriods.end_date);
                  var diffTime = Math.abs(today.getTime() - startDate.getTime());
                  var diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                  
                  var totalDaysOfPayroll = 0;
                  for(var m=0; startDate <= endDate; ) {
                      if(startDate.getDay() >0 && startDate.getDay() <6) totalDaysOfPayroll++;
                      startDate.setDate(startDate.getDate() + 1) ;
                  }
                  
                  if(currentPayCalculate.total_by_type === "SALARY"){
                    currentPayCalculate.accured_amount = ((currentPayCalculate.total_amount * numberOfWorkedday)/totalDaysOfPayroll).toFixed(2);
                  } else {
                    currentPayCalculate.accured_amount = (currentPayCalculate.mount_per_day * numberOfWorkedday).toFixed(2);
                  }
                  //Tính số tiền limit
                  var total_deduction_amount = 0;
                  for(var k = 0; k < deductions.length; k++){
                    total_deduction_amount += deductions[k].amount;
                  }
                  currentPayCalculate.limit_amount = ((currentPayCalculate.accured_amount * allowanceRatio)/100).toFixed(2);
                  currentPayCalculate.amount_available = (((currentPayCalculate.accured_amount * allowanceRatio)/100) - total_deduction_amount).toFixed(2);

                  currentPeriods.pay_calculates = currentPayCalculate;
                }
          }
      }
      return res.json({success: true, result: currentPeriods, message: 'Successfully.', code: 200, errorCode: "REQUEST_OK"});
  }

  exports.getCashdWallet = async function(req, res, next) {
    var userId = req.user_id;
    var allowanceRatio = req.allowance_ratio;
    var staffId = req.staff_id;
    if(req.query.time_offset == null){
        return res.status(400).json({success: false, result: null, message: 'The field "time_offset " is required.', code: 400, errorCode: "REQUIRE_TIME_OFFSET_OF_TIMEZONE"});
    }
    var nowUtc = new Date();
    var today = new Date(nowUtc.getTime() + parseInt(req.query.time_offset));
    today.setUTCHours(0, 0, 0, 0)
    var staff = null
    if(staffId != null){
        //Create period of Deputy automation
        var staffs = await StaffModel.aggregate([
                        {$match : { "_id":  new mongoose.Types.ObjectId(staffId)}
                                    },
                                    {$lookup:
                                        {
                                          from: "companies",
                                          localField: 'company_id',
                                          foreignField: '_id',
                                          as: 'company'
                                        }
                                    },
                                    {$lookup:
                                        {
                                          from: "systems",
                                          localField: 'company.system_id',
                                          foreignField: '_id',
                                          as: 'system'
                                        }
                                    },
                                    {$unwind : "$company"},
                                    {$unwind : "$system"}
                                ])
          if(staffs.length > 0){
              staff = staffs[0]
              if(staff.limit_allowable_percent_drawdown != null){
                  allowanceRatio = staff.limit_allowable_percent_drawdown
              }
          } 
    }

    var currentPeriods = null;
    if(staff != null){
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
            { $project : {companies: 0} }
        ]);

        if(currentPeriodsArrs.length > 0){
            currentPeriods = currentPeriodsArrs[currentPeriodsArrs.length - 1];
            var todayReturn = new Date(nowUtc.getTime() + parseInt(req.query.time_offset));
            currentPeriods.today = todayReturn;
            var deductions = await Deduction.aggregate([
              {$lookup:
                {
                  from: "pay_deductions",
                  localField: '_id',
                  foreignField: 'deduction_id',
                  as: 'pay_deductions'
                }
              },
              {$unwind : "$pay_deductions"},
              {$match : { "pay_deductions.pay_period_id": currentPeriods._id, 
                          "pay_deductions.staff_id": staff._id
                        }}         
            ]);
            currentPeriods.deductions = deductions;

            if(staff.system.code === "KEYPAY"){
                var keyPayWalletOfEmployee = await KeyPayTimesheetController.getKeyPayWalletOfEmployee(staff.company._id, staff._id, parseInt(req.query.time_offset))
                if(keyPayWalletOfEmployee != null){
                  currentPeriods.pay_calculates.accured_amount_total = keyPayWalletOfEmployee.pay_calculates.accured_amount_total
                  currentPeriods.pay_calculates.withdrawals_total = keyPayWalletOfEmployee.pay_calculates.withdrawals_total
                  currentPeriods.pay_calculates.accured_amount = keyPayWalletOfEmployee.pay_calculates.accured_amount
                  currentPeriods.pay_calculates.limit_amount = keyPayWalletOfEmployee.pay_calculates.limit_amount
                  currentPeriods.pay_calculates.amount_available = keyPayWalletOfEmployee.pay_calculates.amount_available
                }
            } else if(staff.system.code === "DEPUTY"){
                var deputyWalletOfEmployee = await DeputyTimesheetController.getDeputyWalletOfEmployee(staff.company._id, staff._id, parseInt(req.query.time_offset))
                if(deputyWalletOfEmployee != null){
                  currentPeriods.pay_calculates.accured_amount_total = deputyWalletOfEmployee.pay_calculates.accured_amount_total
                  currentPeriods.pay_calculates.withdrawals_total = deputyWalletOfEmployee.pay_calculates.withdrawals_total
                  currentPeriods.pay_calculates.accured_amount = deputyWalletOfEmployee.pay_calculates.accured_amount
                  currentPeriods.pay_calculates.limit_amount = deputyWalletOfEmployee.pay_calculates.limit_amount
                  currentPeriods.pay_calculates.amount_available = deputyWalletOfEmployee.pay_calculates.amount_available
                }
            } else if(staff.system.code === "XERO"){
                var xeroWalletOfEmployee = await XeroTimesheetController.getXeroWalletOfEmployee(staff.company._id, staff._id, parseInt(req.query.time_offset))
                if(xeroWalletOfEmployee != null){
                  currentPeriods.pay_calculates.accured_amount_total = xeroWalletOfEmployee.pay_calculates.accured_amount_total
                  currentPeriods.pay_calculates.withdrawals_total = xeroWalletOfEmployee.pay_calculates.withdrawals_total
                  currentPeriods.pay_calculates.accured_amount = xeroWalletOfEmployee.pay_calculates.accured_amount
                  currentPeriods.pay_calculates.limit_amount = xeroWalletOfEmployee.pay_calculates.limit_amount
                  currentPeriods.pay_calculates.amount_available = xeroWalletOfEmployee.pay_calculates.amount_available
                }
            } else if(staff.system.code === "MYOBEXO"){ 
                  var currentPayCalculate = await PayCalculate.findById(currentPeriods.pay_calculates._id);
                  if(currentPayCalculate != null){

                    if(allowanceRatio == null){
                        allowanceRatio = 50
                    }

                    //get timesheet to get number of worked day of this pay period
                    var numberOfWorkedday = await Timesheet.countDocuments({"staff_id" : staff._id,
                                                "pay_period_id" : currentPeriods._id})

                    //Tính tiền tích lũy, limit
                    var startDate = new Date(currentPeriods.start_date);
                    var endDate = new Date(currentPeriods.end_date);
                    var diffTime = Math.abs(today.getTime() - startDate.getTime());
                    var diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                    
                    var totalDaysOfPayroll = 0;
                    for(var m=0; startDate <= endDate; ) {
                        if(startDate.getDay() >0 && startDate.getDay() <6) totalDaysOfPayroll++;
                        startDate.setDate(startDate.getDate() + 1) ;
                    }
                    
                    if(currentPayCalculate.total_by_type === "SALARY"){
                      currentPayCalculate.accured_amount = ((currentPayCalculate.total_amount * numberOfWorkedday)/totalDaysOfPayroll).toFixed(2);
                    } else {
                      currentPayCalculate.accured_amount = (currentPayCalculate.mount_per_day * numberOfWorkedday).toFixed(2);
                    }
                    //Tính số tiền limit
                    var total_deduction_amount = 0;
                    for(var k = 0; k < deductions.length; k++){
                      total_deduction_amount += deductions[k].amount;
                    }
                    currentPayCalculate.limit_amount = ((currentPayCalculate.accured_amount * allowanceRatio)/100).toFixed(2);
                    currentPayCalculate.amount_available = (((currentPayCalculate.accured_amount * allowanceRatio)/100) - total_deduction_amount).toFixed(2);

                    currentPeriods.pay_calculates = currentPayCalculate;
                  }
            }
        }
    }
    return res.json({success: true, result: currentPeriods, message: 'Successfully.', code: 200, errorCode: "REQUEST_OK"});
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