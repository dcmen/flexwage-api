var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var WorkingDayMark = require("../models/working_day_mark");
var StaffModel = require("../models/staff");
var PayPeriod = require("../models/pay_period");

exports.markWorkingDay = async function(req, res, next) {
    var staffId = null;
    if(req.body.staff_id){
        staffId = new mongoose.Types.ObjectId(req.body.staff_id)
    } else {
        var staff = await StaffModel.findOne({user_id: req.user_id});
        if(staff != null){
            staffId = staff._id;
        }
    }

    if(req.body.time_offset == null){
      return res.status(400).json({success: false, result: null, message: 'The field "time_offset" is required.', code: 400, errorCode: "REQUIRE_TIME_OFFSET"});
    }

    var nowUtc = new Date();
    var today = new Date(nowUtc.getTime() + parseInt(req.body.time_offset));
    today.setUTCHours(0, 0, 0, 0)

    if(!req.body.work_date){
        return res.status(400).json({success: false, result: null, message: 'The field "work_date" is required.', code: 400, errorCode: "REQUIRE_WORK_DATE"});
    }
    if(new Date(req.body.work_date).getTime() > today.getTime()){
        return res.status(400).json({success: false, result: null, message: 'Cannot add/edit future date', code: 400, errorCode: "REQUIRE_ADD_FUTURE_DATE"});
    }

    if(req.body.work_schedule_type == null){
        return res.status(400).json({success: false, result: null, message: 'The field "work_schedule_type" is required.', code: 400, errorCode: "REQUIRE_WORK_SCHEDULE_TYPE"});
    }

    var currentWorkingDayMark = await WorkingDayMark.findOne({  "staff_id": staffId, 
                                                      "work_date" : req.body.work_date
                                                    })
    if(currentWorkingDayMark == null){
        var newWorkingDayMark = new WorkingDayMark({
            staff_id: staffId,
            work_date: req.body.work_date,
            work_schedule_type: req.body.work_schedule_type
        });
        currentWorkingDayMark = await newWorkingDayMark.save(); 
    } else {
        currentWorkingDayMark.work_schedule_type = req.body.work_schedule_type
        await WorkingDayMark.findOneAndUpdate({"_id": currentWorkingDayMark._id}, 
        { $set: {
            work_schedule_type: req.body.work_schedule_type
        }});
    }

    var markedWorkingDays = await WorkingDayMark.aggregate([
        {$match: {
            "_id" : currentWorkingDayMark._id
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
    if(markedWorkingDays.length > 0){
        currentWorkingDayMark = markedWorkingDays[0]
    }

    return res.json({success: true, result: currentWorkingDayMark, message: 'Successfully.', code: 200, errorCode: "REQUEST_OK"});                                                
  };

  exports.getMarkedWorkingDays = async function(req, res, next) {
    if(!req.query.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }
    var staffId = new mongoose.Types.ObjectId(req.query.staff_id)
    if(!req.query.pay_period_id){
        return res.status(400).json({success: false, result: null, message: 'The field "pay_period_id" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD_ID"});
    }
    if(req.query.time_offset == null){
      return res.status(400).json({success: false, result: null, message: 'The field "time_offset" is required.', code: 400, errorCode: "REQUIRE_TIME_OFFSET"});
    }

    var nowUtc = new Date();
    var today = new Date(nowUtc.getTime() + parseInt(req.query.time_offset));
    today.setUTCHours(0, 0, 0, 0)

    var currentPeriod = await PayPeriod.findOne({_id: new mongoose.Types.ObjectId(req.query.pay_period_id)});

    var markedWorkingDays = Array()
    if(currentPeriod != null){
        markedWorkingDays = await WorkingDayMark.aggregate([
                                        {$match: {
                                            "staff_id" : staffId,
                                            "work_date" : {$gte: currentPeriod.start_date, $lte: currentPeriod.end_date, $lte: today}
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
    }

    return res.json({success: true, result: markedWorkingDays, message: 'Successfully.', code: 200, errorCode: "REQUEST_OK"});
}
