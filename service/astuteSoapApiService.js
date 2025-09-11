const { func } = require("joi");
const mongoose = require("mongoose");

const soapRequest = require('easy-soap-request');
const xml2js = require('xml2js');
const dateFormat = require('dateformat');
const RequestExternalApiService = require('./requestExternalApiService.js');
const astuteWsdlUrl = 'https://api.astutepayroll.com/webservice/';

/**
 * Get all employees of company from Astute system
 * @param {object} company  - company object which need to get employee list
 * @param {object} query  - condition to filter the data
 * @return {object}
 */
const getEmployeeList = async (company, registeredEmployees, isHudsonCompany) => {
  let employeeList = null
  const headers = {
      'Content-Type': 'text/xml;charset=UTF-8',
      SOAPAction: 'urn:UserQuery#UserQuery',
  };
  let queryConditions = ""
  if(registeredEmployees){
      for(let i = 0; i < registeredEmployees.length; i++){
          const systemEmployeeId = registeredEmployees[i].system_employee_id
          if(systemEmployeeId){
            if(queryConditions.length == 0){
              queryConditions = "MID=" + systemEmployeeId
            } else {
              queryConditions = queryConditions + " OR MID=" + systemEmployeeId
            }
          }
      }
      if(queryConditions.length == 0){
        return Array()
      }
  }
  const input = `<soapenv:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="urn:UserQuery">
                  <soapenv:Header/>
                  <soapenv:Body>
                  <urn:UserQuery soapenv:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
                      <parms_in xsi:type="urn:userGet" xmlns:urn="urn:tsoIntegrator">
                          <api_key xsi:type="xsd:string">${company.system_company_id}</api_key>
                          <api_username xsi:type="xsd:string">${company.system_api_username}</api_username>
                          <api_password xsi:type="xsd:string">${company.system_api_password}</api_password>
                          <query xsi:type="xsd:string">CM_CID=${company.system_cm_cid}${ queryConditions.length > 0 ? " AND (" + queryConditions + ")" : ""}${ isHudsonCompany ?  " AND (creationTimeGMT>'2022-08-31 14:00:00' or lastupdated > '2022-09-05 07:49:31') AND job_custom_field_3 = '6' and pay_type = 'PAYG'" : ""}</query>
                      </parms_in>
                  </urn:UserQuery>
                  </soapenv:Body>
              </soapenv:Envelope>`;
  

  let dataResponse = null
  try {
    dataResponse = await soapRequest({ url: astuteWsdlUrl, headers: headers, xml: input, timeout: 30000 })
  } catch (error) {
    console.log(`[Astute][${company.company_name}][UserQuery API] - Request failed.`)
  }
  if(dataResponse?.response){
    const { body, statusCode } = dataResponse.response;
    if(statusCode == 200){
      employeeList = Array()
      try {
        const parser = new xml2js.Parser({ explicitArray: false });
        const start = body.indexOf("&lt;users&gt;");
        const end = body.indexOf("&lt;/users&gt;");
        if(start != -1){
          let data = body.substr(start, end - start + "&lt;/users&gt;".length)
          data = unescapeHTML(data)
          const result = await new Promise((resolve, reject) => parser.parseString(data, (err, result) => {
                              if (err) reject(err);
                              else resolve(result);
                          }))
          if(result != null && result.users != null){
              if(result.users.user[0] == undefined){
                employeeList.push(result.users.user)
              } else {
                employeeList = result.users.user
              }
          }
        }
      } catch (error) {
        console.log(`[Astute][${company.company_name}][UserQuery API] - Cannot parse the data.`)
      }
    }  
  }
  return employeeList;
}

/**
 * Get Pay Cycle of company from Astute system
 * @param {object} company  - company object which need to get Pay Cycle list
 * @param {object} query  - condition to filter the data
 * @return {object}
 */
 const getPayCycleList = async (company) => {
  let payCycleList = Array()
  const headers = {
      'Content-Type': 'text/xml;charset=UTF-8',
      SOAPAction: 'urn:PayCycleQuery#PayCycleQuery',
  };
  const input = `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
                  <soap:Body>
                    <PayCycleQueryRequest>
                      <userGet>
                        <api_key xsi:type="xsd:string">${company.system_company_id}</api_key>
                        <api_username xsi:type="xsd:string">${company.system_api_username}</api_username>
                        <api_password xsi:type="xsd:string">${company.system_api_password}</api_password>
                      </userGet>
                    </PayCycleQueryRequest>
                  </soap:Body>
                </soap:Envelope>`;
  
  const dataResponse = await soapRequest({ url: astuteWsdlUrl, headers: headers, xml: input, timeout: 30000 }).catch((error) => {
    console.log(`[Astute][${company.company_name}][PayCycleQuery API] - Request failed.`)
  });
  if(dataResponse?.response){
    const { body, statusCode } = dataResponse.response;
    if(statusCode == 200){
      try{
        const parser = new xml2js.Parser({ explicitArray: false });
        const start = body.indexOf("&lt;users&gt;");
        const end = body.indexOf("&lt;/users&gt;");
        if(start != -1){
          let data = body.substr(start, end - start + "&lt;/users&gt;".length)
          data = unescapeHTML(data)
          const result = await new Promise((resolve, reject) => parser.parseString(data, (err, result) => {
                              if (err) reject(err);
                              else resolve(result);
                          }))
          if(result != null && result.users != null){
              if(result.users.user[0] == undefined){
                payCycleList.push(result.users.user)
              } else {
                payCycleList = result.users.user
              }
          }
        }
      } catch (error) {
        console.log(`[Astute][${company.company_name}][PayCycleQuery API] - Cannot parse the data.`)
      }
    } 
  } 
  return payCycleList;
}

/**
 * Get Timesheet list of company from Astute system
 * @param {object} company  - company object which need to get Timesheet list
 * @param {object} staffs  - employees list of company
 * @return {object}
 */
 const getTimesheetList = async (company, staffs) => {

  let orUserIdConditions = ""
  for(let i =0; i < staffs.length; i++){
    if(staffs[i].system_user_id){
      const ids = staffs[i].system_user_id.split(",")
      for(let j =0; j < ids.length; j++){
        if(orUserIdConditions.length == 0){
          orUserIdConditions = "UID=" + ids[j]
        } else {
          orUserIdConditions = orUserIdConditions + " OR UID=" + ids[j]    
        }
      }
    }
  }
  let timesheetList = Array()
  if(!!orUserIdConditions){
    const today = dateFormat(new Date(), "yyyy-mm-dd")
    const query = "(" + orUserIdConditions + ") AND (date&lt;='" + today + "' AND date_to&gt;='" + today + "')" + " AND CM_CID=" + company.system_cm_cid
    
    const headers = {
        'Content-Type': 'text/xml;charset=UTF-8',
        SOAPAction: 'urn:TimesheetQuery#TimesheetQuery',
    };
    const input = `<soapenv:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="urn:TimesheetQuery">
                      <soapenv:Header/>
                      <soapenv:Body>
                      <urn:TimesheetQuery soapenv:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
                          <parms_in xsi:type="urn:userGet" xmlns:urn="urn:tsoIntegrator">
                              <!--You may enter the following 5 items in any order-->
                              <api_key xsi:type="xsd:string">${company.system_company_id}</api_key>
                              <api_username xsi:type="xsd:string">${company.system_api_username}</api_username>
                              <api_password xsi:type="xsd:string">${company.system_api_password}</api_password>
                              <!--Optional:-->
                              
                              <query xsi:type="xsd:string">` + query + `</query>
                          </parms_in>
                      </urn:TimesheetQuery>
                      </soapenv:Body>
                  </soapenv:Envelope>`;
    
    const dataResponse = await soapRequest({ url: astuteWsdlUrl, headers: headers, xml: input, timeout: 30000 }).catch((error) => {
      console.log(`[Astute][${company.company_name}][TimesheetQuery API] - Request failed.`)
    });
    if(dataResponse?.response){
      const { body, statusCode } = dataResponse.response;
      if(statusCode == 200){
        try{
          const parser = new xml2js.Parser({ explicitArray: false });
          const start = body.indexOf("&lt;users&gt;");
          const end = body.indexOf("&lt;/users&gt;");
          if(start != -1){
            let data = body.substr(start, end - start + "&lt;/users&gt;".length)
            data = unescapeHTML(data)
            const result = await new Promise((resolve, reject) => parser.parseString(data, (err, result) => {
                                if (err) reject(err);
                                else resolve(result);
                            }))
            if(result != null && result.users != null && result.users.user != null){
              if(result.users.user[0] == undefined){
                timesheetList.push(result.users.user)
              } else {
                timesheetList = result.users.user
              }
            }
          }
        } catch (error) {
          console.log(`[Astute][${company.company_name}][TimesheetQuery API] - Cannot parse the data.`)
        }
      } 
    }
  } 
  return timesheetList;
}

/**
 * Get shift list of timesheet from Astute system
 * @param {object} company  - company object which need to get Timesheet list
 * @param {object} systemTimesheetID  - timesheetID which need to get shift list
 * @return {object}
 */
 const getShiftOfTimesheet = async (company, systemTimesheetID) => {

  let shiftList = Array()
  const headers = {
      'Content-Type': 'text/xml;charset=UTF-8',
      SOAPAction: 'urn:TimesheetQueryShift#TimesheetQueryShift',
  };
  const input = `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
                  <soap:Body>
                    <TimesheetQueryShiftRequest>
                      <userGet>
                        <api_key xsi:type="xsd:string">${company.system_company_id}</api_key>
                        <api_username xsi:type="xsd:string">${company.system_api_username}</api_username>
                        <api_password xsi:type="xsd:string">${company.system_api_password}</api_password>
                        <query>TSID="${systemTimesheetID}"</query>
                      </userGet>
                    </TimesheetQueryShiftRequest>
                  </soap:Body>
                </soap:Envelope>`;

  const dataResponse = await soapRequest({ url: astuteWsdlUrl, headers: headers, xml: input, timeout: 30000 }).catch((error) => {
    console.log(`[Astute][${company.company_name}][TimesheetQueryShift API] - Request failed.`)
  });
  if(dataResponse?.response){
    const { body, statusCode } = dataResponse.response;
    if(statusCode == 200){
      try{
        const parser = new xml2js.Parser({ explicitArray: false });
        const start = body.indexOf("&lt;timesheet_shifts&gt;");
        const end = body.indexOf("&lt;/timesheet_shifts&gt;");
        if(start != -1){
          let data = body.substr(start, end - start + "&lt;/timesheet_shifts&gt;".length)
          data = unescapeHTML(data)
          const result = await new Promise((resolve, reject) => parser.parseString(data, (err, result) => {
                              if (err) reject(err);
                              else resolve(result);
                          }))
          if(result != null && result.timesheet_shifts != null && result.timesheet_shifts.timesheet_shift != null){
              if(result.timesheet_shifts.timesheet_shift[0] == undefined){
                shiftList.push(result.timesheet_shifts.timesheet_shift)
              } else {
                shiftList = result.timesheet_shifts.timesheet_shift
              }
          }
        }
      } catch (error) {
        console.log(`[Astute][${company.company_name}][TimesheetQueryShift API] - Cannot parse the data.`)
      }
    } 
  }
  return shiftList;
}

function unescapeHTML(escapedHTML) {
  return escapedHTML.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
}

module.exports = {
  getEmployeeList,
  getPayCycleList,
  getTimesheetList,
  getShiftOfTimesheet
};