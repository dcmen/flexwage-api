const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const TOKEN_EXPIRES_IN = 3600;
const REFRESH_TOKEN_TIME_CHANGE = 31536000;

const { REFRESH_SECRET_KEY, SECRET_KEY } = require("../config/database");

const UserModel = require("../models/user");
const StaffModel = require("../models/staff");
const CompanyModel = require("../models/company");
const SystemModel = require("../models/system");
const AppRefreshToken = require("../models/app_refresh_token");
const DeductionModel = require("../models/deduction");
const PayPeriodModel = require("../models/pay_period");
const PayCalculateModel = require("../models/pay_calculate");
const LenderLinkCompanyModel = require("../models/lender_link_company");
const XeroPayScheduleModel = require("../models/xero/xero_payroll_calendar");
const KeypayPayScheduleModel = require("../models/keypay/keypay_pay_schedule");
const DeputyPayScheduleModel = require("../models/pay_period_origination");
/**
 * Create staff.
 * @param {object} info  - Info of user
 * @param {string} userId - Id of user
 * @param {string} employeeId - Id of uer in Mumba
 * @param {string} companyId - Id of company
 * @return {object}
 */
const createStaff = async (info, userId, employeeId, companyId) => {
  const count = await StaffModel.countDocuments();
  const staff = new StaffModel({
    ...info,
    user_id: userId,
    system_user_id: employeeId,
    system_employee_id: employeeId,
    company_id: companyId,
    cashdid_code: count + 1
  });
  return await staff.save();
}

/**
 * Create user.
 * @param {object} info  - Info of user
 * @param {string} employeeId - Id of uer in Mumba
 * @param {string} companyId - Id of company
 * @return {object}
 */
 const createUser = async (info, employeeId, companyId) => {
  const user = new UserModel({
    ...info,
    employee_id: employeeId,
    company_id: companyId
  });
  return await user.save();
}

/**
 * Get refresh token
 * @param {string} userId - Id of user
 * @param {string} deviceId - Id of device
 * @return {object}
 */
const getRefreshToken = async (userId, deviceId) => {
  const refreshToken = jwt.sign(
    { user_id: userId, device_id: deviceId},
    REFRESH_SECRET_KEY,
    {
      expiresIn: REFRESH_TOKEN_TIME_CHANGE, //1 Y
    }
  );
  let appRefreshToken = await AppRefreshToken.findOne({
    user_id: userId,
    device_id: deviceId,
  });
  if (appRefreshToken != null) {
    updateRefreshToken(appRefreshToken._id, refreshToken);
  } else {
    addRefreshToken(userId, deviceId, refreshToken);
  }
  return refreshToken;
} 

/**
 * Update new refresh token to database.
 * @param {string} appRefreshTokenId - Id of refresh token
 * @param {string} refreshToken - New refresh token 
 * @return {void}
 */
const updateRefreshToken = async (appRefreshTokenId, refreshToken) => {
  await AppRefreshToken.findOneAndUpdate(
    { _id:  appRefreshTokenId},
    {
      $set: {
        value: "JWT " + refreshToken,
        last_value: "JWT " + refreshToken,
        updated_at: new Date(),
      },
    }
  );
}

/**
 * Add new refresh token to database.
 * @param {string} userId - Id of user
 * @param {string} deviceId - Id of device
 * @param {string} refreshToken - New refresh token 
 * @return {void} 
 */
const addRefreshToken = async (userId, deviceId, refreshToken) => {
  let appRefreshToken = new AppRefreshToken({
    user_id: userId,
    device_id: deviceId,
    value: "JWT " + refreshToken,
    last_value: "JWT " + refreshToken,
    updated_at: new Date(),
  });
  await appRefreshToken.save();
}

/**
 * Get user.
 * @param {string} employeeId - Id of uer in Mumba
 * @return {object} type - document retrieved from DB
 */
const getUser = async (employeeId) => {
  return UserModel.findOne({ employee_id: employeeId });
}

/**
 * Get company.
 * @param {string} companyName - name of company
 * @return {object} type - document retrieved from DB
 */
const getCompany = async (companyName) => {
  return CompanyModel.findOne({ company_name: companyName });
}

/**
 * Get staff.
 * @param {string} companyId - Id of company
 * @param {string} employeeId - Id of uer in Mumba
 * @param {string} userId - Id default of user
 * @return {object} type - document retrieved from DB
 */
 const getStaff = async (companyId, employeeId, userId) => {
  return await StaffModel.findOne({
    company_id: companyId,
    system_user_id: employeeId,
    user_id: userId,
  });
}

/**
 * Map body params to model.
 * @param {string} firstName - First of user
 * @param {string} lastName - Last of user
 * @param {string} mobile - Mobile of user
 * @return {object} 
 */
const mapInfoUser = (firstName, lastName, mobile) => {
  const information = {
    first_name: firstName || "",
    last_name: lastName || "",
    fullname: firstName + " " + lastName,
    mobile: mobile || null,
  };
  return information;
} 

/**
 * Format user for token.
 * @param {object} user - Document retrieved from DB
 * @param {string} companyId - Id of company
 * @return {object} 
 */
const formatUser = (user, companyId) => {
  return {
    first_name: user.first_name,
    last_name: user.last_name,
    fullname: user.fullname,
    employee_id: user.employee_id,
    staff_id: user.staff_id,
    _id: user._id,
    company_id: companyId,
    is_admin: user.is_admin
  };
}

/**
 * Format user for token.
 * @param {object} user - Document retrieved from DB
 * @param {string} companyId - Id of company
 * @param {object} information - User information
 * @param {string} employeeId - Id of uer in Mumba
 * @return {object} 
 */
const checkStaff = async (user, companyId, employeeId, information) => {
  let newUser, staff;
  if (user) {
    staff = await getStaff(companyId, employeeId, user._id);
    newUser = user;
  } else {
    newUser = await createUser(information, employeeId, companyId);
  }
  if (!staff) {
    staff = await createStaff(information, newUser._id, newUser.employee_id, companyId);
  }
  newUser.staff_id = staff._id;
  return newUser;
}

/**
 * Get staff from ID.
 * @param {string} staff_id - _id of staff
 * @return {object} type - document retrieved from DB
 */
 const getStaffById = async (staffId) => {
  var staffs = await StaffModel.aggregate([
                    {
                        $match: {
                            _id: staffId
                        },
                    },
                    {
                        $lookup: {
                            from: "companies",
                            localField: "company_id",
                            foreignField: "_id",
                            as: "company",
                        },
                    },
                    {$unwind: "$company"}
                ]);
  
  return staffs.length > 0 ? staffs[0] : null
}

const getPayPeriodByPaycycleCode = async (paycycleCode, staffId) => {
  let payPeriods = await PayPeriodModel.aggregate([
    {
      $match: {
        "paycycle_code": paycycleCode
      }
    },
    {
      $lookup: {
          from: "pay_calculates",
          localField: '_id',
          foreignField: 'pay_period_id',
          as: 'pay_calculate'
        }
    },
    {
      $unwind: "$pay_calculate"
    },
    {
      $match: {
        "pay_calculate.staff_id": staffId
      }
    }
  ])
  return payPeriods.length > 0 ? payPeriods[0] : null
}

const getTotalDeduction = async (staffId, payPeriodId, company) => {
    let deductions = await DeductionModel.aggregate([{
        $lookup: {
            from: "pay_deductions",
            localField: '_id',
            foreignField: 'deduction_id',
            as: 'pay_deductions'
          }
      },
      {
        $unwind: "$pay_deductions"
      },
      {
        $match: {
          "pay_deductions.is_monoova_live_mode": company.is_monoova_live_mode,
          "pay_deductions.staff_id": staffId,
          "pay_deductions.pay_period_id": payPeriodId
        }
      },
      { $group: { _id : null, totalDeduction : { $sum: "$total_deduction" } } }
    ])
    return deductions.length > 0 ? deductions[0].totalDeduction : 0
}

const calculateFeeFromAmountAvailable = async (availableAmount, company) => {
  let currentFee = 0
  if(company.transaction_fee_type == null || company.transaction_fee_type == "PERCENT"){
      let amountAvailableNotFee = availableAmount * 100/(100 + company.transaction_fee_value)
      currentFee = availableAmount - amountAvailableNotFee
  } else if(company.transaction_fee_type == "DOLLAR"){
      if(availableAmount > company.transaction_fee_value){
          currentFee = company.transaction_fee_value
      }
  } 
  return currentFee       
}

/**
 * Get user by email.
 * @param {string} email - _id of staff
 * @return {object} type - document retrieved from DB
 */
 const getUserByEmail = async (email) => {
  var user = await UserModel.findOne({ "email": new RegExp("^" + email.toLowerCase() + "$", "i") });
  return user;
 }
 
/**
 * Create pay period.
 * @param {object} companyId  - _id of company
 * @param {string} employeeId - _id of staff
 * @param {string} paycycle - current pay period of company
 * @return {object}
 */
 const addOrUpdatePayPeriod = async (companyId, staffId, paycycle) => {
  let payPeriod = await PayPeriodModel.findOne({company_id: companyId, paycycle_code: paycycle.payCycleCode})
  if(payPeriod == null){
    let schedule = await addUpdateSchedule(companyId, paycycle)
    payPeriod = new PayPeriodModel({
        ...schedule,
        company_id: companyId,
        paycycle_code: paycycle.payCycleCode,
        start_date: paycycle.currentPayCycleStartDate,
        end_date: paycycle.currentPayCycleEndDate,
        pay_calendar_type: paycycle.payrollFrequency,
    });
    payPeriod = await payPeriod.save()
  }
  let payCalculate = await PayCalculateModel.findOne({pay_period_id: payPeriod._id, staff_id: staffId})
  if(payCalculate == null){
    payCalculate = new PayCalculateModel({
        pay_period_id: payPeriod._id,
        staff_id: staffId
    });
    await payCalculate.save()
  }
}

/**
 * Create/update schedule.
 * @param {object} companyId  - _id of company
 * @param {string} paycycle - schedule of company
 * @return {object}
 */
async function addUpdateSchedule(companyId, paycycle){
  let company = await CompanyModel.findOne({_id: companyId})
  let system = await SystemModel.findOne({_id: company.system_id})
  let scheduleParams = {}
  if(system != null){
    switch(system.code) {
      case "XERO":
      case "RECKON":  
        let schedule = await XeroPayScheduleModel.findOne({company_id: companyId, PayrollCalendarID: paycycle.payCycleCode})
        if(schedule == null){
          schedule = new XeroPayScheduleModel({
                  company_id: companyId,
                  PayrollCalendarID: paycycle.payCycleCode,
                  Name: paycycle.payCycleName,
                  CalendarType: paycycle.payrollFrequency,
                  StartDateTimestamp: new Date(paycycle.currentPayCycleStartDate).getTime()
                })
          schedule =  await schedule.save()
        }
        scheduleParams = { xero_pay_calendar_id: schedule._id }
        break;

      case "KEYPAY":
        let keypaySchedule = await KeypayPayScheduleModel.findOne({company_id: companyId, payScheduleId: paycycle.payCycleCode})
        if(keypaySchedule == null){
          keypaySchedule = new KeypayPayScheduleModel({
                company_id: companyId,
                payScheduleId: paycycle.payCycleCode,
                name: paycycle.payCycleName,
                frequency: paycycle.payrollFrequency,
                lastPayRun: paycycle.currentPayCycleEndDate
              })
          keypaySchedule =  await keypaySchedule.save()
        }
        scheduleParams = { keypay_pay_schedule_id: keypaySchedule._id }
        break;

      case "DEPUTY":
        let deputySchedule = await DeputyPayScheduleModel.findOne({company_id: companyId, cycle_system_id: paycycle.payCycleCode})
        if(deputySchedule == null){
          deputySchedule = new DeputyPayScheduleModel({
                company_id: companyId,
                cycle_system_id: paycycle.payCycleCode,
                name: paycycle.payCycleName,
                frequency: paycycle.payrollFrequency,
                start_date: paycycle.currentPayCycleStartDate
              })
          deputySchedule =  await deputySchedule.save()
        }
        scheduleParams = { pay_period_origination_id: deputySchedule._id }
        break;
    }
  }
  return scheduleParams
}

/**
 * Get Lender of company.
 * @param {object} companyId  - _id of company
 * @return {object}
 */
 const getLender = async (companyId) => {
  let lenderLinks = await LenderLinkCompanyModel.aggregate([
      {
          $match: {
              "company_id": companyId,
              "is_active": true
          }
      },
      {
          $lookup: {
              from: "lenders",
              localField: 'lender_id',
              foreignField: '_id',
              as: 'lender'
          }
      },
      {
          $unwind: "$lender"
      }
  ]);
  return lenderLinks.length > 0 ? lenderLinks[0].lender : null
}

module.exports = {
  addRefreshToken,
  checkStaff,
  getUser, 
  getCompany,
  getRefreshToken,
  mapInfoUser,
  formatUser,
  getStaffById,
  getPayPeriodByPaycycleCode,
  getTotalDeduction,
  calculateFeeFromAmountAvailable,
  getUserByEmail,
  addOrUpdatePayPeriod,
  getLender
};