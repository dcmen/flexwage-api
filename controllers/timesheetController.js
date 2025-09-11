var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var Timesheet = require("../models/timesheet");
var StaffModel = require("../models/staff");

exports.createNewTimesheet = async function(req, res, next) {
    var staffId = null;
    if(req.body.staff_id){
        staffId = new mongoose.Types.ObjectId(req.body.staff_id)
    } else {
        var staff = await StaffModel.findOne({user_id: req.user_id});
        if(staff != null){
            staffId = staff._id;
        }
    }
    if(!req.body.pay_period_id){
      return res.status(400).json({success: false, result: null, message: 'The field "pay_period_id" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD_ID"});
    }
    if(!req.body.worked_date){
      return res.status(400).json({success: false, result: null, message: 'The field "worked_date" is required.', code: 400, errorCode: "REQUIRE_WORK_DATE"});
    }

    var currentTimesheet = await Timesheet.findOne({  "staff_id": staffId, 
                                                      "pay_period_id" : req.body.pay_period_id,
                                                      "worked_date" : req.body.worked_date
                                                    })
    if(currentTimesheet == null){
        var newTimesheet = new Timesheet({
          staff_id: staffId,
          pay_period_id: req.body.pay_period_id,
          worked_date: req.body.worked_date
        });
        currentTimesheet = await newTimesheet.save(); 
    }
    return res.json({success: true, result: currentTimesheet, message: 'Successfully.', code: 200, errorCode: "REQUEST_OK"});                                                

  };

  exports.deleteTimesheet = async function(req, res, next) {
      if(!req.body.timesheet_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_ID"});
      }
      var timesheetD = await Timesheet.deleteOne({_id: req.body.timesheet_id})
      if(timesheetD.n == 1 && timesheetD.ok == 1){
          return res.json({success: true, result: null, message: 'Removed Successfully.', code: 200, errorCode: "REQUEST_OK"});
      } else {
          return res.status(400).json({success: false, result: null, message: 'Not found item.', code: 200, errorCode: "REQUEST_NOT_FOUND"});
      }
  }

  exports.getTimesheets = async function(req, res, next) {
      var staffId = null;
      if(req.query.staff_id){
        staffId = new mongoose.Types.ObjectId(req.query.staff_id)
      } else {
        var staff = await StaffModel.findOne({user_id: req.user_id});
        if(staff != null){
            staffId = staff._id;
        }
      }
      if(!req.query.pay_period_id){
        return res.status(400).json({success: false, result: null, message: 'The field "pay_period_id" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD_ID"});
      }
      var timesheets = await Timesheet.find({"staff_id" : staffId,
                                        "pay_period_id" : new mongoose.Types.ObjectId(req.query.pay_period_id)})
                                        .sort( { worked_date: 1 } )

      return res.json({success: true, result: timesheets, message: 'Successfully.', code: 200, errorCode: "REQUEST_OK"});
  }