require('dotenv').config();
const HR3_URL = process.env.HR3_API_URL;
const REQUEST_USER_AUTHORISED = "/api/v1-0/RequestUserAuthorised";
const REQUEST_SESSION_TOKEN = "/api/v1-0/RequestSessionToken";
const REQUEST_EMPLOYEE_LIST = "/api/v1-0/Employee";
const REQUEST_EMPLOYEE_DETAIL = "/api/v1-0/employee/";
const REQUEST_EMPLOYMENT_CONDITION = "/api/v1-0/employmentcondition/companycode/";

const mongoose = require("mongoose");
const dateFormat = require('dateformat');
const ApiError = require('../../utilities/ApiError.js');
const RequestExternalApiService = require('../requestExternalApiService.js');
const md5 = require("md5");

/**
 * Methods this class provides:
 * - getHR3AccessToken
 * - getEmployeeList
 * - getEmployeeDetail
 * - getEmploymentCondition
 * - getBanks
 * */
 class HR3ApiService {
  #headers;

  /**
   * Initialize header after got access token
   * @return {void}
   */
  async initializeHeaders(accessToken) {
    this.#headers = {
                      "Content-Type": "application/json",
                      "cmkey": accessToken
                  }
  }

  /**
   * Get access token
   * @param {object} company  - company object
   * @return {object}
   */
  async getHR3AccessToken(company) {
    let url = HR3_URL + REQUEST_USER_AUTHORISED
    const headers = {
      cmkey: company.system_company_id,
      username: company.system_api_username
    }
    try {
      let data = await RequestExternalApiService.getInstance().get(url, headers)
      if(data?.length > 0){
        url = HR3_URL + REQUEST_SESSION_TOKEN
        headers["nonce"] = data
        headers["password"] = md5(`${data}${company.system_api_password}${company.system_company_id}`)
        let accessToken = await RequestExternalApiService.getInstance().get(url, headers)
        if(accessToken?.length > 0){
          return accessToken
        }
      }
      console.log(`[HR3][${company.company_name}][Get Access Token API] - Request failed.`)
      throw new ApiError("Cannot get access token from HR3", 401,  "NO_ACCESS_TOKEN") 
    } catch(error){
        console.log(`[HR3][${company.company_name}][Get Access Token API] - Request failed.`)
        throw error
    }
  }

  /**
   * Get all employees of company from HR3 system
   * @param {object} company  - company object which need to get employee list
   * @param {object} pageNumber  - page position
   * @param {object} pageSize  - number of items per page
   * @return {object}
   */
  async getEmployeeList (company, pageNumber, pageSize) {
    const url = HR3_URL + REQUEST_EMPLOYEE_LIST + `?companyCode=${company.short_code}&pageNumber=${pageNumber}&pageSize=${pageSize}`
    let data = null
    try {
      data = await RequestExternalApiService.getInstance().get(url, this.#headers)
    } catch(error){
      console.log(`[HR3][${company.company_name}][Get Employees API] - Request failed.`)
    }
    return data;
  }

  /**
   * Get employee detail from HR3
   * @param {object} hr3EmployeeId  - EmployeeID from HR3 system
   * @return {object}
   */
  async getEmployeeDetail (company, hr3EmployeeId) {
    const url = HR3_URL + REQUEST_EMPLOYEE_DETAIL + hr3EmployeeId
    let data = null
    try {
      data = await RequestExternalApiService.getInstance().get(url, this.#headers)
    } catch(error){
      console.log(`[HR3][${company.company_name}][Get Employee Detail(ID = ${hr3EmployeeId}) API] - Request failed.`)
    }
    return data;
  }  

  /**
   * Get employment conditions from HR3 as the number of working hours per day, the number of working days per week...
   * @param {object} hr3EmployeeId  - EmployeeID from HR3 system
   * @return {object}
   */
   async getEmploymentCondition (company) {
    const url = HR3_URL + REQUEST_EMPLOYMENT_CONDITION + company.short_code
    let data = null
    try {
      data = await RequestExternalApiService.getInstance().get(url, this.#headers)
    } catch(error){
      console.log(`[HR3][${company.company_name}][Get Employment Conditions API] - Request failed.`)
    }
    return data;
  }  

  /**
   * Get banks of employee from Astute system
   * @param {object} hr3EmployeeId  - EmployeeID from HR3 system
   * @return {object}
   */
  async getBanks (company, hr3EmployeeId) {
    const url = HR3_URL + REQUEST_EMPLOYEE_DETAIL + hr3EmployeeId + "/banking"
    let data = null
    try {
      data = await RequestExternalApiService.getInstance().get(url, this.#headers)
    } catch(error){
      console.log(`[HR3][${company.company_name}][EmployeeId: ${hr3EmployeeId}][Get Banks of employee API] - Request failed.`)
    }
    return data;
  }
  
  /**
   * Get address of employee from Astute system
   * @param {object} hr3EmployeeId  - EmployeeID from HR3 system
   * @return {object}
   */
  async getEmployeeContact (company, hr3EmployeeId) {
    const url = HR3_URL + REQUEST_EMPLOYEE_DETAIL + hr3EmployeeId + "/contact"
    let data = null
    try {
      data = await RequestExternalApiService.getInstance().get(url, this.#headers)
    } catch(error){
      console.log(`[HR3][${company.company_name}][EmployeeId: ${hr3EmployeeId}][Get Contacts of employee API] - Request failed.`)
    }
    return data;
  }
}  

module.exports = HR3ApiService;