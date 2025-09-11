var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var FeedbackModel = require("../models/feedback");

exports.getFeedbacks = async function(req, res, next) {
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

  var queryFeedbacks = FeedbackModel.aggregate([
      {$match: conditions },
      {$sort: { 'date' : -1 } },
      {$skip: page * pageSize},
      {$limit: pageSize}
    ]);
  
  var queryCountFeedBack = FeedbackModel.countDocuments(conditions);
  const [feedbacks, totalItem] = await Promise.all([queryFeedbacks, queryCountFeedBack]);
  return res.json({success: true, result: feedbacks, totalItem: totalItem, message: 'Get feedbacks successfully.', code: 200, errorCode: "GET_FEEDBACKS_SUCCESFULLY"});
};

exports.addFeedback = async function(req, res, next) {
  if(!req.body.company_id){
    return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
  } 
  if(!req.body.staff_id){
    return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
  }   
  if(!req.body.name){
    return res.status(400).json({success: false, result: null, message: 'The field "name" is required.', code: 400, errorCode: "REQUIRE_NAME"});
  }
  if(!req.body.email){
    return res.status(400).json({success: false, result: null, message: 'The field "email" is required.', code: 400, errorCode: "REQUIRE_EMAIL"});
  }
  if(!req.body.message){
    return res.status(400).json({success: false, result: null, message: 'The field "message" is required.', code: 400, errorCode: "REQUIRE_MESSAGE"});
  } 
  var newFeedback = new FeedbackModel({
    company_id: new mongoose.Types.ObjectId(req.body.company_id),
    staff_id: new mongoose.Types.ObjectId(req.body.staff_id),
    name: req.body.name,
    email: req.body.email,
    mobile: req.body.mobile,
    message: req.body.message,
  });
  newFeedback = await newFeedback.save();
  return res.json({success: true, result: newFeedback, message: 'Create feedback successfully.', code: 200, errorCode: "CREATE_FEEDBACK_SUCCESFULLY"});
};