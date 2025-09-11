const { func } = require("joi");
const mongoose = require("mongoose");

const StaffModel = require("../models/staff");
const CompanyModel = require("../models/company");
const BusinessUnitModel = require("../models/business_unit");
const UnregisteredStaffModel = require("../models/keypay/unregistered_staff");

/**
 * Get staff by ID
 * @param {object} staffId - ID of staff
 * @return {object} - staff object
 */
 const getStaffById = async (staffId) => {
  const staff = await StaffModel.findOne({_id: staffId})
  return staff
}

/**
 * Get staff by systemEmployeeID && companyID
 * @param {object} companyId - ID of company
 * @param {object} systemEmployeeId - ID of employee on payroll system
 * @return {object} - staff object
 */
 const getStaffBySystemEmployeeId = async (companyId, systemEmployeeId) => {
  const staff = await StaffModel.findOne({company_id: companyId, system_employee_id: systemEmployeeId})
  return staff
}

/**
 * Get employer by ID
 * @param {object} staffId - ID of employer
 * @param {object} userId - ID of user
 * @return {object} - employer object
 */
 const getEmployerById = async (staffId, userId) => {
  const employer = await StaffModel.findOne({_id: staffId, is_allow_login_other_system: 1, user_id: userId})
  return employer
}

/**
 * Get employer list
 * @param {object} companyId - ID of company
 * @return {object} - employer list
 */
const getEmployers = async (companyId) => {
  const employers = await StaffModel.find({company_id: companyId, is_allow_login_other_system: 1})
  return employers
}

/**
 * Get employer list which is joined with user collection
 * @param {object} companyId - ID of company
 * @return {object} - employer list
 */
const getEmployersJoinUser = async (companyId) => {
  const employers = await StaffModel.aggregate([
    {$match: {  "company_id": companyId,
                "is_allow_login_other_system" : 1
            }
    },
    {$lookup:
    {
        from: "users",
        localField: 'user_id',
        foreignField: '_id',
        as: 'user'
    }
    },
    {$unwind : "$user"}
  ]);
  return employers
}

/**
 * Store unregistered employee into the database
 * @param {objectID} companyId - ID of company
 * @param {object} employee - employee information
 * @return {void}
 */
const storeUnregisteredEmployee = async (companyId, employee) => {
  const employeeCondition = {
    "company_id": companyId,
    "system_employee_id": employee.system_employee_id
  }

  const unregisteredStaff = await UnregisteredStaffModel.findOne(employeeCondition)
  const businessUnitId = await storeBusinessUnit(companyId, employee.business_unit)
  if(unregisteredStaff != null){
    await UnregisteredStaffModel.findOneAndUpdate({"_id": unregisteredStaff._id}, 
    { $set: {
            first_name: employee.first_name,
            last_name: employee.last_name,
            fullname: `${employee.first_name} ${employee.last_name}`,
            email: employee.email || null,
            start_date: employee.employment_start_date || null,
            mobile: employee.mobile,
            phone: employee.phone,
            business_unit_id: businessUnitId
    }});
  } else {
    const registeredStaff = await StaffModel.findOne(employeeCondition)
    if(!registeredStaff){
      const unregisterStaff = new UnregisteredStaffModel();
      unregisterStaff.company_id = companyId
      unregisterStaff.first_name = employee.first_name
      unregisterStaff.last_name = employee.last_name
      unregisterStaff.email = employee.email || null
      unregisterStaff.system_user_id = employee.system_user_id || null
      unregisterStaff.system_employee_id = employee.system_employee_id
      unregisterStaff.fullname = `${employee.first_name} ${employee.last_name}`
      unregisterStaff.salary_wag = 2
      unregisterStaff.start_date = employee.employment_start_date || null
      unregisterStaff.mobile = employee.mobile
      unregisterStaff.phone = employee.phone
      unregisterStaff.business_unit_id = businessUnitId
      await unregisterStaff.save()
    }
  }
  return businessUnitId
}

/**
 * Store business unit into the database
 * @param {objectID} companyId - ID of company
 * @param {string} businessUnitName - Name of business unit
 * @return {ObjectId} - ID of business unit
 */
const storeBusinessUnit = async (companyId, businessUnitName) => {
  
  if(!businessUnitName) return null

  const conditions = {
    "company_id": companyId,
    "name": new RegExp("^" + businessUnitName + "$", "i")
  }
  let businessUnit = await BusinessUnitModel.findOne(conditions)
  if(!businessUnit){
    const bu = new BusinessUnitModel()
    bu.company_id = companyId
    bu.name = businessUnitName
    businessUnit = await bu.save()
  }
  return businessUnit._id
}

/**
 * Get business unit by name
 * @param {objectID} companyId - ID of company
 * @param {string} businessUnitName - Name of business unit
 * @return {ObjectId} - ID of business unit
 */
 const getBusinessUnitByName = async (companyId, businessUnitName) => {
  
  if(!businessUnitName) return null

  const conditions = {
    "company_id": companyId,
    "name": new RegExp("^" + businessUnitName + "$", "i")
  }
  let businessUnit = await BusinessUnitModel.findOne(conditions)
  return businessUnit ? businessUnit._id : null
}

/**
 * Get business unit id from companyID
 * @param {objectID} companyId - ID of company
 * @return {ObjectId} - ID of business unit
 */
const getBusinessUnitIdsByCompanyId = async (companyId) => {
  const conditions = {
    "company_id": companyId
  }
  let businessUnits = await BusinessUnitModel.find(conditions)
  let IDs = []
  businessUnits.forEach(businessUnit => IDs.push(businessUnit.id))
  return IDs
}

/**
 * Get business unit list from companyID
 * @param {objectID} companyId - ID of company
 * @return {Array} - business unit array
 */
const getBusinessUnitsByCompanyId = async (companyId) => {
  const conditions = {
    "company_id": companyId
  }
  return await BusinessUnitModel.find(conditions)
}

/**
 * Get staff by systemEmployeeID && companyID
 * @param {object} companyId - ID of company
 * @param {object} systemEmployeeId - ID of employee on payroll system
 * @return {object} - staff object
 */
const fetchAstuteCompany = async (astuteApiKey, astuteUserName, astuteCompanyId) => {
  const staff = await CompanyModel.findOne({system_company_id: astuteApiKey, system_api_username: astuteUserName, system_cm_cid: astuteCompanyId})
  return staff
}

module.exports = {
  getStaffById,
  getStaffBySystemEmployeeId,
  getEmployerById,
  getEmployers,
  getEmployersJoinUser,
  storeUnregisteredEmployee,
  getBusinessUnitByName,
  getBusinessUnitIdsByCompanyId,
  getBusinessUnitsByCompanyId,
  fetchAstuteCompany
};