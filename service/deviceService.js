const { func } = require("joi");
const mongoose = require("mongoose");

const DeviceModel = require("../models/device");

/**
 * Get device list by staffId
 * @param {object} staffId - ID of staff
 * @return {object} -device list
 */
 const getDevicesFromStaffId = async (staffId) => {
  const tokens = await DeviceModel.find({staff_id: staffId}, {device_token : 1, os: 1, _id : 0})
  return tokens
}

/**
 * Get device list by staffID list
 * @param {object} staffIds - IDs of staff list
 * @return {object} -device list
 */
const getDevicesFromStaffIds = async (staffIds) => {
  const tokens = await DeviceModel.find({staff_id: {$in : staffIds}}, {device_token : 1, os: 1, _id : 0})
  return tokens
}

module.exports = {
  getDevicesFromStaffId,
  getDevicesFromStaffIds
};