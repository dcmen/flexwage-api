const { func } = require("joi");
const mongoose = require("mongoose");

const DeductionModel = require("../models/deduction");
const PayDeductionModel = require("../models/pay_deduction");
const configModel = require('../config/config');
const fileUtils = require('../utilities/fileUtils');

/**
 * Create pay period.
 * @param {object} payPeriodId  - _id of current pay period
 * @param {string} staffId - _id of staff
 * @param {string} employee - company object
 * @param {string} lenderId - _id of lender
 * @return {object}
 */
const createPayDeduction = async (payPeriodId, staffId, company, lenderId) => {
  const payDeduction = new PayDeductionModel({
      pay_period_id: payPeriodId,
      staff_id: staffId,
      company_id: company._id,
      is_monoova_live_mode: company.is_monoova_live_mode,
      lender_id: lenderId,
      date: new Date()
  });
  return await payDeduction.save();
}

const createDeduction = async (company, amount, feeAmount, totalDeduction, bankDetails, lenderId, monoovaTransactionId, payDeductionId, receiptNumber) => {

  const newDeduction = new DeductionModel({
      company_id: company._id,
      name: 'Withdraw via CashD',
      amount: amount,
      fee_amount: feeAmount,
      total_deduction: totalDeduction,
      receipt_number: receiptNumber,
      transaction_fee_type: company.transaction_fee_type,
      transaction_fee_value: company.transaction_fee_value,
      bank_bsb_number: bankDetails.bsb,
      bank_account_number: bankDetails.accountNumber,
      bank_account_name: bankDetails.accountName,
      lender_id: lenderId
  });
  const deduction = await newDeduction.save();
  if(payDeductionId != null){
      await PayDeductionModel.findOneAndUpdate({
                          "_id": payDeductionId
                        }, {
                        $set: {
                          deduction_id: deduction._id,
                          transaction_id: monoovaTransactionId
                        }
            })
  }
  return deduction
}

const deletePayDeduction = async (payDeductionId) => {
    await PayDeductionModel.findByIdAndDelete({_id: payDeductionId});
}

const updateCashDFee = async (deductionId, payDeductionId, cashDFeeAmount, cashDTransactionFeeId) => {
  await DeductionModel.findOneAndUpdate({
                        "_id": deductionId
                      }, {
                      $set: {
                        cashd_fee_amount: cashDFeeAmount
                      }
                  })
  await PayDeductionModel.findOneAndUpdate({
                        "_id": payDeductionId
                      }, {
                      $set: {
                        cashd_fee_transaction_id: cashDTransactionFeeId
                      }
                  })                  
}

Number.prototype.pad = function(size) {
  var s = String(this);
  while (s.length < size) {s = "0" + s;}
  return s;
}
  
const getDeductions = async (staffId, page, pageSize) => {
    const query = generateGetDeductionQuery()
    const deductions = await PayDeductionModel.aggregate([
        {
          $match: {
            "staff_id": staffId,
            "is_validate_small_transaction": null
          }
        },
        ...query,
        {
          $sort: {
            'date': -1
          }
        },
        {
          $skip: page * pageSize
        },
        {
          $limit: pageSize
        },
        {$addFields: {
          "withdrawAmount" : "$deduction.amount",
          "feeAmount" : "$deduction.fee_amount",
          "totalDeduction" : "$deduction.total_deduction",
          "date": "$deduction.created_date",
          "receiptNumber" : "$deduction.receipt_number",
          "withdrawTransactionId" : { $concat: [ "Withdraw-", "$deduction.receipt_number" ] },
          "feeTransactionId" : { $concat: [ "Fee-", "$deduction.receipt_number" ] },
          "accountName" : "$deduction.bank_account_name",
          "accountNumber" : "$deduction.bank_account_number",
          "bsb" : "$deduction.bank_bsb_number",
          }
        },
        { $project : { withdrawAmount: 1 , feeAmount: 1, totalDeduction: 1,  date: 1, receiptNumber: 1, withdrawTransactionId: 1, feeTransactionId: 1, accountName: 1, accountNumber: 1, bsb: 1} }
    ])
    return deductions
}

const getDeductionCount = async (staffId) => {
    const query = generateGetDeductionQuery()
    const deductions = await PayDeductionModel.aggregate([
        {
          $match: {
            "staff_id": staffId,
            "is_validate_small_transaction": null
          }
        },
        ...query,
        {
          $group: {
            _id: null,
            count: {
              $sum: 1
            }
          }
        }
    ])
    return deductions[0]?.count || 0
}

function generateGetDeductionQuery() {
  return [
    {
      $lookup: {
        from: "deductions",
        localField: 'deduction_id',
        foreignField: '_id',
        as: 'deduction'
      }
    },
    {
      $unwind: "$deduction"
    }
  ]
}

const generateReceiptNumber = async () => {
  const configFilePath = await fileUtils.getFilePathInShareFolder(configModel.PRIVATE_SHARED_FILES_URL, configModel.CONFIG_FILE_NAME)
  const configData = await fileUtils.readJsonFile(configFilePath)
  let lastReceiptNumber = configData['numberOfMumbaReceipts'] || 0
  
  const receiptCount = lastReceiptNumber + 1;
  
  configData['numberOfMumbaReceipts'] = receiptCount
  await fileUtils.writeJsonFile(configFilePath, configData)

  const today = new Date()
  const todayString = today.toISOString().substr(0,10).replace(/-/g, "")
  return `MPN${todayString}${receiptCount.pad(7)}`
}

/**
 * Get pay deductions by staff which haven't been sent back to payroll system
 * @param {string} staffId - ID of employee
 * @param {string} payPeriodId - ID of pay period
 * @return {object}
 */
 async function getUnsentPayDeductionsByStaff(staffId, payPeriodId){
  const payDeductions = await PayDeductionModel.aggregate([
      {$lookup:
          {
              from: "deductions",
              localField: 'deduction_id',
              foreignField: '_id',
              as: 'deduction'
          }
      },
      {$unwind : "$deduction"},
      {$match : { 
                  "is_write_back_system" : 0,
                  "staff_id": staffId,
                  "pay_period_id": payPeriodId
              }}         
  ]);
  return payDeductions
};

/**
 * Update many Pay Period
 * @param {object} payDeductionIds  - Ids of pay deduction
 * @param {string} payload - data
 * @return {object}
 */
 const updatePayDeductionByIds = async (payDeductionIds, payload) => {
    await PayDeductionModel.updateMany({"_id": {$in: payDeductionIds}}, 
    { $set: payload
    });
  }

  const getAstuteWithdrawals = async (payPeriodId, page, pageSize) => {
    const query = generateGetDeductionQuery()
    const deductions = await PayDeductionModel.aggregate([
        {
          $match: {
            "pay_period_id": payPeriodId,
            "is_validate_small_transaction": null
          }
        },
        ...query,
        {
          $lookup: {
            from: "staffs",
            localField: 'staff_id',
            foreignField: '_id',
            as: 'staff'
          }
        },
        {
          $unwind: "$staff"
        },
        {
          $sort: {
            'date': -1
          }
        },
        {
          $skip: page * pageSize
        },
        {
          $limit: pageSize
        },
        {$addFields: {
          "firstName": "$staff.first_name",
          "lastName": "$staff.last_name",
          "astuteEmployeeId": "$staff.system_employee_id",
          "withdrawAmount" : "$deduction.amount",
          "feeAmount" : "$deduction.fee_amount",
          "totalDeduction" : "$deduction.total_deduction",
          "description" : "$deduction.name",
          "date": "$deduction.created_date"
          }
        },
        { $project : { firstName: 1, lastName: 1, astuteEmployeeId:1, withdrawAmount: 1 , feeAmount: 1, totalDeduction: 1, description: 1,  date: 1 } }
    ])
    return deductions;
  }

module.exports = {
  createPayDeduction,
  createDeduction,
  deletePayDeduction,
  updateCashDFee,
  getDeductions,
  getDeductionCount,
  generateReceiptNumber,
  getUnsentPayDeductionsByStaff,
  updatePayDeductionByIds,
  getAstuteWithdrawals
};