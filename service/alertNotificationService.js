const { func } = require("joi");
const mongoose = require("mongoose");

const AlertNotificationModel = require("../models/alert_notification");

/**
 * Create new alert notification
 * @param {object} staffIds - IDs of staff list
 * @return {object} -device list
 */
const createNewAlertNotification = async (requestId, senderId, receiverId, systemCode, type, typeName, entityName, from, requestDate, timesheetId) => {
  const alertNotifications = new AlertNotificationModel()
  alertNotifications.sender_staff_id = senderId
  alertNotifications.receiver_staff_id = receiverId
  alertNotifications.system_code = systemCode
  alertNotifications.type = type
  alertNotifications.type_name = typeName
  alertNotifications.entity_name = entityName
  alertNotifications.from = from
  alertNotifications.request_date = requestDate
  alertNotifications.reference_timsheet_id = timesheetId
  alertNotifications.reference_request_id = requestId
  alertNotifications.created_date = new Date()
  await alertNotifications.save()
}

module.exports = {
  createNewAlertNotification
};