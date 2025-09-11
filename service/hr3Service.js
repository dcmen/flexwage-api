const { func } = require("joi");
const mongoose = require("mongoose");
const Enum = require('enum');

const StaffModel = require("../models/staff");
const EarningsRate = require("../models/xero/xero_salary_earnings_rate");
const BankAccountModel = require("../models/bank_infor");
const CommonController = require("../controllers/commonController");
const UnregisteredStaffModel = require("../models/keypay/unregistered_staff");
const PayrollCalendarModel = require("../models/xero/xero_payroll_calendar");
const PayPeriod = require("../models/pay_period");
const PayPeriodService = require("./payPeriodService");
const HR3ApiService = require("./payrollsystems/hr3ApiService");

/**
 * Sync employee from HR to CashD
 * @param {object} hr3ApiService - hr3ApiService install
 * @param {object} company - company info
 * @param {object} baseEmployee - the base data of employee
 * @return {void}
 */
const syncEmployeeFromPayrollSystem = async (hr3ApiService, employmentConditions, company, baseEmployee) => {
  const employee = await hr3ApiService.getEmployeeDetail(company, baseEmployee.Employee_Details_Id)
  if(employee != null && employee.Employment_status == "Full Time"){//Only allow to sync Full-Time employee on HR3
    const staffObj = await StaffModel.findOne({company_id: company._id, system_employee_id: employee.Employee_details_id})
    let address = "", phone = ""
    const contact = await hr3ApiService.getEmployeeContact(company, baseEmployee.Employee_Details_Id)
    if(contact != null){
      if(contact?.ContactAddresses?.length > 0){
        address += contact?.ContactAddresses[0]?.Address?.Address_1 != null ? contact?.ContactAddresses[0]?.Address?.Address_1 + ", " : ""
        address += contact?.ContactAddresses[0]?.Address?.PostCodeInfo?.Suburb != null ? contact?.ContactAddresses[0]?.Address?.PostCodeInfo?.Suburb + ", " : ""
        address += contact?.ContactAddresses[0]?.Address?.PostCodeInfo?.Postcode != null ? contact?.ContactAddresses[0]?.Address?.PostCodeInfo?.Postcode : ""
      }
      if(contact?.ContactPhones?.length > 0){
        phone = contact?.ContactPhones[0]?.PhoneNumber?.Phone_Number
      }
    } 
      
    if(staffObj != null){
      const isActive = employee.Employee_suspend == "F"
  
      //Collect earning rate
      let rates = new Array()
      if(employee?.Stdrate){
        const rate  = new EarningsRate()
        rate.name = ""
        rate.qty = 1
        rate.rate = employee.Stdrate
        rate.system_user_id = employee.Employee_details_id
        rates.push(rate)
      }

      //Get # working hours of day/week
      let hoursPerDay = 8, hoursPerWeek = 40 //these values are default if we cannot get it from payroll system
      let workingDaysOfWeek = [1, 1, 1, 1, 1, 0, 0] // default that the employee will work from monday to friday
      if(employmentConditions && employee?.empcond_header_id){
        for(let i = 0; i < employmentConditions.length; i++){
          if(employmentConditions[i]?.Empcond_Header_Id == employee?.empcond_header_id){
            const employmentCondition = employmentConditions[i]
            hoursPerDay = employmentCondition?.Workhrs
            hoursPerWeek = employmentCondition?.Hrsperweek
            workingDaysOfWeek.fill(0)
            for(let j = 0; j < employmentCondition?.Daysperweek; j++){
              if(j < workingDaysOfWeek.length){
                workingDaysOfWeek[j] = 1
              }
            }
            break
          }
        }
      }

      await StaffModel.findOneAndUpdate({"_id": staffObj._id}, 
      { $set: {
              first_name: employee.Firstname,
              last_name: employee.Surname,
              fullname: `${employee.Firstname} ${employee.Surname}`,
              start_date: employee.Hireddate || null,
              email: employee.Email || null,
              mobile: phone,
              phone: phone,
              address: address,
              xero_salary_earnings_rates: rates,
              system_user_id: employee.Employee_details_id,
              salary_wag: 1,
              deputy_payroll_id: employee.Empno,
              working_days_of_week: workingDaysOfWeek,
              hours_per_day: hoursPerDay,
              hours_per_week: hoursPerWeek
      }});
  
      //Update bank accounts
      const banks = await hr3ApiService.getBanks(company, employee.Employee_details_id)
      const bankIds = Array()
      if(banks?.length > 0){
        for(let i = 0; i < banks.length; i++){
          const bank = banks[i]
          if(bank.Acctno != null && bank.Acctno != "string"){
            bankIds.push(await addBankFromHR3(staffObj, bank.Employee_Banking_Id, bank.Acctname, bank.Acctno, bank.BsbInfo?.Bsb || ""))
          }
        }
      }
      const deleteBankAccount = BankAccountModel.deleteMany({staff_id : staffObj._id, is_from_other_system: true, _id: {$nin: bankIds}})
      const updateStaff = StaffModel.findOneAndUpdate({"_id": staffObj._id}, 
                                    { $set: {
                                            is_bank_account_encrypted: true
                                    }});
      await Promise.all([deleteBankAccount, updateStaff])
    } else {
      //Add to db which is used to display on UnRegistered tab
      const employeeCondition = {
          "company_id": company._id,
          "system_employee_id": employee.Employee_details_id
      }
  
      const employeeObj = await UnregisteredStaffModel.findOne(employeeCondition)
      const isActive = employee.Employee_suspend == "F"
      if(employeeObj != null){
          if(isActive){
            await UnregisteredStaffModel.findOneAndUpdate({"_id": employeeObj._id}, 
            { $set: {
                    first_name: employee.Firstname,
                    last_name: employee.Surname,
                    fullname: `${employee.Firstname} ${employee.Surname}`,
                    email: employee.Email || null,
                    start_date: employee.Hireddate || null,
                    mobile: phone,
                    system_user_id: employee.Employee_details_id,
                    system_employee_id: employee.Employee_details_id
            }});
          } else {
            //Remove employee if there aren't any jobs are activated
            await UnregisteredStaffModel.findOneAndRemove({"_id": employeeObj._id})
          }
      } else {
        if(isActive){
          const unregisterStaff = new UnregisteredStaffModel();
          unregisterStaff.company_id = company._id
          unregisterStaff.first_name = employee.Firstname
          unregisterStaff.last_name = employee.Surname
          unregisterStaff.email = employee.Email || null
          unregisterStaff.system_user_id = employee.Employee_details_id
          unregisterStaff.system_employee_id = employee.Employee_details_id
          unregisterStaff.fullname = `${employee.Firstname} ${employee.Surname}`
          unregisterStaff.salary_wag = 1
          unregisterStaff.start_date = employee.Hireddate || null
          unregisterStaff.mobile = phone
          await unregisterStaff.save()
        }
      }
    }
  }
}

/**
 * Add bank account from HR3 to CashD
 * @param {object} employeePayCycleId - employee Pay Cycle Id
 * @param {object} payCycles - pay Cycle list
 * @return {object} - Staff object from CashD
 */

const addBankFromHR3 = async (staff, bankSystemId, accountName, accountNumber, accountBsb) => {

  const hidenBankNumber = await CommonController.generateBankNumber(accountNumber)
  const encryptionBankNumber = await CommonController.encryption(staff.encryption_key, accountNumber)
  const encryptionbsbNumber = await CommonController.encryption(staff.encryption_key, accountBsb)

  const bankCondition = {
      "staff_id": staff._id,
      "bank_system_id": bankSystemId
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
      bankAccount.bank_system_id = bankSystemId,
      bankAccount.bank_account_name = accountName,
      bankAccount.bank_bsb_number_encryption = encryptionbsbNumber,
      bankAccount.bank_account_number = hidenBankNumber,
      bankAccount.bank_account_number_encryption = encryptionBankNumber,
      bankAccount.is_from_other_system = true      
      bankObj = await bankAccount.save()
  }
  return bankObj._id
}


Date.prototype.addSeconds = function (num) {
  var value = this.valueOf();
  value += 1000 * num;
  return new Date(value);
}

module.exports = {
  syncEmployeeFromPayrollSystem
};