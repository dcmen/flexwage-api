require('dotenv').config();
const { func, when } = require("joi");
const mongoose = require("mongoose");
const Enum = require('enum');
const TimesheetStatus = new Enum({'PENDING': 0, 'APPROVED': 1, 'ACCEPTED': 2, 'REJECTED': 3, 'REQUESTED': 4, "SUBMITTED": 5});

const StaffModel = require("../models/staff");
const EarningsRate = require("../models/xero/xero_salary_earnings_rate");
const BankAccountModel = require("../models/bank_infor");
const CommonController = require("../controllers/commonController");
const UnregisteredStaffModel = require("../models/keypay/unregistered_staff");
const PayrollCalendarModel = require("../models/xero/xero_payroll_calendar");
const AstuteRestApiService = require("./astuteRestApiService");
const AstuteTimesheetModel = require("../models/astute/astute_new_timesheet");
const PayPeriod = require("../models/pay_period");
const AstuteTimesheetRequestModel = require("../models/astute/astute_timesheet_request");
const PayPeriodService = require("./payPeriodService");
const { ObjectId } = require("mongoose");
const BusinessUnitModel = require("../models/business_unit");

/**
 * Get Staff object of CashD from employeeID of Astute system
 * @param {object} companyId - companyID on CashD
 * @param {object} employeePayrollId - employeeID from Astute system
 * @return {object} - Staff object from CashD
 */
const getStaffByEmployeePayrollId = async (companyId, employeePayrollId) => {
  const staffConditions = {
      "company_id": companyId,
      "system_employee_id": employeePayrollId
  }
  const staffObj = await StaffModel.findOne(staffConditions)
  return staffObj
}

/**
 * Sync payroll calendar 
 * @param {array} payCycles - array of payCycles
 * @return {void}
 */
 const syncPayrollCalendar = async (companyId, payCycles) => {
  for(let i = 0; i < payCycles.length; i++){
    const payCycle = payCycles[i]
    let payCycleObj = await PayrollCalendarModel.findOne({company_id: companyId, PayrollCalendarID: payCycle.PCYID})
    if(payCycleObj == null){
        const payScheduleObj =  new PayrollCalendarModel()
        payScheduleObj.company_id = companyId
        payScheduleObj.PayrollCalendarID = payCycle.PCYID
        payScheduleObj.CalendarType = payCycle.pay_frequency_type
        payScheduleObj.Name = payCycle.name
        payScheduleObj.StartDateTimestamp = new Date(payCycle.start_date).getTime()
        payCycleObj = await payScheduleObj.save()
    } else {
      await PayrollCalendarModel.findOneAndUpdate({"_id": payCycleObj._id}, 
        { $set: {
            CalendarType: payCycle.pay_frequency_type,
            Name: payCycle.name,
            StartDateTimestamp: new Date(payCycle.start_date).getTime()
        }});
    }
    await PayPeriodService.generatePayPeriodByCycle(companyId, payCycleObj._id, new Date(payCycle.start_date).getTime(), payCycle.pay_frequency_type, payCycle.pay_frequency)
  }
}

/**
 * Sync all employees from Astute to CashD
 * @param {object} employees - array of employees
 * @return {void}
 */
const syncEmployeeFromPayrollSystem = async (companyId, employees, payCycles) => {
  for(let i = 0;  i < employees.length; i+=1){
    const employeeTasks = employees.slice(i, i + 1).map(async employee => {
      const staffObj = await getStaffByEmployeePayrollId(companyId, employee.MID)
      if(staffObj != null){
        //Generate address from street, address_locality, region
        let address = ""
        address += employee.address_street != null ? employee.address_street + ", " : ""
        address += employee.address_locality != null ? employee.address_locality + ", " : ""
        address += employee.address_region != null ? employee.address_region : ""

        const isActive = employee.timesheet_enabled == "1"

        //Collect earning rate
        let rates = staffObj.xero_salary_earnings_rates
        if(employee?.pay_rate != null){
          const rate  = new EarningsRate()
          rate.name = employee.pay_rate_interval
          rate.qty = 1
          rate.rate = employee.pay_rate
          rate.rate_basis = employee.pay_charge_rate
          rate.system_user_id = employee.UID
          rates = await concatEarnRate(rates, rate, isActive)
        }
        

        //Sync Pay Cycle from Astute
        let payCycle = await getPayCycleFromID(payCycles, employee.pay_cycle || "1")
        let payCycleObj = null
        if(payCycle != null){
          payCycleObj = await PayrollCalendarModel.findOne({company_id: companyId, PayrollCalendarID: payCycle.PCYID})
          if(payCycleObj != null){
              await PayPeriodService.assignPayPeriodToEmployee(companyId, staffObj._id, payCycleObj._id)
          }    
        }

        const systemUserIds = await concatSystemUserIds(staffObj.system_user_id, employee.UID, isActive)

        await StaffModel.findOneAndUpdate({"_id": staffObj._id}, 
        { $set: {
                first_name: employee.name_first || staffObj.first_name,
                last_name: employee.name_last || staffObj.last_name,
                fullname: `${employee.name_first || staffObj.first_name} ${employee.name_last || staffObj.last_name}`,
                start_date: employee.employment_start_date || null,
                email: employee.email || null,
                mobile: employee.mobile_country_code != null && employee.mobile_phone != null ? `${employee.mobile_country_code}${employee.mobile_phone}` : null,
                phone: employee.phone_country_code != null && employee.phone_mobile != null ? `${employee.phone_country_code}${employee.phone_mobile}` : null,
                address: address,
                xero_salary_earnings_rates: rates,
                xero_pay_calendar_id: payCycleObj?._id || null,
                system_payroll_calendar_id: payCycleObj?.PayrollCalendarID || null,
                system_user_id: systemUserIds,
                paycondition_aid: employee.paycondition_AID
        }});

        //Update bank info
        const bankIds = Array()
        if(employee.account_number != null && employee.account_number.length > 0 && employee.account_bsb != null && employee.account_bsb.length > 0){
          let accountName = employee.account_name
          if(!accountName){
            accountName = "Account #1"
          }
          bankIds.push(await addBankFromAstute(staffObj, accountName, employee.account_number, employee.account_bsb))
        }
        if(employee.secondary_account_number != null && employee.secondary_account_number.length > 0 && employee.secondary_account_bsb != null && employee.secondary_account_bsb.length > 0){
          let accountName = employee.secondary_account_name
          if(!accountName){
            accountName = "Account #2"
          }
          bankIds.push(await addBankFromAstute(staffObj, accountName, employee.secondary_account_number, employee.secondary_account_bsb))
        }
        if(employee.tertiary_account_number != null && employee.tertiary_account_number.length > 0 && employee.tertiary_account_bsb != null && employee.tertiary_account_bsb.length > 0){
          let accountName = employee.tertiary_account_name
          if(!accountName){
            accountName = "Account #3"
          }
          bankIds.push(await addBankFromAstute(staffObj, accountName, employee.tertiary_account_number, employee.tertiary_account_bsb))
        }
        if(bankIds.length > 0){
          const deleteBankAccount = BankAccountModel.deleteMany({staff_id : staffObj._id, is_from_other_system: true, _id: {$nin: bankIds}})
          const updateStaff = StaffModel.findOneAndUpdate({"_id": staffObj._id}, 
                                        { $set: {
                                                is_bank_account_encrypted: true
                                        }});
          await Promise.all([deleteBankAccount, updateStaff])
        }

      } else {
        //Add to db which is used to display on UnRegistered tab
        const employeeCondition = {
            "company_id": companyId,
            "system_employee_id": employee.MID
        }

        const employeeObj = await UnregisteredStaffModel.findOne(employeeCondition)
        const isActive = employee.timesheet_enabled == "1"
        if(employeeObj != null){
            const systemUserIds = await concatSystemUserIds(employeeObj.system_user_id, employee.UID, isActive)
            if(systemUserIds && employee.MID){
              await UnregisteredStaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
              { $set: {
                      first_name: employee.name_first || employeeObj.first_name,
                      last_name: employee.name_last || employeeObj.last_name,
                      fullname: `${employee.name_first || employeeObj.first_name} ${employee.name_last || employeeObj.last_name}`,
                      email: employee.email || null,
                      start_date: employee.employment_start_date || null,
                      mobile: employee.mobile_country_code != null && employee.mobile_phone != null ? employee.mobile_country_code + employee.mobile_phone : null,
                      phone: employee.phone_country_code != null && employee.phone_mobile != null ? employee.phone_country_code + employee.phone_mobile : null,
                      system_user_id: systemUserIds
              }});
            } else {
              //Remove employee if there aren't any jobs are activated
              await UnregisteredStaffModel.findOneAndRemove({"_id": employeeObj._id})
            }
        } else {
          if(isActive  && employee.MID){
            var unregisterStaff = new UnregisteredStaffModel();
            unregisterStaff.company_id = companyId
            unregisterStaff.first_name = employee.name_first
            unregisterStaff.last_name = employee.name_last
            unregisterStaff.email = employee.email || null
            unregisterStaff.system_user_id = employee.UID
            unregisterStaff.system_employee_id = employee.MID
            unregisterStaff.fullname = `${employee.name_first} ${employee.name_last}`
            unregisterStaff.salary_wag = 2
            unregisterStaff.start_date = employee.employment_start_date || null
            await unregisterStaff.save()
          }
        }
      }
    })
    await Promise.all(employeeTasks)
  }
}

/**
 * Get PayCycle object of employeeID from Astute system
 * @param {object} employeePayCycleId - employee Pay Cycle Id
 * @param {object} payCycles - pay Cycle list
 * @return {object} - Staff object from CashD
 */
 const getPayCycleFromID = async (payCycles, employeePayCycleId) => {
  for(let i = 0; i < payCycles.length; i++){
    if(payCycles[i].PCYID == employeePayCycleId) return payCycles[i]
  }
  return null
}

const addBankFromAstute = async (staff, accountName, accountNumber, accountBsb) => {

  const hidenBankNumber = await CommonController.generateBankNumber(accountNumber)
  const encryptionBankNumber = await CommonController.encryption(staff.encryption_key, accountNumber)
  const encryptionbsbNumber = await CommonController.encryption(staff.encryption_key, accountBsb)

  const bankCondition = {
      "staff_id": staff._id,
      "bank_system_id": encryptionBankNumber
  } 

  let bankObj = await BankAccountModel.findOne(bankCondition)

  if(bankObj != null){
      await BankAccountModel.findOneAndUpdate({"_id": bankObj._id}, 
      { $set: {
              bank_account_name: accountName,
              bank_bsb_number_encryption: encryptionbsbNumber,
              bank_account_number: hidenBankNumber,
              bank_account_number_encryption: encryptionBankNumber,
              is_from_other_system: true
      }});
  } else {
      const bankAccount = new BankAccountModel();
      bankAccount.staff_id = staff._id,
      bankAccount.bank_system_id = encryptionBankNumber,
      bankAccount.bank_account_name = accountName,
      bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
      bankAccount.bank_account_number = hidenBankNumber,
      bankAccount.bank_account_number_encryption = encryptionBankNumber,
      bankAccount.is_from_other_system = true      
      bankObj = await bankAccount.save()
  }
  return bankObj._id
}

/**
 * Sync timesheets of registered employees from Astute to CashD
 * @param {object} timesheets - array of employees
 * @return {void}
 */
const syncTimesheetFromPayrollSystem = async (company, timesheets) => {
  for(let i = 0; i < timesheets.length; i+=5) {
    await Promise.all(timesheets.slice(i, i + 5).map(async (timesheet) => {
      let timesheetIds = new Array()
      //status => PD: Pending, C:Submitted, I: Approved
      let status = TimesheetStatus.PENDING.value
      switch(timesheet.status){
        case "PD":
          status = TimesheetStatus.PENDING.value
          break;
        case "C":
          status = TimesheetStatus.SUBMITTED.value
          break;
        case "I":
          status = TimesheetStatus.APPROVED.value
          break;     
      }
      let isAstuteApproved = timesheet.status == "I"
      let shifts = await AstuteRestApiService.getShiftOfTimesheet(company, timesheet.UID, timesheet.TSID)
      for(let j = 0; j < shifts.length; j+=7) {
        await Promise.all(shifts.slice(j, j + 7).map(async (shift) => {
          const timesheetShiftId = shift.date.replace(new RegExp( "-", "g" ), "")
          let timsheetObj = await AstuteTimesheetModel.findOne({company_id: company._id, parentTimesheetId: timesheet.TSID, timesheetId: timesheetShiftId})

          const workDate = new Date(shift.date)
          let workedHours = ((+shift.finish - +shift.start)/60 - +shift.break)/60
          if(timsheetObj == null){
            let timesheetModel = new AstuteTimesheetModel();
            timesheetModel.company_id = company._id;
            timesheetModel.timesheetId = timesheetShiftId;
            timesheetModel.CashDStatus = status;
            timesheetModel.employeeId = shift.UID;
            timesheetModel.date = new Date(shift.date);
            timesheetModel.startTime = workDate.addSeconds(+shift.start);
            timesheetModel.endTime = workDate.addSeconds(+shift.finish);
            timesheetModel.workedHours = workedHours.toFixed(5);
            timesheetModel.breakHours = (+shift.break/60).toFixed(5);

            timesheetModel.parentTimesheetId = timesheet.TSID;
            timesheetModel.parentStartDate = timesheet.date;
            timesheetModel.parentEndDate = timesheet.date_to;
            timsheetObj = await timesheetModel.save()
          } else {
              await AstuteTimesheetModel.findOneAndUpdate({"_id": timsheetObj._id}, 
              { $set: {
                  startTime : workDate.addSeconds(shift.start),
                  endTime : workDate.addSeconds(shift.finish),
                  CashDStatus: status,
                  workedHours: workedHours.toFixed(5),
                  breakHours: (shift.break/60).toFixed(5)
                  }});
          }
          timesheetIds.push(timsheetObj._id)
        }))
      }
      //Remove timesheets which are removed from Astute
      await AstuteTimesheetModel.deleteMany({
          company_id: company._id,
          _id: { $nin: timesheetIds},
          parentTimesheetId: timesheet.TSID
        })
    }))
  }
}

/**
 * Get current pay period of an employee or the whole company
 * @param {objectId} companyId - ID of company on CashD
 * @param {objectId} staffId - ID from employee on CashD
 * @param {bool} isEmployer - true if that staff is employer
 * @return {object} - Current pay period list
 */
const getCurrentPayPeriods = async (companyId, staffId, isEmployer, timeOffset) => {
  let nowUtc = new Date();
  let today = new Date(nowUtc.getTime() + parseInt(timeOffset));
  let staffConditions = {}
  if(!isEmployer){
    //We only query current pay period of one employee if he/she is not employer
    staffConditions = { "pay_calculate.staff_id": staffId }
  }
  today.setUTCHours(0, 0, 0, 0)
  let payPeriods = await PayPeriod.aggregate([
                      {$match: {
                              "company_id": companyId,
                              start_date: { $lte: today},
                              end_date: { $gte: today}
                          }
                      },
                      {$lookup:
                          {
                          from: "pay_calculates",
                          let : {"pay_period_id": "$_id"},
                          pipeline: [
                                          {
                                              "$match": {
                                              "$expr": {
                                                  "$and": [
                                                  {
                                                      "$eq": ["$pay_period_id", "$$pay_period_id"]
                                                  },
                                                  {
                                                      "$ne": ["$xero_pay_calendar_id", null]
                                                  }
                                                  ]
                                              }
                                              }
                                          },
                                          {$lookup:
                                                  {
                                                      from: "staffs",
                                                      "let": { "staff_id": "$staff_id"},
                                                      "pipeline": [
                                                              { "$match": { "$expr": { 
                                                                  "$and": [
                                                                      {
                                                                          "$eq": [ "$_id", "$$staff_id" ]
                                                                      }
                                                                  ]
                                                              } } }
                                                          ],
                                                      as: 'staff'
                                                  }														
                                              },
                                              {$unwind : "$staff"}
                                      ],
                          as: 'pay_calculate'
                          }
                      },
                      {$unwind : "$pay_calculate"},
                      {$match: staffConditions}
                      ]);
  return payPeriods
}

/**
 * Get timesheet list with the condition
 * @param {object} conditions - filter
 * @return {object} - timesheet list
 */
const getTimesheetsFromCondition = async (conditions) => {
  const timesheets = await AstuteTimesheetModel.aggregate([
    {$match : conditions},
    {$lookup:
    {
        from: "staffs",
        let : {
            "employeeId": "$employeeId",
            "company_id": "$company_id"
          },
        pipeline: [
                        { "$addFields": {
                            "system_user_id": {
                              "$cond": {
                                "if": {
                                  "$ne": [ { "$type": "$system_user_id" }, "string" ]
                                },
                                "then": "",
                                "else": "$system_user_id"
                              }
                            }
                          }
                        },
                        {
                          "$match": {
                            "$expr": {
                              "$and": [
                                { $in : ["$$employeeId", { $split : ["$system_user_id",","]}] },
                                {
                                  "$eq": ["$company_id", "$$company_id"]
                                }
                              ]
                            }
                          }
                        }																	
                  ],
        as: 'employee'
    }
    },
    {$unwind : "$employee"},
    {$sort: {'date': -1}}
  ]);
  return timesheets
}

/**
 * Get timesheet list by period
 * @param {String} systemUserId - employeeId of system
 * @param {String} startDate - start date
 * @param {String} endDate - end date
 * @return {object} - timesheet list
 */
 const getTimesheetsByPeriod = async (systemUserId, startDate, endDate) => {
  let conditions = {
    $expr: { $in: ["$employeeId", { "$split": [ systemUserId, ","] } ] },
    startTime: { $gte: startDate, $lte: endDate}
  }
  const timesheets = await AstuteTimesheetModel.find(conditions);
  return timesheets
}

/**
 * Get timesheet request list with the condition
 * @param {object} timesheetIds - filter
 * @return {object} - timesheet request list
 */
 const getTimesheetRequestsFromTimesheetIds = async (timesheetIds) => {
  let timesheetRequests = await AstuteTimesheetRequestModel.aggregate([
    {$match : {timesheet_id: {$in : timesheetIds}}},
    {$lookup:
    {
        from: "astute_new_timesheets",
        localField: 'timesheet_id',
        foreignField: '_id',
        as: 'timesheet'
    }
    },
    {$unwind : "$timesheet"},
    {$lookup:
        {
            from: "staffs",
            localField: 'staff_id',
            foreignField: '_id',
            as: 'employee'
        }
    },
    {$unwind : "$employee"},
    {$sort: {'created_date': -1}}
  ]);
  return timesheetRequests
}

/**
 * Get timesheet request list with the condition
 * @param {object} timesheetIds - filter
 * @return {object} - timesheet request list
 */
 const getTimesheetRequestsFromIds = async (ids) => {
  let timesheetRequests = await AstuteTimesheetRequestModel.aggregate([
    {$match : {_id: {$in : ids}}},
    {$lookup:
    {
        from: "astute_new_timesheets",
        localField: 'timesheet_id',
        foreignField: '_id',
        as: 'timesheet'
    }
    },
    {$unwind : "$timesheet"},
    {$lookup:
        {
            from: "staffs",
            localField: 'staff_id',
            foreignField: '_id',
            as: 'employee'
        }
    },
    {$unwind : "$employee"},
    {$sort: {'created_date': -1}}
  ]);
  return timesheetRequests
}

/**
 * Get timesheet by ID
 * @param {object} timesheetId - ID of timesheet
 * @return {object} - timesheet object
 */
 const getTimesheetByID = async (timesheetId) => {
  let timesheet = await AstuteTimesheetModel.findOne({"_id": timesheetId});
  return timesheet
}

/**
 * Get timesheet request by timesheet & staff ID
 * @param {object} staffId - ID of staff
 * @param {object} timesheetId - ID of timesheet
 * @return {object} - timesheet request object
 */
 const getTimesheetRequest = async (staffId, timesheetId) => {
  let request = await AstuteTimesheetRequestModel.findOne({ "staff_id" : staffId, "timesheet_id" : timesheetId });
  return request
}

/**
 * Update status of timesheet
 * @param {object} timesheetId - ID of timesheet
 * @param {object} status - new status of timesheet
 */
 const updateTimesheetStatus = async (timesheetId, status) => {
  await AstuteTimesheetModel.findOneAndUpdate({"_id": timesheetId}, 
  { $set: {
      CashDStatus: status
  }});
}

/**
 * Create new timesheet request
 * @param {object} staffId - ID of staff
 * @param {object} timesheetId - ID of timesheet
 * @return {object} - timesheet request object
 */
 const createTimesheetRequest = async (staffId, timesheetId) => {
  const newRequestModel = new AstuteTimesheetRequestModel()
  newRequestModel.staff_id = staffId;
  newRequestModel.timesheet_id = timesheetId;
  newRequestModel.status = TimesheetStatus.PENDING.key;
  newRequestModel.created_date = new Date();
  return await newRequestModel.save()
}

/**
 * Update status of timesheet request
 * @param {object} requestId - ID of request
 * @param {object} status - new status of request
 */
 const updateTimesheetRequestStatus = async (requestId, status) => {
  await AstuteTimesheetRequestModel.findOneAndUpdate({"_id": requestId}, 
        { $set: {
          status: status
        }});
}

/**
 * Update status of timesheet request by timesheetID
 * @param {object} timesheetId - ID of timesheet
 * @param {object} status - new status of request
 */
 const updateTimesheetRequestStatusByTimesheetID = async (timesheetId, status) => {
  await AstuteTimesheetRequestModel.findOneAndUpdate({"timesheet_id": timesheetId}, 
          { $set: {
              status: status
          }});
}

async function concatSystemUserIds(dbUserIds, newUserId, isActive){
  let ids = Array()
  let position = -1
  if(dbUserIds){
    ids = dbUserIds.split(",")
    position = ids.indexOf(newUserId);
  }
  if(isActive){
    if(position == -1){
      ids.push(newUserId)
    }
  } else {
    if(position > -1){
      ids.splice(position, 1)
    }
  }
  return ids.toString()
}

async function concatEarnRate(dbRates, newRate, isActive){
  let position = -1
  if(dbRates != null && dbRates.length > 0){
    position = dbRates.findIndex(x => x.system_user_id == newRate.system_user_id);
  } else {
    dbRates = Array()
  }
  if(isActive){
    if(position == -1){
      dbRates.push(newRate)
    } else {
      //Update rate to one new
      dbRates[position] = newRate
    }
  } else {
    if(position > -1){
      dbRates.splice(position, 1)
    }
  } 
  return dbRates
}

async function isHudsonCompany(companyId){
  return (process.env.TYPE.toLowerCase() == "dev" && companyId == "6304730a3d2dcc2f974319a1")
              || (process.env.TYPE.toLowerCase() == "test" && companyId == "630446724fc9d238548417e3")
              || (process.env.TYPE.toLowerCase() == "prod" && companyId == "630819f0309856166b274964")
}

async function isFlexHiveCompany(companyId, businessUnit){
  return isHudsonCompany(companyId) && (businessUnit != null && businessUnit.toLowerCase() === "Flexhive".toLowerCase())
}

async function getFlexHiveToken(){
  let flexHiveToken = null
  switch(process.env.TYPE.toLowerCase()){
    case "dev" : flexHiveToken = "Y2FzaGQuaHVkc29uLmFzdHV0ZXBheXJvbGwuaW86RFdidmpBMkNUYUdiVjdmbVVobjV3VTV0OFpWOWpGdVEK"; break;
    case "test" : flexHiveToken = "Y2FzaGQuaHVkc29uLmFzdHV0ZXBheXJvbGwuaW86RFdidmpBMkNUYUdiVjdmbVVobjV3VTV0OFpWOWpGdVEK"; break;
    case "prod" : flexHiveToken = "Y2FzaGQuaHVkc29uLmFzdHV0ZXBheXJvbGwuaW86RFdidmpBMkNUYUdiVjdmbVVobjV3VTV0OFpWOWpGdVEK"; break;
  }
  return flexHiveToken
}

Date.prototype.addSeconds = function (num) {
  var value = this.valueOf();
  value += 1000 * num;
  return new Date(value);
}

async function getLatestWithdrawalFeeOfHudson(company, businessUnitId){
  if(isHudsonCompany(company._id) && businessUnitId != null){
      let business = await BusinessUnitModel.findOne({_id: businessUnitId})
      if(business != null && business.fee_type == "FREE"){
        return 0
      }
  } 
  return company.transaction_fee_value
}

module.exports = {
  syncPayrollCalendar,
  syncEmployeeFromPayrollSystem,
  getStaffByEmployeePayrollId,
  syncTimesheetFromPayrollSystem,
  getCurrentPayPeriods,
  getTimesheetsFromCondition,
  getTimesheetsByPeriod,
  getTimesheetRequestsFromIds,
  getTimesheetRequestsFromTimesheetIds,
  getTimesheetByID,
  getTimesheetRequest,
  createTimesheetRequest,
  updateTimesheetStatus,
  updateTimesheetRequestStatus,
  updateTimesheetRequestStatusByTimesheetID,
  isHudsonCompany,
  isFlexHiveCompany,
  getFlexHiveToken,
  getLatestWithdrawalFeeOfHudson
};