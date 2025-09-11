var mongoose = require('mongoose');
var passport = require('passport');
require('../config/passport')(passport);
var express = require('express');
var NotificationCompanySettingModel = require("../models/notification_company_settings");
var NotificationModel = require("../models/notifications");

exports.getNotificationCompanySettings = async function(req, res, next) {
    if(!req.query.company_id){
      return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    var notificationSettings = await NotificationCompanySettingModel.aggregate([
        {$match : { "company_id":  new mongoose.Types.ObjectId(req.query.company_id) }},
        {$lookup:
          {
            from: "notifications",
            localField: 'notification_id',
            foreignField: '_id',
            as: 'notification'
          }
        },
        {$unwind : "$notification"}
    ]);
    return res.json({success: true, result: notificationSettings, message: 'Get notification settings successfully.', code: 200});
};

exports.setNotificationCompanySettings = async function(req, res, next) {
      if(!req.body.notification_setting_id){
        return res.status(400).json({success: false, result: null, message: 'The field "notification_setting_id" is required.', code: 400, errorCode: "REQUIRE_NOTIFICATION_SETTING_ID"});
      }
      if(req.body.status == null){
        return res.status(400).json({success: false, result: null, message: 'The field "status" is required.', code: 400, errorCode: "REQUIRE_NOTIFICATION_SETTING_STATUS"});
      }
      var notificationSetting = await NotificationCompanySettingModel.findOne({_id: new mongoose.Types.ObjectId(req.body.notification_setting_id)});
      if(notificationSetting == null){
          return res.status(400).json({success: false, result: null, message: 'Not found notification setting.', code: 200, errorCode: "REQUIRE_NOT_FOUND_NOTIFICATION_SETTING"});
      }
      await NotificationCompanySettingModel.findOneAndUpdate({"_id": notificationSetting._id}, 
              { $set: {
                    status: req.body.status
                }});
      var notificationSettings = await NotificationCompanySettingModel.aggregate([
              {$match : { "_id":  notificationSetting._id }},
              {$lookup:
                {
                  from: "notifications",
                  localField: 'notification_id',
                  foreignField: '_id',
                  as: 'notification'
                }
              },
              {$unwind : "$notification"}
          ]);
      if(notificationSettings.length == 0){
          return res.status(400).json({success: false, result: null, message: 'Not found notification setting.', code: 200, errorCode: "REQUIRE_NOT_FOUND_NOTIFICATION_SETTING"});
      }
      return res.json({success: true, result: notificationSettings[0], message: 'Setting notification successfully.', code: 200});
  };

  async function syncOrGetNotificationsForCompany(companyId, systemId, isSync) {
    if(isSync){  
          var notifications = await NotificationModel.find({system_id: systemId})
            var notificationSettings = await NotificationCompanySettingModel.aggregate([
              {$match : { "company_id":  companyId }},
              {$lookup:
                {
                  from: "notifications",
                  localField: 'notification_id',
                  foreignField: '_id',
                  as: 'notification'
                }
              },
              {$unwind : "$notification"}
          ]);
          if(notifications.length == notificationSettings.length){
              return notificationSettings
          }
          var notificationNotSettingIds = []
          for(var i = 0; i < notifications.length; i++) {
              var isAdded = false  
              for(var j = 0; j < notificationSettings.length; j++) {
                  if(notifications[i]._id == notificationSettings[j].notification._id){
                      isAdded = true
                      break
                  }
              }
              if(!isAdded){
                  notificationNotSettingIds.push(notifications[i]._id)
              }
          }
          if(notificationNotSettingIds.length > 0){
              for(var i = 0; i < notificationNotSettingIds.length; i++){
                    var newNotificationSetting = new NotificationCompanySettingModel({
                          company_id: companyId,
                          notification_id: notificationNotSettingIds[i],
                          status: 0
                    });
                    await newNotificationSetting.save(); 
              }
          }
    }
    var notificationSettings = await NotificationCompanySettingModel.aggregate([
        {$match : { "company_id":  companyId }},
        {$lookup:
          {
            from: "notifications",
            localField: 'notification_id',
            foreignField: '_id',
            as: 'notification'
          }
        },
        {$unwind : "$notification"}
    ]);
    return notificationSettings  
  }
  module.exports.syncOrGetNotificationsForCompany = syncOrGetNotificationsForCompany;


