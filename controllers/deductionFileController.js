require('dotenv').config();
var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var moment = require('moment');
var DeductionFileModel = require("../models/deduction_file");
var DeductionFilePeriodModel = require("../models/deduction_file_period");
var PayPeriodModel = require("../models/pay_period");
var PayCalculateModel = require("../models/pay_calculate");
var CompanyModel = require("../models/company");
var SystemModel = require("../models/system");
var deputyTimesheetRequestController = require("./deputyTimesheetRequestController");
var xeroTimesheetController = require("./xeroTimesheetController");
var keyPayTimesheetController = require("./keyPayTimesheetController");
var KeckonTimesheetController = require("./reckonTimesheetController");
var userController = require("./userController");
var deductionController = require("./deductionController");
var PayPeriod = require("../models/pay_period");
var BankInforModel = require('../models/bank_infor');
var StaffModel = require('../models/staff');
const staff = require('../models/staff');
var configModel = require('../config/config');
var DirectDebitModel = require('../models/direct_debit_form');

const port = configModel.PORT
let host = "https://web.cashd.com.au";
if (process.env.TYPE.toLowerCase() == "dev") {
  host = "https://dev.web.cashd.com.au"
} else if (process.env.TYPE.toLowerCase() == "test") {
  host = "https://test.web.cashd.com.au"
} else if (process.env.TYPE.toLowerCase() == "prod") {
  host = "https://web.cashd.com.au"
}

exports.getDeductionFilesAndDetails = async function(req, res, next) {
  if(!req.query.company_id){
    return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
  } 
  var page = 0, pageSize = 1000;
  if(req.query.page && req.query.pageSize){
      page = parseInt(req.query.page);
      pageSize = parseInt(req.query.pageSize);
  }   
  var conditions = {
      "company_id" : new mongoose.Types.ObjectId(req.query.company_id)
  }

  var queryDeductionFiles = DeductionFileModel.aggregate([
      {$match: conditions },
      {$lookup:
          {
            from: "deduction_file_periods",
            let : { "deduction_file_id": "$_id"},
            pipeline: [
                            {
                              "$match": {
                                "$expr": {
                                  "$and": [
                                    {
                                      "$eq": ["$deduction_file_id", "$$deduction_file_id"]
                                    }
                                  ]
                                }
                              }
                            },
                            {$lookup:
                                  {
                                      from: "deduction_file_staffs",
                                      "let": { "deduction_period_id": "$_id"},
                                      "pipeline": [
                                              { "$match": { "$expr": { 
                                                  "$and": [
                                                      {
                                                          "$eq": [ "$deduction_period_id", "$$deduction_period_id" ]
                                                      }
                                                  ]
                                              } } }
                                          ],
                                      as: 'deduction_file_staffs'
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
                                                    }
                                                ]
                                            } } }
                                        ],
                                    as: 'pay_period'
                                }														
                            },
                            {$unwind : "$pay_period"}
                      ],
            as: 'deduction_file_periods'
          }
      },
      {$sort: { 'date' : -1 } },
      {$skip: page * pageSize},
      {$limit: pageSize}
    ]);
  
  // if(page == 0){
  var queryCountTotalDeductionFile = DeductionFileModel.countDocuments(conditions);
  const [deductionFiles, totalItem] = await Promise.all([queryDeductionFiles, queryCountTotalDeductionFile]);
      // var totalPage = Math.floor(totalItem/pageSize)
      // if(totalPage == 0 || totalItem%pageSize != 0){
      //     totalPage = totalPage + 1
      // }
  return res.json({success: true, result: deductionFiles, totalItem: totalItem, message: 'Get deduction files successfully.', code: 200, errorCode: "GET_DEDUCTION_FILES_SUCCESFULLY"});
  // } else {
  //     return res.json({success: true, result: deductionFiles, message: 'Get deduction files successfully.', code: 200, errorCode: "GET_DEDUCTION_FILES_SUCCESFULLY"});
  // }
};

exports.getDeductionFiles = async function(req, res, next) {
    if(!req.query.company_id){
      return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    } 
    var page = 0, pageSize = 1000;
    if(req.query.page && req.query.pageSize){
        page = parseInt(req.query.page);
        pageSize = parseInt(req.query.pageSize);
    }   
    var conditions = {
        "company_id" : new mongoose.Types.ObjectId(req.query.company_id)
    }
    var deductionFile = await DeductionFileModel.aggregate([
        {$match: conditions},
        {$sort: { 'date' : -1 } },
        {$skip: page * pageSize},
        {$limit: pageSize}
    ])
    return res.json({success: true, result: deductionFile, message: 'Get deduction files successfully.', code: 200, errorCode: "GET_DEDUCTION_FILES_SUCCESFULLY"});
};

exports.getDeductionFileDetail = async function(req, res, next) {
  if(!req.query.deduction_file_id){
    return res.status(400).json({success: false, result: null, message: 'The field "deduction_file_id" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_FILE_ID"});
  }    
  var conditions = {
      "deduction_file_id" : new mongoose.Types.ObjectId(req.query.deduction_file_id)
  }
  var deductionPeriod = await DeductionFilePeriodModel.aggregate([
      {$match : conditions},
      {$lookup:
        {
          from: "deduction_file_staffs",
          localField: '_id',
          foreignField: 'deduction_period_id',
          as: 'deduction_file_staffs'
        }
      },
      {$lookup:
        {
          from: "pay_periods",
          localField: 'pay_period_id',
          foreignField: '_id',
          as: 'pay_period'
        }
      },
      {$unwind : "$pay_period"},
      {$sort: { 'date' : -1 } }
  ])
  return res.json({success: true, result: deductionPeriod, message: 'Get deduction file detail successfully.', code: 200, errorCode: "GET_DEDUCTION_FILE_DETAIL_SUCCESFULLY"});
};

exports.getDeductionFilesOfEmployee = async function(req, res, next) {
  if(!req.query.company_id){
    return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
  } 
  if(!req.query.staff_id){
    return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
  } 
  var page = 0, pageSize = 1000;
  if(req.query.page && req.query.pageSize){
      page = parseInt(req.query.page);
      pageSize = parseInt(req.query.pageSize);
  }   
  var conditions = {
      "company_id" : new mongoose.Types.ObjectId(req.query.company_id)
  }
  var deductionFile = await DeductionFileModel.aggregate([
      {$match: conditions},
      {$lookup:
        {
          from: "deduction_file_periods",
          localField: '_id',
          foreignField: 'deduction_file_id',
          as: 'deduction_file_period'
        }
      },
      {$unwind : "$deduction_file_period"},
      {$lookup:
        {
          from: "deduction_file_staffs",
          localField: 'deduction_file_period._id',
          foreignField: 'deduction_period_id',
          as: 'deduction_file_staff'
        }
      },
      {$unwind : "$deduction_file_staff"},
      {$match : {"deduction_file_staff.staff_id": new mongoose.Types.ObjectId(req.query.staff_id)}},
      {$project : {deduction_file_period: 0, deduction_file_staff: 0} },
      {$sort: { 'date' : -1 } },
      {$skip: page * pageSize},
      {$limit: pageSize}
  ])
  return res.json({success: true, result: deductionFile, message: 'Get deduction files successfully.', code: 200, errorCode: "GET_DEDUCTION_FILES_SUCCESFULLY"});
};

exports.getDeductionFileDetailOfEmployee = async function(req, res, next) {
if(!req.query.deduction_file_id){
  return res.status(400).json({success: false, result: null, message: 'The field "deduction_file_id" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_FILE_ID"});
}   
if(!req.query.staff_id){
  return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
}  
var conditions = {
    "deduction_file_id" : new mongoose.Types.ObjectId(req.query.deduction_file_id)
}
var deductionPeriod = await DeductionFilePeriodModel.aggregate([
      {$match : conditions},
      {$lookup:
          {
              from: "deduction_file_staffs",
              "let": { "deduction_period_id": "$_id"},
              "pipeline": [
                      { "$match": { "$expr": { 
                          "$and": [
                              {
                                  "$eq": [ "$deduction_period_id", "$$deduction_period_id" ]
                              },
                              {
                                  "$eq": [ "$staff_id", new mongoose.Types.ObjectId(req.query.staff_id)]
                              }
                          ]
                      } } }
                  ],
              as: 'deduction_file_staffs'
          }														
      },
      {$lookup:
        {
          from: "pay_periods",
          localField: 'pay_period_id',
          foreignField: '_id',
          as: 'pay_period'
        }
      },
      {$unwind : "$pay_period"},
      {$sort: { 'date' : -1 } }
  ])
  return res.json({success: true, result: deductionPeriod, message: 'Get deduction file detail successfully.', code: 200, errorCode: "GET_DEDUCTION_FILE_DETAIL_SUCCESFULLY"});
  };


exports.getPeriodDeductionFiles = async function(req, res, next) {
    if(!req.query.company_id){
      return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    } 
    var page = 0, pageSize = 1000;
    if(req.query.page && req.query.pageSize){
        page = parseInt(req.query.page);
        pageSize = parseInt(req.query.pageSize);
    }
    var company = await CompanyModel.findOne({_id: new mongoose.Types.ObjectId(req.query.company_id)})  
    if(company == null){
      return res.status(400).json({success: false, result: null, message: 'Not found company.', code: 400, errorCode: "NOT_FOUND_COMPANY"});
    }
    var system =  await SystemModel.findOne({_id: company.system_id})
    if(system == null){
      return res.status(400).json({success: false, result: null, message: 'Not found system.', code: 400, errorCode: "NOT_FOUND_SYSTEM"});
    }
    var conditions = {}
    if(system.code == "XERO" || system.code == "RECKON" || system.code == "ASTUTE"){
        conditions = {
              "company_id" : new mongoose.Types.ObjectId(req.query.company_id),
              "xero_pay_calendar_id" : { $ne: null}
        }
    } else if(system.code == "KEYPAY"){
        conditions = {
            "company_id" : new mongoose.Types.ObjectId(req.query.company_id),
            "keypay_pay_schedule_id" : { $ne: null}
        }
    } else if(system.code == "DEPUTY"){
        conditions = {
            "company_id" : new mongoose.Types.ObjectId(req.query.company_id),
            "pay_period_origination_id" : { $ne: null}
        }
    } else {
        return res.status(400).json({success: false, result: null, message: 'This system is not support deduction files.', code: 400, errorCode: "REQUIRE_SYSTEM_NOT_SUPPORT"});
    }
    var payPeriods = await getPeriodDeductionFilesWith(conditions, page, pageSize, system.code)
    var totalItem = 0
    if(page == 0){
      totalItem = await getPeriodDeductionFilesWith(conditions, page, pageSize, system.code, true)
    }
    return res.json({success: true, totalItem: totalItem, result: payPeriods, message: 'Get period deduction files successfully.', code: 200, errorCode: "GET_DEDUCTION_FILES_SUCCESFULLY"});
};

async function getPeriodDeductionFilesWith(conditions, page, pageSize, systemCode, isCounted = false){
      var bodyContent = [
        {$match: conditions },
        {$lookup:
            {
              from: "pay_deductions",
              let : {
                  "pay_period_id": "$_id"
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
                                        "$eq": ["$is_write_back_system", 0]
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
                    "total_deductions_unsent": {
                                  "$sum": "$pay_deductions.deduction.total_deduction"
                                }
                              }
                          },
        {$lookup:
          {
            from: "deduction_file_periods",
            localField: '_id',
            foreignField: 'pay_period_id',
            as: 'deduction_file_periods'
          }
        },
        {$addFields: {
                        "total_deductions_sent": {
                                      "$sum": "$deduction_file_periods.deduction_total_amount"
                                    }
                                  }
                              }
        
    ]
    if(systemCode != null && systemCode == "DEPUTY"){
        bodyContent.push({$lookup:
                                  {
                                    from: "pay_period_originations",
                                    localField: 'pay_period_origination_id',
                                    foreignField: '_id',
                                    as: 'pay_period_origination'
                                  }
                                },
                          {$unwind : "$pay_period_origination"})

       bodyContent.push({$lookup:
                                  {
                                    from: "company_brands",
                                    localField: 'company_brand_id',
                                    foreignField: '_id',
                                    as: 'company_brands'
                                  }
                                })
                                //,{$unwind : "$company_brand"})                   
    } else if(systemCode != null && systemCode == "KEYPAY"){
        bodyContent.push({$lookup:
                              {
                                from: "keypay_pay_schedules",
                                localField: 'keypay_pay_schedule_id',
                                foreignField: '_id',
                                as: 'keypay_pay_schedule'
                              }
                          },
                          {$unwind : "$keypay_pay_schedule"})
    } else if(systemCode != null && (systemCode == "XERO" || systemCode == "RECKON" || systemCode == "ASTUTE")){
        bodyContent.push({$lookup:
                              {
                                from: "xero_pay_calendars",
                                localField: 'xero_pay_calendar_id',
                                foreignField: '_id',
                                as: 'xero_pay_calendar'
                              }
                          },
                          {$unwind : "$xero_pay_calendar"})
    }

    bodyContent.push({$project : {deduction_file_periods: 0, pay_deductions: 0, deductions: 0} })
    bodyContent.push({$sort: { 'start_date' : -1 }})
    if(isCounted){
        //count item
        bodyContent.push({
          $group: {
            _id: null,
            count: {
              $sum: 1
            }
          }
        })
        var totalCount = 0
        var count = await PayPeriodModel.aggregate(bodyContent)
        if (count != null && count.length > 0) {
            totalCount = count[0].count;
        }
        return totalCount
    } else {
        //Get data
        bodyContent.push({$skip: page * pageSize})
        bodyContent.push({$limit: pageSize})
        var payPeriods = await PayPeriodModel.aggregate(bodyContent)
        return payPeriods
    }
}
module.exports.getPeriodDeductionFilesWith = getPeriodDeductionFilesWith;

exports.getPeriodDeductionFilesOfEmployee = async function(req, res, next) {
    if(!req.query.company_id){
      return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.query.staff_id){
      return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    } 
    var page = 0, pageSize = 1000;
    if(req.query.page && req.query.pageSize){
        page = parseInt(req.query.page);
        pageSize = parseInt(req.query.pageSize);
    }
    var company = await CompanyModel.findOne({_id: new mongoose.Types.ObjectId(req.query.company_id)})  
    if(company == null){
      return res.status(400).json({success: false, result: null, message: 'Not found company.', code: 400, errorCode: "NOT_FOUND_COMPANY"});
    }
    var system =  await SystemModel.findOne({_id: company.system_id})
    if(system == null){
      return res.status(400).json({success: false, result: null, message: 'Not found system.', code: 400, errorCode: "NOT_FOUND_SYSTEM"});
    }
    var conditions = {}
    if(system.code == "XERO" || system.code == "RECKON"){
        conditions = {
          "$ne": ["$xero_pay_calendar_id",  null]
        }
    } else if(system.code == "KEYPAY"){
        conditions = {
          "$ne": ["$keypay_pay_schedule_id",  null]
        }
    } else {
        conditions = {}
    }
    
    var payCalculates = await PayCalculateModel.aggregate([
          {$match: {staff_id: new mongoose.Types.ObjectId(req.query.staff_id)}},
          {$lookup:
              {
                from: "pay_periods",
                let : {
                    "pay_period_id": "$pay_period_id"
                  },
                pipeline: [
                                {
                                  "$match": {
                                    "$expr": {
                                      "$and": [
                                        {
                                          "$eq": ["$_id", "$$pay_period_id"]
                                        },
                                        {
                                          "$eq": ["$company_id", new mongoose.Types.ObjectId(req.query.company_id)]
                                        },
                                        conditions
                                      ]
                                    }
                                  }
                                }
                          ],
                as: 'pay_period'
              }
          },
          {$unwind : "$pay_period"},
          {$lookup:
              {
                from: "pay_deductions",
                let : {
                    "pay_period_id": "$pay_period._id"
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
                                          "$eq": ["$is_write_back_system", 0]
                                        },
                                        {
                                          "$eq": ["$staff_id", new mongoose.Types.ObjectId(req.query.staff_id)]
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
                      "pay_period.total_deductions_unsent": {
                                    "$sum": "$pay_deductions.deduction.total_deduction"
                                  }
                                }
                            },
          {$lookup:
            {
              from: "deduction_file_periods",
              let : {
                  "pay_period_id": "$pay_period_id"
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
                                    "let": { "deduction_file_period_id": "$_id"},
                                    "pipeline": [
                                            { "$match": { "$expr": { 
                                                "$and": [
                                                    {
                                                        "$eq": [ "$deduction_period_id", "$$deduction_file_period_id" ]
                                                    },
                                                    {
                                                      "$eq": [ "$staff_id", new mongoose.Types.ObjectId(req.query.staff_id) ]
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
                          "pay_period.total_deductions_sent": {
                                        "$sum": "$deduction_file_periods.deduction_file_staff.deduction_total_amount"
                                      }
                                    }
                                },
          {$project : {'pay_period.deductions': 0} },
          {$sort: { 'pay_period.start_date' : -1 }}, 
          {$skip: page * pageSize},
          {$limit: pageSize}                 
    ])

    var payPeriods = new Array()
    for(var i = 0; i < payCalculates.length; i++){
        payPeriods.push(payCalculates[i].pay_period)
    }
  return res.json({success: true, result: payPeriods, message: 'Get period deduction files successfully.', code: 200, errorCode: "GET_DEDUCTION_FILES_SUCCESFULLY"});
};

exports.getPeriodDeductionFileById = async function(req, res, next) {
    if(!req.query.pay_period_id){
        return res.status(400).json({success: false, result: null, message: 'The field "pay_period_id" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD_ID"});
    }
    var conditions = {
        "_id" : new mongoose.Types.ObjectId(req.query.pay_period_id)
    }
    var payPeriods = await getPeriodDeductionFilesWith(conditions, 0, 1, null)
    var payPeriod = null
    if(payPeriods.length > 0){
        payPeriod = payPeriods[0]
    }
    return res.json({success: true, result: payPeriod, message: 'Get period deduction file successfully.', code: 200, errorCode: "GET_DEDUCTION_FILE_SUCCESFULLY"});
}

exports.getPeriodDeductionFileDetail = async function(req, res, next) {
  if(!req.query.pay_period_id){
    return res.status(400).json({success: false, result: null, message: 'The field "pay_period_id" is required.', code: 400, errorCode: "REQUIRE_PAY_PERIOD_ID"});
  } 
  if(!req.query.deduction_status){
    return res.status(400).json({success: false, result: null, message: 'The field "deduction_status" is required.', code: 400, errorCode: "REQUIRE_DEDUCTION_STATUS"});
  } 
  var page = 0, pageSize = 1000;
  if(req.query.page && req.query.pageSize){
      page = parseInt(req.query.page);
      pageSize = parseInt(req.query.pageSize);
  }   
  var conditions = {
      "pay_period_id" : new mongoose.Types.ObjectId(req.query.pay_period_id)
  }
  //0: Pending, 1: Success, 2: Failed, -1 : All
  // if([0,1,2].includes(Number(req.query.deduction_status))){
  //     conditions.deduction_status = Number(req.query.deduction_status)
  // }
  let deduction_status = Number(req.query.deduction_status);
  let conditionDeduction = {};
  if (deduction_status == 2) {
    conditions.deduction_status = 2;
  } else if (deduction_status == 1) {
    conditionDeduction = {"total_deductions_unsent": 0, "total_deductions_sent": {$gt: 0}};
  } else if (deduction_status == 0) {
    conditionDeduction = {"total_deductions_unsent": {$gte: 0}, "total_deductions_sent": 0};
  }
  var payPeriods = await PayCalculateModel.aggregate([
      {$match: conditions},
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
                      "total_deductions_unsent": {
                              "$sum": "$pay_deductions.deduction.total_deduction"
                      },
                      "total_fee_unsent": {
                              "$sum": "$pay_deductions.deduction.fee_amount"
                      },
                      "total_amount_unsent": {
                              "$sum": "$pay_deductions.deduction.amount"
                      }
                    }
      },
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
                      "total_deductions_sent": {
                            "$sum": "$deduction_file_periods.deduction_file_staff.deduction_total_amount"
                      },
                      "total_fee_sent": {
                            "$sum": "$deduction_file_periods.deduction_file_staff.deduction_fee"
                      },
                      "total_amount_sent": {
                            "$sum": "$deduction_file_periods.deduction_file_staff.deduction_amount"
                      }
                  }
      },
      {$project : {deduction_file_periods: 0, pay_deductions: 0, astute_rate: 0, xero_salary_earnings_rates:0, working_days_of_week:0} },
      {$match : conditionDeduction},
      {$sort: { 'staff.fullname' : -1 }},
      {$skip: page * pageSize},
      {$limit: pageSize}
      ])
  var totalItem = 0
  if(page == 0){
    var payPeriodsCount  = await PayCalculateModel.aggregate([
        {$match: conditions},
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
                        "total_deductions_unsent": {
                                "$sum": "$pay_deductions.deduction.total_deduction"
                        },
                        "total_fee_unsent": {
                                "$sum": "$pay_deductions.deduction.fee_amount"
                        },
                        "total_amount_unsent": {
                                "$sum": "$pay_deductions.deduction.amount"
                        }
                      }
        },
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
                        "total_deductions_sent": {
                              "$sum": "$deduction_file_periods.deduction_file_staff.deduction_total_amount"
                        },
                        "total_fee_sent": {
                              "$sum": "$deduction_file_periods.deduction_file_staff.deduction_fee"
                        },
                        "total_amount_sent": {
                              "$sum": "$deduction_file_periods.deduction_file_staff.deduction_amount"
                        }
                    }
        },
        {$project : {deduction_file_periods: 0, pay_deductions: 0, astute_rate: 0, xero_salary_earnings_rates:0, working_days_of_week:0} },
        {$match : conditionDeduction},
        {$sort: { 'staff.fullname' : -1 }},
      ]);
      totalItem = payPeriodsCount.length;
  }
  return res.json({success: true, totalItem: totalItem, result: payPeriods, message: 'Get period deduction files successfully.', code: 200, errorCode: null});
}; 


exports.runDeductionFileByScheduler = async function(req, res, next) {
  var today = new Date();
  today.setUTCHours(0, 0, 0, 0)  
  var systems = await SystemModel.find({})
    for(var i = 0; i < systems.length; i++){
        var system = systems[i]
        var payPeriods = []
        if(system.code === "DEPUTY"){
            payPeriods = await PayPeriodModel.aggregate([
                {$match : { "start_date":  {$lte: today},
                            "end_date":  {$gte: today},
                            "is_scheduler_run_deduction" : {$ne: true}
                          }
                },
                {$lookup:
                          {
                              from: "companies",
                              let : {
                                  "company_id": "$company_id"
                                },
                              pipeline: [
                            {
                                                "$match": {
                                                  "$expr": {
                                                    "$and": [
                                                      {
                                                        "$eq": ["$_id", "$$company_id"]
                                                      },
                                                      {
                                                        "$eq": ["$deduction_file_method", "SCHEDULER_RUN"]
                                                      },
                                                      {
                                                        "$eq": ["$system_id", system._id]
                                                      }
                                                    ]
                                                  }
                                                }
                                          }
                                        ],
                              as: 'company'
                          }
                  },
                  {
                    $unwind: "$company"
                  },
                  {$lookup:
                          {
                              from: "pay_period_originations",
                              let : {
                                  "pay_period_origination_id": "$pay_period_origination_id",
                                  "company_id": "$company_id",
                                  "pay_period_end_date": "$end_date"
                                },
                              pipeline: [
                              {
                                $addFields: {new_end_date: {$add: [{$subtract: ["$$pay_period_end_date", { $multiply: [ "$schedule_sub_date", 24*60*60*1000 ] } ]}, { $multiply: [ "$schedule_minute_time", 60*1000 ] }]}  }
                              },
                                              {
                                                "$match": {
                                                  "$expr": {
                                                    "$and": [
                                                      {
                                                        "$eq": ["$_id", "$$pay_period_origination_id"]
                                                      },
                                                      {
                                                        "$eq": ["$company_id", "$$company_id"]
                                                      },
                                                      {
                                                        "$gte": ["$new_end_date", today]
                                                      },
                                                      {
                                                        "$eq": ["$system_id", system._id]
                                                      }
                                                    ]
                                                  }
                                                }
                                              }
                                        ],
                              as: 'pay_period_origination'
                          }
                  },
                  {"$unwind": "$pay_period_origination"}
              ])

            if(payPeriods.length > 0){
                for(var j = 0; j < payPeriods.length; j++){
                    var payPeriod = payPeriods[j]
                    await deputyTimesheetRequestController.runDeductionsDeputyBackToHR3OnePayPeriod(null, payPeriod.company, payPeriod._id, true, true)
                }
            }
        } else if(system.code === "KEYPAY"){
            payPeriods = await PayPeriodModel.aggregate([
                {$match : { "start_date":  {$lte: today},
                            "end_date":  {$gte: today},
                            "is_scheduler_run_deduction" : {$ne: true}
                          }
                },
                {$lookup:
                          {
                              from: "companies",
                              let : {
                                  "company_id": "$company_id"
                                },
                              pipeline: [
                            {
                                                "$match": {
                                                  "$expr": {
                                                    "$and": [
                                                      {
                                                        "$eq": ["$_id", "$$company_id"]
                                                      },
                                                      {
                                                        "$eq": ["$deduction_file_method", "SCHEDULER_RUN"]
                                                      },
                                                      {
                                                        "$eq": ["$system_id", system._id]
                                                      }
                                                    ]
                                                  }
                                                }
                                          }
                                        ],
                              as: 'company'
                          }
                  },
                  {
                    $unwind: "$company"
                  },
                  {$lookup:
                          {
                              from: "keypay_pay_schedules",
                              let : {
                                  "keypay_pay_schedule_id": "$keypay_pay_schedule_id",
                                  "company_id": "$company_id",
                                  "pay_period_end_date": "$end_date"
                                },
                              pipeline: [
                              {
                                $addFields: {new_end_date: {$add: [{$subtract: ["$$pay_period_end_date", { $multiply: [ "$schedule_sub_date", 24*60*60*1000 ] } ]}, { $multiply: [ "$schedule_minute_time", 60*1000 ] }]}  }
                              },
                                              {
                                                "$match": {
                                                  "$expr": {
                                                    "$and": [
                                                      {
                                                        "$eq": ["$_id", "$$keypay_pay_schedule_id"]
                                                      },
                                                      {
                                                        "$eq": ["$company_id", "$$company_id"]
                                                      },
                                  {
                                                        "$gte": ["$new_end_date", today]
                                                      }
                                                    ]
                                                  }
                                                }
                                              }
                                        ],
                              as: 'keypay_pay_schedule'
                          }
                  },
                  {"$unwind": "$keypay_pay_schedules"}
              ])
              if(payPeriods.length > 0){
                  for(var j = 0; j < payPeriods.length; j++){
                      var payPeriod = payPeriods[j]
                      await keyPayTimesheetController.runDeductionsBackToKeyPayOnePayPeriod(null, payPeriod.company, payPeriod._id, true, true)
                  }
              }
        } else if(system.code === "XERO"){
            payPeriods = await PayPeriodModel.aggregate([
                {$match : { "start_date":  {$lte: today},
                            "end_date":  {$gte: today},
                            "is_scheduler_run_deduction" : {$ne: true}
                          }
                },
                {$lookup:
                          {
                              from: "companies",
                              let : {
                                  "company_id": "$company_id"
                                },
                              pipeline: [
                            {
                                                "$match": {
                                                  "$expr": {
                                                    "$and": [
                                                      {
                                                        "$eq": ["$_id", "$$company_id"]
                                                      },
                                  {
                                                        "$eq": ["$deduction_file_method", "SCHEDULER_RUN"]
                                                      }
                                                    ]
                                                  }
                                                }
                                          }
                                        ],
                              as: 'company'
                          }
                  },
                  {
                    $unwind: "$company"
                  },
                  {$lookup:
                          {
                              from: "xero_pay_calendars",
                              let : {
                                  "xero_pay_calendar_id": "$xero_pay_calendar_id",
                                  "company_id": "$company_id",
                                  "pay_period_end_date": "$end_date"
                                },
                              pipeline: [
                              {
                                $addFields: {new_end_date: {$add: [{$subtract: ["$$pay_period_end_date", { $multiply: [ "$schedule_sub_date", 24*60*60*1000 ] } ]}, { $multiply: [ "$schedule_minute_time", 60*1000 ] }]}  }
                              },
                                              {
                                                "$match": {
                                                  "$expr": {
                                                    "$and": [
                                                      {
                                                        "$eq": ["$_id", "$$xero_pay_calendar_id"]
                                                      },
                                                      {
                                                        "$eq": ["$company_id", "$$company_id"]
                                                      },
                                  {
                                                        "$gte": ["$new_end_date", today]
                                                      }
                                                    ]
                                                  }
                                                }
                                              }
                                        ],
                              as: 'xero_pay_calendar'
                          }
                  },
                  {"$unwind": "$xero_pay_calendar"}
            ])
          if(payPeriods.length > 0){
              for(var j = 0; j < payPeriods.length; j++){
                  var payPeriod = payPeriods[j]
                  await xeroTimesheetController.runDeductionsBackToXeroOnePayPeriod(null, payPeriod.company, payPeriod._id, true, true)
              }
          }
        } else if(system.code === "RECKON"){
          payPeriods = await PayPeriodModel.aggregate([
              {$match : { "start_date":  {$lte: today},
                          "end_date":  {$gte: today},
                          "is_scheduler_run_deduction" : {$ne: true}
                        }
              },
              {$lookup:
                        {
                            from: "companies",
                            let : {
                                "company_id": "$company_id"
                              },
                            pipeline: [
                          {
                                              "$match": {
                                                "$expr": {
                                                  "$and": [
                                                    {
                                                      "$eq": ["$_id", "$$company_id"]
                                                    },
                                {
                                                      "$eq": ["$deduction_file_method", "SCHEDULER_RUN"]
                                                    }
                                                  ]
                                                }
                                              }
                                        }
                                      ],
                            as: 'company'
                        }
                },
                {
                  $unwind: "$company"
                },
                {$lookup:
                        {
                            from: "xero_pay_calendars",
                            let : {
                                "xero_pay_calendar_id": "$xero_pay_calendar_id",
                                "company_id": "$company_id",
                                "pay_period_end_date": "$end_date"
                              },
                            pipeline: [
                            {
                              $addFields: {new_end_date: {$add: [{$subtract: ["$$pay_period_end_date", { $multiply: [ "$schedule_sub_date", 24*60*60*1000 ] } ]}, { $multiply: [ "$schedule_minute_time", 60*1000 ] }]}  }
                            },
                                            {
                                              "$match": {
                                                "$expr": {
                                                  "$and": [
                                                    {
                                                      "$eq": ["$_id", "$$xero_pay_calendar_id"]
                                                    },
                                                    {
                                                      "$eq": ["$company_id", "$$company_id"]
                                                    },
                                {
                                                      "$gte": ["$new_end_date", today]
                                                    }
                                                  ]
                                                }
                                              }
                                            }
                                      ],
                            as: 'xero_pay_calendar'
                        }
                },
                {"$unwind": "$xero_pay_calendar"}
          ])
        if(payPeriods.length > 0){
            for(var j = 0; j < payPeriods.length; j++){
                var payPeriod = payPeriods[j]
                await KeckonTimesheetController.runDeductionsBackToReckonOnePayPeriod(null, payPeriod.company, payPeriod._id, true, true)
            }
        }
      }  
    }
  return res.json({success: true, result: null, message: 'Schedule to Run Deductions successfully.', code: 200});   
}

async function sendMailDeductionFileByScheduler(toMail, subject, employerName, isSuccess, totalDeduction, employeesFaildList) {
    var body = `<tr>
    <td align="center" valign="top">
      <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
        style="max-width: 600px; padding: 20px 50px 30px 50px;" width="100%">
        <tbody>
          <tr>
            <td>
              <p><strong>Hi ${employerName} </strong>,</p>`;
    if(isSuccess == true){
        body += `<p>A deduction file has been successfully sent to your payroll system, with the deduction amount of $${totalDeduction},
        which will be paid back to CashD in the next pay run</p>
        <p>For all enquiries, please contact <a href="mailto:support@cashd.com.au">support@cashd.com.au</a>.</p>`;
    } else {
        body += `<p>A pay run has not been setup for this period and therefore the deduction file has not been successfully sent to your payroll system.</p>
        <p>The total amount of the deduction is $${totalDeduction}.</p>`;
        if(employeesFaildList != null && employeesFaildList.length > 0){
            body += `<p style="margin: 0; line-height: 1.5">These are some employees who cannot be written deductions back to payroll system. Please check this issue on the basis of the following reasons:</p>`;
            for(var i = 0; i < employeesFaildList.length; i++){
                body += `<p style="margin: 0; padding-top: 5px;">
                  -  ${employeesFaildList[i]}
                </p>`;
            }
        }
        body += `<p>Please contact <a href="mailto:support@cashd.com.au">support@cashd.com.au</a>, to discuss this issue.</p>`;
    }
    body += `<p style="margin-top: 30px;">Thanks!</p>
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

    await userController.sendSmtpEmail(toMail, subject, body)  
}
module.exports.sendMailDeductionFileByScheduler = sendMailDeductionFileByScheduler;

exports.scheduleWriteDeductionReminderEmail = async function(req, res, next){
  var today = new Date();
  let timeZoneOffsetToMs = today.getTimezoneOffset()*60*1000;
  //today.setUTCHours(0, 0, 0, 0) ;
  var companies = await CompanyModel.aggregate([
    {
      $match: {
        'remind_write_deduction_date': {$nin: [null]},
        'remind_write_deduction_time': {$nin: [null]},
        'deduction_file_method': {$ne: 'SCHEDULER_RUN'}
      }
    },
    {
      $lookup: {
        from: 'pay_periods',
        let: {
          'company_id': '$_id',
          'remind_write_deduction_date': '$remind_write_deduction_date',
          'remind_write_deduction_time': '$remind_write_deduction_time'
        },
        pipeline: [
          {
            $addFields: {new_date: {$add: [{$subtract: ["$end_date", { $multiply: [ "$$remind_write_deduction_date", 24*60*60*1000 ] } ]}, {$add: [timeZoneOffsetToMs, { $multiply: [ "$$remind_write_deduction_time", 60*1000 ] }]} ]}  }
          },
          {
            $match: {
              "$expr": {
                "$and": [
                  {"$eq": ["$company_id", "$$company_id"]},
                  {"$lte": ["$new_date", today]},

                ]
              }
            }
          },
          {
            $match: {"is_send_mail_deduction_reminder": {$in: [false, null]}}
          }
        ],
        as: 'pay_periods'
      }
    }
  ]);

  if (companies && companies.length > 0 ) {
    for (let i = 0; i < companies.length; i++) {
      const company = companies[i];
      const staffs = await StaffModel.aggregate([
                                                    {
                                                      $match: {
                                                        company_id: company._id,
                                                        is_allow_login_other_system: 1,
                                                      },
                                                    },
                                                    {
                                                      $lookup: {
                                                        from: "users",
                                                        localField: "user_id",
                                                        foreignField: "_id",
                                                        as: "user",
                                                      },
                                                    },
                                                    { $unwind: "$user" }
                                                ]);
      for (let j = 0; j < company.pay_periods.length; j++) {
        const payPeriod = company.pay_periods[j];
        if (payPeriod != null) {
            let endDate = '12:00 PM on ' + moment(payPeriod.end_date).format("DD/MM"); 
            let payRate = moment(payPeriod.start_date).format("DD/MM/YYYY") + " to " + moment(payPeriod.end_date).format("DD/MM/YYYY");
            if (staffs?.length > 0) {
              var emails = new Array()
              for (let k = 0; k < staffs.length; k++) {
                  const staff = staffs[k];
                  // if(emails.indexOf(staff.email) == -1){
                  //     emails.push(staff.email)
                  //     deductionController.sendMailRemindDeductionFile(staff.email, payRate, endDate);
                  // }
                  if(emails.indexOf(staff.user.email) == -1){
                      emails.push(staff.user.email)
                      deductionController.sendMailRemindDeductionFile(staff.user.email, payRate, endDate);
                  }
              }
            }
            await PayPeriod.findOneAndUpdate({_id: payPeriod._id}, {$set: {is_send_mail_deduction_reminder: true}});
        }
      }
    }
  }
  return res.json({success: true, result: null, message: 'Schedule to send email to write Deductions successfully.', code: 200});
}

exports.scheduleDDAutoRepayment = async function(req, res, next){
  var today = new Date();
  let timeZoneOffsetToMs = today.getTimezoneOffset()*60*1000;
  // today.setUTCHours(0, 0, 0, 0) ;
  var companies = await CompanyModel.aggregate([
    {
      $match: {
        'make_repayment_date': {$nin: [null]},
        'make_repayment_time': {$nin: [null]},
        'deduction_repayment_type': {$in: ['DIRECT_DEBIT_AUTO_PAY', 'DIRECT_DEBIT_BY_APPROVAL']}
      }
    },
    {
      $lookup: {
        from: 'pay_periods',
        let: {
          'company_id': '$_id',
          'make_repayment_date': '$make_repayment_date',
          'make_repayment_time': '$make_repayment_time'
        },
        pipeline: [
          {
            $addFields: {new_date: {$add: [{$add: ["$end_date", { $multiply: [ "$$make_repayment_date", 24*60*60*1000 ] } ]}, {$add: [timeZoneOffsetToMs, { $multiply: [ "$$make_repayment_time", 60*1000 ] } ]}]}  }
          },
          {
            $match: {
              "$expr": {
                "$and": [
                  {"$eq": ["$company_id", "$$company_id"]},
                  {"$lte": ["$new_date", today]},
                  {"is_send_mail_repayment": true},
                ]
              }
            }
          },
          { $match: {"repayment_status": {$in : ["PENDING", null]} } }
        ],
        as: 'pay_periods'
      }
    }
  ]);

  if (companies && companies.length > 0 ) {
    for (let i = 0; i < companies.length; i++) {
      const company = companies[i];
      var companyBank = null
      if(company.direct_debit_form_id != null) {
          companyBank = await DirectDebitModel.findOne({_id: company.direct_debit_form_id})
      }
      if(companyBank !== null && companyBank.status == "APPROVED") {
        for (let j = 0; j < company.pay_periods.length; j++) {
          let payPeriodId = company.pay_periods[j]._id;
          var payPeriods = await getPeriodDeductionFilesWith({"_id" : new mongoose.Types.ObjectId(payPeriodId)}, 0, 1, null);
          var payPeriod = null
          var amount = 0
          if(payPeriods.length > 0){
            payPeriod = payPeriods[0]
            amount = Number((payPeriod.total_deductions_unsent + payPeriod.total_deductions_sent).toFixed(2));
          }
          if(amount > 0) {
            const employers = await StaffModel.aggregate([
                                                          {
                                                            $match: {
                                                              company_id: company._id,
                                                              is_allow_login_other_system: 1,
                                                              is_active: 1
                                                            },
                                                          },
                                                          {
                                                            $lookup: {
                                                              from: "users",
                                                              localField: "user_id",
                                                              foreignField: "_id",
                                                              as: "user",
                                                            },
                                                          },
                                                          { $unwind: "$user" }
                                                      ]);
            let payRate = moment(payPeriod.start_date).format("DD/MM/YYYY") + " to " + moment(payPeriod.end_date).format("DD/MM/YYYY");
            if (company.deduction_repayment_type === "DIRECT_DEBIT_BY_APPROVAL") {
              await PayPeriod.findOneAndUpdate({_id: payPeriodId}, {$set: {repayment_status: "REQUESTED", deduction_repayment_type: "DIRECT_DEBIT_BY_APPROVAL"}});
              if (employers?.length > 0) {
                  var emails = new Array()
                  for (let k = 0; k < employers.length; k++) {
                      const employer = employers[k];
                      // if(emails.indexOf(employer.email) == -1){
                      //     emails.push(employer.email)
                      //     let link = `${host}/approve/ngMDjhMcninh1Rv_${payPeriodId}_Sa8dC90CATyqDXjSDwzLDtr6uNDslYjL9XI_${employer._id}`;
                      //     deductionController.sendMailApprovalRequest(employer.email, payRate, amount, link);
                      // }
                      if(emails.indexOf(employer.user.email) == -1){
                          emails.push(employer.user.email)
                          let link = `${host}/approve/ngMDjhMcninh1Rv_${payPeriodId}_Sa8dC90CATyqDXjSDwzLDtr6uNDslYjL9XI_${employer._id}`;
                          deductionController.sendMailApprovalRequest(employer.user.email, payRate, amount, link);
                      }
                  }
              }
            }
            if (company.deduction_repayment_type === "DIRECT_DEBIT_AUTO_PAY") {
              if (payPeriod.total_deductions_unsent == 0) {
                await deductionController.makeDirectDebitRepaymentMain(company, companyBank, payPeriod, employers, payRate, amount);
              }
            }
          }
        }
      }
    }
  }

  return res.json({success: true, result: null, message: 'Schedule to make DD repayment successfully.', code: 200});
}

function convertMinuteToStringTime(minute) {
  let h = Math.floor(minute / 60);
  let m = minute % 60;
  h = h < 10 ? '0' + h : h;
  m = m < 10 ? '0' + m : m;
  return `${h}:${m}`;
}

async function sendDDRepaymentAlert(companyId, payPeriodId){
    const staffs = await StaffModel.aggregate([
                                              {
                                                $match: {
                                                  company_id: companyId,
                                                  is_allow_login_other_system: 1,
                                                },
                                              },
                                              {
                                                $lookup: {
                                                  from: "users",
                                                  localField: "user_id",
                                                  foreignField: "_id",
                                                  as: "user",
                                                },
                                              },
                                              { $unwind: "$user" }
                                          ]);
    var payPeriods = await getPeriodDeductionFilesWith({"_id" : new mongoose.Types.ObjectId(payPeriodId)}, 0, 1, null);
    var payPeriod = null
    if(payPeriods.length > 0){
        payPeriod = payPeriods[0]
    }
    const company = await CompanyModel.findOne({_id: companyId})
    if (payPeriod != null && Number(payPeriod.total_deductions_sent.toFixed(2)) > 0 && company?.make_repayment_date && company?.make_repayment_time) {
        var date = new Date(payPeriod.end_date);
        date.setDate(date.getDate() + Number(company.make_repayment_date))
        let newDate = moment(date).format('YYYY-MM-DD');
        let dateString = moment(newDate + " " + convertMinuteToStringTime(company.make_repayment_time)).format("DD/MM/YYYY HH:mm"); 
        let dueOfPayment = moment(newDate + " " + convertMinuteToStringTime(company.make_repayment_time)).format('YYYY-MM-DD HH:mm'); 
        let amount = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", }).format(payPeriod.total_deductions_sent);
        let payRate = moment(payPeriod.start_date).format("DD/MM/YYYY") + " to " + moment(payPeriod.end_date).format("DD/MM/YYYY");
        if (staffs?.length > 0) {
          for (let k = 0; k < staffs.length; k++) {
            const user = staffs[k].user;
            if (user.email) {
              deductionController.sendEmailRepayment(payRate, amount, dateString, user.email);
            }
          }
        }
        await PayPeriod.findOneAndUpdate({_id: payPeriod._id}, {$set: {payment_due_date: dueOfPayment, is_send_mail_repayment: true, is_prevent_withdrawals: true}});
    } 
}
module.exports.sendDDRepaymentAlert = sendDDRepaymentAlert;
