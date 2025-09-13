require('dotenv').config();
var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var StaffModel = require("../models/staff");
var SystemModel = require("../models/system");
var CompanyModel = require("../models/company");
var UserModel = require("../models/user");
var ActivationCodeModel = require("../models/activation_code");
var configModel = require('../config/config');
var UnregisteredStaffModel = require("../models/keypay/unregistered_staff");
var userController = require("../controllers/userController");
var globalModel = require('../config/global');
const astuteService = require('../service/astuteService')
const staffService = require('../service/staffService')

exports.sendInvitationsToEmployee = async function (req, res) {
  if (!req.body.system_cashd_code) {
    return res.status(400).json({ success: false, result: null, message: 'The field "system_cashd_code" is required.', code: 400, errorCode: "REQUIRE_SYSTEM_CASHD_CODE" });
  }
  if (!req.body.system_company) {
    return res.status(400).json({ success: false, result: null, message: 'The field "deputy_company" is required.', code: 400, errorCode: "REQUIRE_DEPUTY_COMPANY" });
  }
  if (!req.body.system_employees_list) {
    return res.status(400).json({ success: false, result: null, message: 'The field "deputy_employees_list" is required.', code: 400, errorCode: "REQUIRE_DEPUTY_EMPLOYEE_LIST" });
  }


  var staffs = req.body.system_employees_list
  if (req.body.system_employees_list.length > 0 || req.body.invite_all > 0) {
    if (req.body.invite_all) {
      staffs = await UnregisteredStaffModel.find({ "company_id": req.body.system_company._id })
    }
  }

  await sendInvitationsToEmployeeFunction(req.body.system_cashd_code, req.body.system_company, staffs)

  return res.json({ success: true, result: null, message: 'Added successfully.', code: 200 });
}

async function sendInvitationsToEmployeeFunction(systemCashdCode, systemCompany, systemEmployeesList) {
  var conditionSystem = {
    "code": systemCashdCode
  }
  var system = await SystemModel.findOne(conditionSystem);
  if (system === null) {
    //System CashD default
    var systemName = "Deputy";
    var newSystem = new SystemModel({
      system_name: systemName,
      code: "DEPUTY",
      code_number: "01",
      version: ""
    });
    system = await newSystem.save();
  }

  var dbCompany = null
  if (systemCompany != null) {
    var conditionCompany = {
      "system_company_id": systemCompany.system_company_id,
      "system_id": system._id
    }
    if(system.code == "ASTUTE" || system.code == "HR3"){
      conditionCompany = {...conditionCompany, system_cm_cid: systemCompany.system_cm_cid}
    }
    dbCompany = await CompanyModel.findOne(conditionCompany);
    if (dbCompany === null) {
      var companies = await CompanyModel.find({}).sort({ created_date: -1 }).limit(1);
      var code = 0
      if (companies.length > 0) {
        code = companies[0].cashdid_code + 1;
      }
      var newCompany = new CompanyModel({
        company_name: systemCompany.company_name,
        address: systemCompany.address,
        suburb: "",
        city: systemCompany.city,
        state: systemCompany.state,
        postcode: systemCompany.postcode,
        abn: systemCompany.abn,
        system_id: system._id,
        system_company_id: systemCompany.system_company_id,
        system_cm_cid: systemCompany.system_cm_cid,
        system_api_username: systemCompany.system_api_username,
        system_api_password: systemCompany.system_api_password,
        short_code: systemCompany.short_code,
        currency: systemCompany.currency,
        cashdid_code: code,
        is_active: 1
      });
      dbCompany = await newCompany.save();
    }
    if (dbCompany != null) {
      for (var i = 0; i < systemEmployeesList.length; i++) {
        var employee = systemEmployeesList[i]
        if (employee.email != null && employee.email.length > 0) {
          var conditionStaff = {
            "email": employee.email,
            "company_infor.system_company_id": systemCompany.system_company_id,
            "staff_infor.system_employee_id": employee.system_employee_id
          }
          var activationCodeExist = await ActivationCodeModel.findOne(conditionStaff);
          var activationCode = ""
          if (activationCodeExist) {
            activationCode = system.code_number + activationCodeExist._id.toString() + generateCodeString()
            await ActivationCodeModel.findOneAndUpdate({ "_id": activationCodeExist._id },
              {
                $set: {
                  activation_code: activationCode
                }
              });
          } else {
            //Handle for Firehive of Hudson, we need to check and store the employee into Unregistered table/tab
            let businessUnitId = null
            if(astuteService.isHudsonCompany(dbCompany._id)){
              businessUnitId = await staffService.storeUnregisteredEmployee(dbCompany._id, employee)
            }
            var newStaff = new StaffModel({
              code: "",
              first_name: employee.first_name,
              last_name: employee.last_name,
              fullname: employee.first_name + " " + employee.last_name,
              alpha_sort: "",
              mobile: employee.mobile,
              phone: employee.mobile,
              address: "",
              suburb: "",
              country: "",
              email: employee.email,
              start_date: employee.start_date,
              system_user_id: employee.system_user_id,
              system_employee_id: employee.system_employee_id,
              cm_cid: employee.cm_cid,
              business_unit_id: businessUnitId,
              salary_wag: employee.salary_wag || 1 //1 is Salary employee, 2 is Timesheet employee
            });

            var stringCode = generateCodeString()
            var activationCodeNew = ActivationCodeModel({
              activation_code: stringCode,
              first_name: employee.first_name,
              last_name: employee.last_name,
              fullname: employee.first_name + " " + employee.last_name,
              mobile: employee.mobile,
              email: employee.email,
              avatar_path: employee.avatar_path,
              system_infor: system,
              company_infor: dbCompany,
              staff_infor: newStaff,
              cm_cid: employee.cm_cid
            });
            activationCodeNew = await activationCodeNew.save()
            if (activationCodeNew != null) {
              //Update activation code
              activationCode = system.code_number + activationCodeNew._id.toString() + stringCode
              await ActivationCodeModel.findOneAndUpdate({ "_id": activationCodeNew._id },
                {
                  $set: {
                    activation_code: activationCode
                  }
                });
            }
          }
          await sendMailInvitationToEmployee(employee.email, systemCompany.company_name, employee.first_name.trim() + " " + employee.last_name.trim(), activationCode, dbCompany._id)
        }
      }
    }
  }
  return dbCompany;
}
module.exports.sendInvitationsToEmployeeFunction = sendInvitationsToEmployeeFunction;

function generateCodeString() {
  var result = '';
  var characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  var charactersLength = characters.length;
  for (var i = 0; i < 32; i++) {
    result += characters.charAt(Math.floor(Math.random() * charactersLength));
  }
  return result;
}

module.exports.generateCodeString = generateCodeString;

async function sendMailInvitationToEmployee(toMail, companyName, name, activationCode, company_id) {
  var port = process.env.PORT
  var mode = "live"
  if (process.env.TYPE.toLowerCase() == "dev") {
    mode = "dev"
  } else if (process.env.TYPE.toLowerCase() == "test") {
    mode = "test"
  } else if (process.env.TYPE.toLowerCase() == "prod") {
    mode = "live"
  }

  let staff = await StaffModel.findOne({company_id: company_id, is_allow_login_other_system: 1});

  var subject = 'Get Paid Today with CashD'

  var body = `<tr><td align="center" valign="top">
  <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0" style="max-width: 600px; padding: 30px 20px 40px" width="100%">
    <tbody>
      <tr>
        <td>
          <p style="margin-top: 0; font-size: 22px; color: #469ff9; text-align: center;">Welcome to CashD</p>
          <p style="color: #001164;">Hi ${name}</p>
          <p style="color: #001164;">
            You have been invited by your employer ${companyName} to register on the CashD
                App.
          </p>
          <p style="color: #001164;">
              We are excited to have you onboard. CashD is an optional and voluntary Real-Time Remuneration benefit.
          </p>
          <p style="color: #001164;">
              Click on the button below to get started.
          </p>
          <table role="presentation" border="0" cellpadding="0" cellspacing="0" class="btn btn-primary" style="box-sizing: border-box; min-width: 100%; width: 100%;" width="100%">
            <tbody>
              <tr>
                <td align="center">
                  <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="min-width: auto; width: auto;">
                    <tbody>
                      <tr>
                        <td bgcolor="#469ff9" style="text-align: center; background-color: #469ff9; border-radius: 2px;" align="center"> <a href="https://cashd.com.au/auto-registration?activation_code=${activationCode}&mode=${mode}" style="border: solid 1px #469ff9; border-radius: 5px; box-sizing: border-box; cursor: pointer; font-size: 14px; margin: 0; padding: 12px 25px; text-transform: capitalize; background-color: #469ff9; border-color: #469ff9; display: inline-block; text-decoration: none; color: #ffffff;" target="_blank">Get Started</a> </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>
          <p style="color: #001164;">
            Button not working? Click on
            <a style="font-size: 14px; word-break: break-all; color: #469ff9;" href="https://cashd.com.au/auto-registration?activation_code=${activationCode}&mode=${mode}" target="_blank">this
              link.</a>
          </p>
		      <p style="color: #001164; margin-top: 30;">
              Check out the terms and conditions here
          </p>
          <table role="presentation" border="0" cellpadding="0" cellspacing="0" class="btn btn-primary" style="box-sizing: border-box; min-width: 100%; width: 100%;" width="100%">
            <tbody>
              <tr>
                <td align="center">
                  <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="min-width: auto; width: auto;">
                    <tbody>
                      <tr>
                        <td bgcolor="#469ff9" style="text-align: center; background-color: #469ff9; border-radius: 2px;" align="center"> <a href="https://cashd.com.au/cashd-platform-user-terms-and-conditions" style="border: solid 1px #469ff9; border-radius: 5px; box-sizing: border-box; cursor: pointer; font-size: 14px; margin: 0; padding: 12px 25px; text-transform: capitalize; background-color: #469ff9; border-color: #469ff9; display: inline-block; text-decoration: none; color: #ffffff;" target="_blank">Terms and Conditions</a> </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>
          <p style="margin-top: 30px;">Regards,</p>
          <p>The CashD team</p>
        </td>
      </tr>                       
    </tbody>
  </table>
</td>
</tr>`;
  await userController.sendSmtpEmail(toMail, subject, body)
}
module.exports.sendMailInvitationToEmployee = sendMailInvitationToEmployee;

exports.addMoreEmployeesFromDeputyV2 = async function (req, res) {
  if (!req.body.system_cashd_code) {
    return res.status(400).json({ success: false, result: null, message: 'The field "system_cashd_code" is required.', code: 400, errorCode: "REQUIRE_SYSTEM_CASHD_CODE" });
  }
  if (!req.body.system_company) {
    return res.status(400).json({ success: false, result: null, message: 'The field "deputy_company" is required.', code: 400, errorCode: "REQUIRE_DEPUTY_COMPANY" });
  }
  if (!req.body.system_employees_list) {
    return res.status(400).json({ success: false, result: null, message: 'The field "deputy_employees_list" is required.', code: 400, errorCode: "REQUIRE_DEPUTY_EMPLOYEE_LIST" });
  }

  var staffs = req.body.system_employees_list
  if ((req.body.system_cashd_code == "KEYPAY" || req.body.system_cashd_code == "XERO" || req.body.system_cashd_code == "DEPUTY") && (req.body.system_employees_list.length > 0 || req.body.invite_all > 0)) {
    if (req.body.invite_all) {
      staffs = await UnregisteredStaffModel.find({ "company_id": req.body.system_company._id })
    }
    // var dbCompany = await CompanyModel.findOne({_id: new mongoose.Types.ObjectId(req.body.system_company._id)});
    // //count employee which is registered
    // var staffCount = await StaffModel.find({
    //     company_id: new mongoose.Types.ObjectId(req.body.system_company._id),
    //     is_allow_login_other_system: 0
    // }).countDocuments();

    // var activationCodeCount = await ActivationCodeModel.find({
    //     "company_infor._id": new mongoose.Types.ObjectId(req.body.system_company._id)
    // }).countDocuments();

    // var numberEmployer = 0
    // if(dbCompany.limit_number_of_employee != null){
    //   numberEmployer = dbCompany.limit_number_of_employee
    // }

    // var conditionStaff = {
    //   "email": req.body.system_employees_list[0].email,
    //   "company_infor.system_company_id": req.body.system_company.system_company_id,
    //   "staff_infor.system_employee_id" : req.body.system_employees_list[0].system_employee_id
    // }
    // var activationCodeExist = await ActivationCodeModel.findOne(conditionStaff);

    // if(activationCodeExist.length == 0 && staffCount + activationCodeCount > (numberEmployer - 1)){
    //     return res.json({success: true, result: null, message: 'Number of employees is greater than limittion', code: 402, errorCode: "NUMBER_EMPLOYEES_GREATER_LIMITTION"});
    // }
  }

  await sendActivationCodeAndSaveStaffInfor(req.body.system_cashd_code, req.body.system_company, staffs)

  return res.json({ success: true, result: null, message: 'Added successfully.', code: 200 });
}

async function sendActivationCodeAndSaveStaffInfor(systemCashdCode, systemCompany, systemEmployeesList) {
  var conditionSystem = {
    "code": systemCashdCode
  }
  var system = await SystemModel.findOne(conditionSystem);
  if (system === null) {
    //System CashD default
    var systemName = "Deputy";
    var newSystem = new SystemModel({
      system_name: systemName,
      code: "DEPUTY",
      code_number: "01",
      version: ""
    });
    system = await newSystem.save();
  }

  var dbCompany = null
  if (systemCompany != null) {
    var conditionCompany = {
      "system_company_id": systemCompany.system_company_id,
      "system_id": system._id
    }
    if(system.code == "ASTUTE" || system.code == "HR3"){
      conditionCompany = {...conditionCompany, system_cm_cid: systemCompany.system_cm_cid}
    }
    dbCompany = await CompanyModel.findOne(conditionCompany);
    if (dbCompany === null) {
      var companies = await CompanyModel.find({}).sort({ created_date: -1 }).limit(1);
      var code = 0
      if (companies.length > 0) {
        code = companies[0].cashdid_code + 1;
      }
      var newCompany = new CompanyModel({
        company_name: systemCompany.company_name,
        address: systemCompany.address,
        suburb: "",
        city: systemCompany.city,
        state: systemCompany.state,
        postcode: systemCompany.postcode,
        abn: systemCompany.abn,
        system_id: system._id,
        system_company_id: systemCompany.system_company_id,
        system_cm_cid: systemCompany.system_cm_cid,
        system_api_username: systemCompany.system_api_username,
        system_api_password: systemCompany.system_api_password,
        short_code: systemCompany.short_code,
        currency: systemCompany.currency,
        cashdid_code: code,
        is_active: 1
      });
      dbCompany = await newCompany.save();
    } else {
      dbCompany = await CompanyModel.findOneAndUpdate({ "_id": dbCompany._id },
        {
          $set: {
            company_name: systemCompany.company_name,
            address: systemCompany.address,
            suburb: "",
            city: systemCompany.city,
            state: systemCompany.state,
            postcode: systemCompany.postcode,
            system_id: system._id,
            short_code: systemCompany.short_code,
            currency: systemCompany.currency
          }
        });
    }
    if (dbCompany != null) {
      for (var i = 0; i < systemEmployeesList.length; i++) {
        var employee = systemEmployeesList[i]
        var activationCode = system.code_number + dbCompany._id.toString() + employee.system_employee_id + generateCodeString()
        var conditionStaff = {
          "email": employee.email,
          "company_infor.system_company_id": systemCompany.system_company_id,
          "staff_infor.system_employee_id": employee.system_employee_id
        }
        if(system.code == "ASTUTE" || system.code == "HR3"){
          conditionStaff = {...conditionStaff, "company_infor.system_cm_cid": systemCompany.system_cm_cid}
        }
        var activationCodeExist = await ActivationCodeModel.findOne(conditionStaff);
        if (activationCodeExist) {
          await ActivationCodeModel.findOneAndUpdate({ "_id": activationCodeExist._id },
            {
              $set: {
                activation_code: activationCode
              }
            });
        } else {
          var newStaff = new StaffModel({
            code: "",
            first_name: employee.first_name,
            last_name: employee.last_name,
            fullname: employee.first_name + " " + employee.last_name,
            alpha_sort: "",
            mobile: employee.mobile,
            phone: employee.mobile,
            address: "",
            suburb: "",
            country: "",
            email: employee.email,
            start_date: employee.start_date,
            system_user_id: employee.system_user_id,
            system_employee_id: employee.system_employee_id,
            cm_cid: employee.cm_cid
          });

          var activationCodeNew = ActivationCodeModel({
            activation_code: activationCode,
            first_name: employee.first_name,
            last_name: employee.last_name,
            fullname: employee.first_name + " " + employee.last_name,
            mobile: employee.mobile,
            email: employee.email,
            avatar_path: employee.avatar_path,
            system_infor: system,
            company_infor: dbCompany,
            staff_infor: newStaff,
            cm_cid: employee.cm_cid
          });
          activationCodeNew.save()
        }
        await sendMailInvitationToEmployee(employee.email, systemCompany.company_name, employee.first_name.trim() + " " + employee.last_name.trim(), activationCode, dbCompany._id)
      }
    }
  }
  return dbCompany;
}
module.exports.sendActivationCodeAndSaveStaffInfor = sendActivationCodeAndSaveStaffInfor;

exports.resendActivationCode = async function (req, res) {
    if (!req.body.email) {
      return res.status(400).json({ success: false, result: null, message: 'The field "email" is required.', code: 400, errorCode: "REQUIRE_EMAIL" });
    }
    var isLinked = false
    if(req.body.is_linked != null){
      isLinked = req.body.is_linked
    }
    var numberCodeToSent = await sendActivationCodeFunction(req.body.email, isLinked);
    if (numberCodeToSent == 0) {
      return res.status(400).json({ success: false, result: null, message: 'Your email is not active yet! Let contact your employer for more detail or setup a new company if you are an employer.', code: 400, errorCode: "NOT_FOUND_EMAIL" });
    } else {
      return res.json({ success: true, result: null, message: 'Resent activation code successfully.', code: 200 });
    }
}

async function sendActivationCodeFunction(email, isLinked) {
    var activationCodes = await ActivationCodeModel.find({ email: new RegExp("^" + email.toLowerCase() + "$", 'i') });
    for (var i = 0; i < activationCodes.length; i++) {
      if(isLinked){
          var activationCode = activationCodes[i].system_infor.code_number + activationCodes[i].company_infor._id.toString() + activationCodes[i].staff_infor.system_employee_id + generateCodeString()
          await ActivationCodeModel.findOneAndUpdate({ "_id": activationCodes[i]._id },
            {
                $set: {
                    activation_code: activationCode
                }
            });
          await sendMailInvitationToEmployee(activationCodes[i].email, activationCodes[i].company_infor.company_name, activationCodes[i].first_name.trim() + " " + activationCodes[i].last_name.trim(), activationCode, activationCodes[i].company_infor._id)  
      } else {
          var activationCode = activationCodes[i].system_infor.code_number + randomCode()
          await ActivationCodeModel.findOneAndUpdate({ "_id": activationCodes[i]._id },
            {
                $set: {
                    activation_code: activationCode
                }
            });
          await sendMailActivationCode(activationCodes[i].email, activationCodes[i].company_infor.company_name, activationCodes[i].first_name + " " + activationCodes[i].last_name, activationCode)
      }
    }
    return activationCodes.length
}
module.exports.sendActivationCodeFunction = sendActivationCodeFunction;


async function sendMailActivationCode(toMail, companyName, name, code) {
  var subject = 'Complete the registration and start using CashD today !'
  var body = `                <tr>
  <td align="center" valign="top">
      <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width:600px; padding: 20px 50px 30px 50px;" width="100%">
          <tbody>
              <tr>
                  <td valign="top" style="padding-top: 20px;">
                    <p><strong>Dear ${name},</strong></p>
                    <p style="margin-top: 30px;">You’re only one step away from getting paid today!</p>
                    <p>Your activation code is: <strong>${code}</strong> and is valid for 90 minutes. Please enter this to the Cashd registration screen and to complete your account setup.</p>
                    <p>A login password will be sent following this email.</p>
                    <p>If you are having any issues with your account, please don\'t hesitate to contact us by sending an email to support@cashd.com.au.</p>
                    <p style="margin-top: 30px;">Thanks and Regards,</p>
                    <p style="margin-top: 0;"><strong>The CashD Support Team.</strong></p>
                    <p style="margin-top: 20px; font-size: 11px;">This email and any attachment is confidential. If you are not
                      the intended recipient, please delete this message. CashD Pty
                      Ltd does not guarantee the integrity of any emails or
                      attachments. For important disclosures and information about the
                      incorporation and regulated status of CashD Pty Ltd please see:
                      <a href="https://cashd.com.au/terms-conditions" target="_blank">https://cashd.com.au/terms-conditions</a></p>
                  </td>
          </tbody>
      </table>
  </td>
</tr>`;

  await userController.sendSmtpEmail(toMail, subject, body)

  // const sgMail = require('@sendgrid/mail');
  // sgMail.setApiKey(configModel.APIKEY_SENDGRID);
  // const msg = {
  //   to: toMail,
  //   from: configModel.FROM_EMAIL_SENDGRID,
  //   subject: 'Complete the registration and start using CashD today !' ,
  //   html: 'Dear '+'<strong>'+ name +'</strong>' + ',' +'<hr>'+
  //         'You’re only one step away from getting paid today!<br><br>' + 
  //         'Your activation code is: <strong>' +  code + '</strong> and is valid for 90 minutes. Please enter this to the Cashd registration screen and to complete your account setup.<br><br><br>' +
  //         'A login password will be sent following this email.<br><br>' +
  //         'If you are having any issues with your account, please don\'t hesitate to contact us by sending an email to support@cashd.com.au.<br><br>' +
  //         '<hr>'+
  //         'Thanks and Regards,<br>' + 
  //         'The CashD Support Team.<br><br>' + 
  //         'This email and any attachment is confidential. If you are not the intended recipient, please delete this message. CashD Pty Ltd does not guarantee the integrity of any emails or attachments. For important disclosures and information about the incorporation and regulated status of CashD Pty Ltd please see: https://cashd.com.au/terms-conditions'
  // };
  // sgMail.send(msg);
}

async function sendMailInviteToEmployee(toMail, companyName, name) {
  var subject = 'Get Paid Today with CashD'
  var body = `<tr>
  <td align="center" valign="top">
    <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
      style="max-width: 600px; padding: 30px 50px 40px" width="100%">
      <tbody>
        <tr>
          <td>
            <p><strong>Dear ${name},</strong></p>
            <p>You have been invited to use CashD by your employer.</p>
            <p>To use this App, please follow these steps:</p>
            <p style="margin-bottom: 0;">Step 1 : Download the CashD App :</p>
            <p style="margin: 0; padding-top: 5px;">- Apple : App store <a href="https://apps.apple.com/au/app/cashd/id1469660123"
                target="_blank"
                rel="noopener noreferrer">https://apps.apple.com/au/app/cashd/id1469660123</a></p>
            <p style="margin: 0; padding-top: 5px">- Android : Google Play Store <a
                href="https://play.google.com/store/apps/details?id=com.cashD" target="_blank"
                rel="noopener noreferrer">https://play.google.com/store/apps/details?id=com.cashD</a>
            </p>
            <p style="margin-bottom: 0;">Step 2 : Click on Register and enter your full name and your
              company email address (mandatory) and phone (optional).</p>
            <p style="margin-bottom: 0;">Step 3 : You will then receive three emails:</p>
            <p style="margin: 0; padding-top: 5px">- 1 to validate your email address</p>
            <p style="margin: 0; padding-top: 5px">- 1 to provide a unique activation code</p>
            <p style="margin: 0; padding-top: 5px">- 1 to provide a password</p>
            <p>This will complete your registration and will be able to start
              using CashD today!</p>
            <p>If you have any difficulty, first check your email spam folders,
              or email support@cashd.com.au.</p>
            <p>Want to find out more? <a clicktracking=off href="http://cashd.co?email=${toMail}">Click
                Here</a></p>
            <p style="margin-top: 30px;">Thanks and Regards,</p>
            <p style="margin-top: 0;"><strong>The CashD Support Team.</strong></p>
            <p style="margin-top: 20px; font-size: 11px;"> This email and any attachment is confidential. If you are not
              the intended recipient, please delete this message. CashD Pty
              Ltd does not guarantee the integrity of any emails or
              attachments. For important disclosures and information about the
              incorporation and regulated status of CashD Pty Ltd please see:
              <a href="https://cashd.com.au/terms-conditions">https://cashd.com.au/terms-conditions</a>
            </p>
          </td>
        </tr>
      </tbody>
    </table>
  </td>
</tr>`;

  await userController.sendSmtpEmail(toMail, subject, body)

  // const sgMail = require('@sendgrid/mail');
  // sgMail.setApiKey(configModel.APIKEY_SENDGRID);
  // const msg = {
  //   to: toMail,
  //   from: configModel.FROM_EMAIL_SENDGRID,
  //   subject: 'Get Paid Today with CashD' ,
  //   html: 'Dear '+'<strong>'+ name +'</strong>' + ',' +'<hr>'+
  //         'You have been invited to use CashD by your employer.' + '<br><br>' +
  //         'To use this App, please follow these steps:' + "<br>" +
  //         'Step 1 : Download the CashD App :' + "<br>" +
  //         '- Apple : App store https://apps.apple.com/au/app/cashd/id1469660123' + "<br>" +
  //         '- Android : Google Play Store https://play.google.com/store/apps/details?id=com.cashD' + "<br><br>" +
  //         'Step 2 : Click on Register and enter your full name and your company email address (mandatory) and phone (optional).' + "<br>" +
  //         'Step 3 : You will then receive three emails:' + "<br>" +
  //         '1 to validate your email address <br>' +
  //         '1 to provide a unique activation code <br>' +
  //         '1 to provide a password <br>' +
  //         'This will complete your registration and will be able to start using CashD today! <br><br>' +
  //         'If you have any difficulty, first check your email spam folders, or email support@cashd.com.au.<br><br>' +
  //         'Want to find out more? <a clicktracking=off href="http://cashd.co?email=' + toMail + '">Click Here</a>' + '<br><br>' +
  //         '<hr>'+
  //         'Thanks and Regards,<br>' + 
  //         'The CashD Support Team.<br><br>' + 
  //         'This email and any attachment is confidential. If you are not the intended recipient, please delete this message. CashD Pty Ltd does not guarantee the integrity of any emails or attachments. For important disclosures and information about the incorporation and regulated status of CashD Pty Ltd please see: https://cashd.com.au/terms-conditions'
  // };
  // sgMail.send(msg);
}
module.exports.sendMailInviteToEmployee = sendMailInviteToEmployee;

function randomCode() {
  var result = '';
  var characters = '0123456789';
  var charactersLength = characters.length;
  for (var i = 0; i < 4; i++) {
    result += characters.charAt(Math.floor(Math.random() * charactersLength));
  }
  return result;
}