const mongoose = require("mongoose");

const PaymentVerificationCodeMode = require("../models/payment_verification_code");


/**
 * Get last OTC
 * @param {string} staffId - _id of staff
 * @param {string} userId - _id of user
 * @return {object}
 */
 const getLatestOTC = async (staffId, userId) => {
  let OTCs = await PaymentVerificationCodeMode.find({
          user_id: userId,
          staff_id: staffId
      }).sort({'created_date':-1}).limit(1)
  return OTCs.length > 0 ? OTCs[0] : null;
}

/**
 * Get OTC
 * @param {object} otc 
 * @param {string} staffId - _id of staff
 * @param {string} userId - _id of user
 * @return {object}
 */
const getOTC = async (otc, staffId, userId) => {
  let OTCs = await PaymentVerificationCodeMode.find({
          payment_verification_code: otc,
          user_id: userId,
          staff_id: staffId
      }).sort({'created_date':-1}).limit(1)
  return OTCs.length > 0 ? OTCs[0] : null;
}

/**
 * Delete OTC
 * @param {string} staffId - _id of staff
 * @param {string} userId - _id of user
 */
 const removeOTCs = async (staffId, userId) => {
    await PaymentVerificationCodeMode.deleteMany({staff_id: staffId, user_id: userId});
}

/**
 * Create OTC
 * @param {object} otc 
 * @param {string} staffId - _id of staff
 * @param {string} userId - _id of user
 * @param {number} expireTime - expire time in miliseconds
 */
 const createOTC = async (otc, staffId, userId, expireTime) => {
  let createdDate = new Date()
  let otcModel = new PaymentVerificationCodeMode({
      payment_verification_code: otc,
      user_id: userId,
      staff_id: staffId,
      expire_time: new Date(createdDate.getTime() + expireTime),
      created_date: createdDate
  });
  await otcModel.save();
}

/**
 * Update OTC to validated
 * @param {string} Id - _id of otc
 */
 const updateOTCToValidated = async (Id) => {
  await PaymentVerificationCodeMode.findOneAndUpdate({"_id": Id}, 
                                                        {$set: 
                                                            { is_validated: true }
                                                          }
                                                      );
}

module.exports = {
  getLatestOTC,
  getOTC,
  removeOTCs,
  createOTC,
  updateOTCToValidated
};