require('dotenv').config();
const mongoose = require("mongoose");
const RequestExternalApiService = require('./requestExternalApiService.js');
const payPeriodService = require('../service/payPeriodService.js');

const MAX_UID_LIMIT_TIMESHEET = 10
const CURRENT_ENV = process.env.TYPE.toLowerCase();
const PROD_ENDPOINT_URL = "https://go.hronline.world"
const TEST_ENDPOINT_URL = "https://workflows.dev.hronline.world"
const TOKEN = "Y2FzaGQuaHVkc29uLmFzdHV0ZXBheXJvbGwuaW86RFdidmpBMkNUYUdiVjdmbVVobjV3VTV0OFpWOWpGdVEK";
const GET_USERS_URL = "/webhook/0213deaa-d878-4def-a5c5-e15bd1442870";
const GET_PAY_CYCLES_URL = "/webhook/d5bcbb2e-fc68-4d1f-bd6a-62caa00b095d";
const GET_TIMESHEETS_URL = "/webhook/0213deaa-d878-4def-a5c5-e15bd1442872";
const GET_SHIFT_URL = "/webhook/d794057e-60fd-424e-8627-148ca37d750b";
const SEND_CONSENT_TC = "/webhook/4b68f8f6-5731-4994-8278-33dd340473a0";

function endpointURL(path){
  return `${CURRENT_ENV === "prod" ? PROD_ENDPOINT_URL : TEST_ENDPOINT_URL}${path}`
}

function requiredBody(company){
  return {
    "api_key" : company.system_company_id,
    "api_username" : company.system_api_username,
    "api_password" : company.system_api_password
  }
}

/**
 * Get all employees of company from Astute system
 * @param {object} company  - company object which need to get employee list
 * @param {object} query  - condition to filter the data
 * @return {object}
 */
const getEmployeeList = async (company, registeredEmployees, isHudsonCompany) => {
  const headers = {
    "Authorization" : `Basic ${TOKEN}`
  }
  let employees = Array()
  for(let i = 0; i < registeredEmployees.length; i+=5) {
    await Promise.all(registeredEmployees.slice(i, i + 5).map(async (registeredEmployee) => {
        const body = {
          ...requiredBody(company),
          "MID" : registeredEmployee.system_employee_id
        }
        try {
          const resEmployees = await RequestExternalApiService.getInstance().post(endpointURL(GET_USERS_URL), headers, body)
          employees = employees.concat(resEmployees)
        } catch(error){
          console.log(`[Astute][Company: ${company.company_name}][EmployeeId: ${registeredEmployee.system_employee_id}][Get Users API] - Request failed. Message: ${ error.message }`)
        }
    }))
  }
  return employees;
}

/**
 * Get Pay Cycle of company from Astute system
 * @param {object} company  - company object which need to get Pay Cycle list
 * @param {object} query  - condition to filter the data
 * @return {object}
 */
 const getPayCycleList = async (company) => {
  const headers = {
    "Authorization" : `Basic ${TOKEN}`
  }
  let data = Array()
  try {
    data = await RequestExternalApiService.getInstance().post(endpointURL(GET_PAY_CYCLES_URL), headers, requiredBody(company))
  } catch(error){
    console.log(`[Astute][Company: ${company.company_name}][Get PayCycle API] - Request failed. Message: ${ error.message }`)
  }
  return data;
}

/**
 * Get Timesheet list of company from Astute system
 * @param {object} company  - company object which need to get Timesheet list
 * @param {object} staffs  - employees list of company
 * @return {object}
 */
 const getTimesheetList = async (company) => {
  const headers = {
    "Authorization" : `Basic ${TOKEN}`
  }
  let timesheets = Array()
  let currentPayPeriods = await payPeriodService.getCurrentPayPeriodsByCompanyId(company._id)
  if(currentPayPeriods.length > 0){
    //continue to get last pay periods from the current periods
    const lastPayPeriods = await payPeriodService.getLastPayPeriodsByCurrentPeriods(currentPayPeriods)
    if(lastPayPeriods.length > 0){
        currentPayPeriods = currentPayPeriods.concat(lastPayPeriods)
    }
  }
  for(let i = 0; i < currentPayPeriods.length; i++){
    const payCalculates = currentPayPeriods[i].pay_calculates
    if(payCalculates.length > 0){
      let UIDs = Array()
      for(let k = 0; k < payCalculates.length; k++) {
        const ids = payCalculates[k].staff.system_user_id.split(",")
        UIDs = UIDs.concat(ids)
      }
      for(let j = 0; j < UIDs.length; j += MAX_UID_LIMIT_TIMESHEET) {
        const subUIDs = UIDs.slice(j, j + MAX_UID_LIMIT_TIMESHEET)
        const body = {
          ...requiredBody(company),
          "UID" : subUIDs.join(','),
          "date": currentPayPeriods[i].start_date.toISOString().slice(0,10)
        }
        try {
          const resTimesheets = await RequestExternalApiService.getInstance().post(endpointURL(GET_TIMESHEETS_URL), headers, body)
          timesheets = timesheets.concat(resTimesheets)
        } catch(error){
          console.log(`[Astute][Company: ${company.company_name}][EmployeeId: ${ subUIDs.join(',') }][Get Timesheets API] - Request failed. Message: ${ error.message }`)
        }
      }
    }
  }
  return timesheets;
}

/**
 * Get shift list of timesheet from Astute system
 * @param {object} company  - company object which need to get Timesheet list
 * @param {object} systemTimesheetID  - timesheetID which need to get shift list
 * @return {object}
 */
 const getShiftOfTimesheet = async (company, systemEmployeeId, systemTimesheetID) => {
  const headers = {
    "Authorization" : `Basic ${TOKEN}`
  }
  const body = {
    ...requiredBody(company),
    "UID" : systemEmployeeId,
    "TSID": systemTimesheetID
  }
  let data = Array()
  try {
    data = await RequestExternalApiService.getInstance().post(endpointURL(GET_SHIFT_URL), headers, body)
  } catch(error){
    console.log(`[Astute][Company: ${company.company_name}][Get Shift of Timesheet API] - Request failed. Message: ${ error.message }`)
  }
  return data;
}

function unescapeHTML(escapedHTML) {
  return escapedHTML.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
}

async function consentTC(token, payrollEmployeeId, consentDate, consented) {
  const headers = {
    "Authorization" : `Basic ${token}`
  }
  const body = {
    "MID" : payrollEmployeeId,
    "consented": consented,
    "consentDateTime": consentDate
  }
  let data = null
  try {
    data = await RequestExternalApiService.getInstance().post(endpointURL(SEND_CONSENT_TC), headers, body)
  } catch(error){
    console.log(`[Astute][FlexHive][EmployeeId: ${payrollEmployeeId}][Consent API] - Request failed. Message: ${ error.message }`)
    throw error
  }
  return data;
}

module.exports = {
  getEmployeeList,
  getPayCycleList,
  getTimesheetList,
  getShiftOfTimesheet,
  consentTC
};