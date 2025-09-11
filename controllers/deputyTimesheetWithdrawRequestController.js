var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var DeputyTimesheetWithdrawRequestModel = require("../models/deputy_timesheet_withdraw_request");

exports.saveDeputyTimesheetWithdrawRequest = async function(req, res) {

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
    var requestObject = await DeputyTimesheetWithdrawRequestModel.findOne(conditionRequest);
    var date = req.body.Date;
    if(req.body.Date.length > 10){
        date = req.body.Date.substring(0, 10);
    }
    if(requestObject == null){
        var deputyTimesheetWithdrawRequestModel = new DeputyTimesheetWithdrawRequestModel();
        deputyTimesheetWithdrawRequestModel.company_id = req.body.company_id;
        deputyTimesheetWithdrawRequestModel.staff_id = req.body.staff_id;
        deputyTimesheetWithdrawRequestModel.Id = req.body.Id;
        deputyTimesheetWithdrawRequestModel.System = req.body._DPMetaData.System
        deputyTimesheetWithdrawRequestModel.Creator = req.body.Creator
        deputyTimesheetWithdrawRequestModel.Employee = req.body.Employee
        deputyTimesheetWithdrawRequestModel.StartTimeLocalized = req.body.StartTimeLocalized
        deputyTimesheetWithdrawRequestModel.EndTimeLocalized = req.body.EndTimeLocalized
        deputyTimesheetWithdrawRequestModel.ComparingDate = date
        deputyTimesheetWithdrawRequestModel.Date = req.body.Date
        deputyTimesheetWithdrawRequestModel.Mealbreak = req.body.Mealbreak
        deputyTimesheetWithdrawRequestModel.OperationalUnit = req.body.OperationalUnit
        deputyTimesheetWithdrawRequestModel.OperationalUnitObject = req.body.OperationalUnitObject
        deputyTimesheetWithdrawRequestModel.MatchedByTimesheet = req.body.MatchedByTimesheet
        deputyTimesheetWithdrawRequestModel.Slots = req.body.Slots
        deputyTimesheetWithdrawRequestModel.TotalTime = req.body.TotalTime
        deputyTimesheetWithdrawRequestModel.Roster = req.body.Roster
        deputyTimesheetWithdrawRequestModel.TimeApproved = req.body.TimeApproved
        deputyTimesheetWithdrawRequestModel.Discarded = req.body.Discarded
        deputyTimesheetWithdrawRequestModel.PayRuleApproved = req.body.PayRuleApproved
        deputyTimesheetWithdrawRequestModel.PayStaged = req.body.PayStaged
        deputyTimesheetWithdrawRequestModel.AutoTimeApproved = req.body.AutoTimeApproved
        deputyTimesheetWithdrawRequestModel.AutoPayRuleApproved = req.body.AutoPayRuleApproved
        deputyTimesheetWithdrawRequestModel._DPMetaData = req.body._DPMetaData
        requestObject = await deputyTimesheetWithdrawRequestModel.save()
    } else {
        if(requestObject.CashDStatus == 0) {
            await DeputyTimesheetWithdrawRequestModel.findOneAndUpdate({"_id": requestObject._id}, 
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
            requestObject = await DeputyTimesheetWithdrawRequestModel.findOne({"_id": requestObject._id})
        }
    }
    return res.json({success: true, result: requestObject, message: '', code: 200});
};

exports.getDeputyTimesheetWithdrawRequest = async function(req, res) {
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
    var requests = await DeputyTimesheetWithdrawRequestModel.aggregate([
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

exports.approvedTimesheetWithdrawRequest = async function(req, res){
    if(!req.body.timesheet_request_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_request_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_REQUEST_ID"});
    }
    const queryUpdateRequest = DeputyTimesheetWithdrawRequestModel.findOneAndUpdate(
        {"_id": req.body.timesheet_request_id}, 
        { $set: {
            CashDStatus: 1
        }
    });
    const queryRequest = DeputyTimesheetWithdrawRequestModel.findOne({"_id": req.body.timesheet_request_id});
    const [requestObject] = await Promise.all([queryRequest, queryUpdateRequest]);
    return res.json({success: true, result: requestObject, message: '', code: 200});
};

exports.rejectTimesheetWithdrawRequest = async function(req, res){
    if(!req.body.timesheet_request_id){
        return res.status(400).json({success: false, result: null, message: 'The field "timesheet_request_id" is required.', code: 400, errorCode: "REQUIRE_TIMESHEET_REQUEST_ID"});
    }
    const queryUpdateRequest = DeputyTimesheetWithdrawRequestModel.findOneAndUpdate(
        {"_id": req.body.timesheet_request_id}, 
        { $set: {
            CashDStatus: 2
        }
    });
    var queryRequest = DeputyTimesheetWithdrawRequestModel.findOne({"_id": req.body.timesheet_request_id});
    const [requestObject] = await Promise.all([queryRequest, queryUpdateRequest]);
    return res.json({success: true, result: requestObject, message: '', code: 200});
};