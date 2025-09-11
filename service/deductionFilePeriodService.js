const mongoose = require("mongoose");

const DeductionFilePeriodModel = require("../models/deduction_file_period")
const DeductionFileStaffModel = require("../models/deduction_file_staff")


/**
 * Create deduction file of pay period
 * @param {string} payPeriodId - _id of pay period
 * @param {string} amount - amount
 * @return {object}
 */
async function createDeductionFilePeriod(payPeriodId, amount){
    const deductionFilePeriod = new DeductionFilePeriodModel()
    deductionFilePeriod.pay_period_id = payPeriodId
    deductionFilePeriod.deduction_total_amount = amount
    deductionFilePeriod.created_date = new Date()
    return await deductionFilePeriod.save()
};

/**
 * Create deduction file of staff
 * @param {string} deductionFilePeriodId - ID of deduction file period
 * @param {string} staffId - ID of staff
 * @param {string} staffFullName - full name of staff
 * @param {string} amount - total of withdrawals
 * @param {string} fee - total of fee
 * @param {string} totalAmount - total of withdrawals & fee
 * @param {string} isMonoovaLiveMode - Monoova env (Sanbox & Prod)
 * @return {object}
 */
 async function createDeductionFileStaff(deductionFilePeriodId, staffId, staffFullName, amount, fee, totalAmount, isMonoovaLiveMode){
    const deductionFileStaff = new DeductionFileStaffModel()
    deductionFileStaff.deduction_period_id = deductionFilePeriodId
    deductionFileStaff.staff_id = staffId
    deductionFileStaff.staff_fullname = staffFullName
    deductionFileStaff.deduction_amount = amount
    deductionFileStaff.deduction_fee = fee
    deductionFileStaff.deduction_total_amount = totalAmount
    deductionFileStaff.is_monoova_live_mode = isMonoovaLiveMode
    return await deductionFileStaff.save()    
};

/**
 * Update many Pay Period
 * @param {object} deductionFilePeriodId  - Ids of deduction file period
 * @param {string} payload - data
 * @return {void}
 */
const updateDeductionFilePeriodById = async (deductionFilePeriodId, payload) => {
    await DeductionFilePeriodModel.findOneAndUpdate({"_id": deductionFilePeriodId}, {$set: payload});
}

module.exports = {
  createDeductionFilePeriod,
  createDeductionFileStaff,
  updateDeductionFilePeriodById
};