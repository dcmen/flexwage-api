"use strict";
require('dotenv').config();
var mongoose = require("mongoose");
var Schema = mongoose.Schema;
var passport = require("passport");
var config = require("../config/database");
require("../config/passport")(passport);
const JSON = require("circular-json");
var jwt = require("jsonwebtoken");
var User = require("../models/user");
var StaffModel = require("../models/staff");
var SalaryWagModel = require("../models/salary_wag");
var StaffController = require("./staffsController");
var ActivationCodeController = require("./activationCodeController");
var NotificationCompanySettingController = require("./notificationCompanySettingController");
var CompanyModel = require("../models/company");
var XeroDeductionTypeModel = require("../models/xero/xero_deduction_type");
var XeroPayrollCalendarModel = require("../models/xero/xero_payroll_calendar");
var ActivationCodeModel = require("../models/activation_code");
var SystemModel = require("../models/system");
var CodeForgotPasswordModel = require("../models/code_forgot_password");
var configModel = require("../config/config");
var PayPeriod = require("../models/pay_period");
var DeviceModel = require("../models/device");
var bcrypt = require("bcrypt-nodejs");
var abaConverter = require("../aba/abaConverter");
var fs = require("fs");
const {promisify} = require("util");
var request = require("request");
var querystring = require("querystring");
var PayrollCalendarModel = require("../models/xero/xero_payroll_calendar");
var PayCalculate = require("../models/pay_calculate");
var Setting = require("../models/setting");
var UnregisteredStaffModel = require("../models/keypay/unregistered_staff");
var KeyPayLocationModel = require("../models/keypay/keypay_location");
var KeyPayDeductionCategoryModel = require("../models/keypay/keypay_deduction_category");
var KeyPayScheduleModel = require("../models/keypay/keypay_pay_schedule");
var PayPeriodOriginationModel = require("../models/pay_period_origination");
var BankInforModel = require("../models/bank_infor");
var LenderLinkCompanyModel = require("../models/lender_link_company");
var utils = require("../utils");
var Refresh = require("../models/oauth/refresh_token");
var AppRefreshToken = require("../models/app_refresh_token");
var PaymentVerificationCodeMode = require("../models/payment_verification_code");
var md5 = require("md5");
const TOKEN_EXPIRES_IN = 60 * 60;
const REFRESH_TOKEN_TIME_CHANGE = 15 * 1000;
var admin = require("firebase-admin");

var SuburModel = require("../models/suburb");
var StateModel = require("../models/state");
var CountryModel = require("../models/country");
var CityModel = require("../models/city");
var ActivationCodeModel = require("../models/activation_code");
const UserLogModel = require("../models/user_log");
const RegistrationModel = require("../models/registration");
const AlertNotificationModel = require("../models/alert_notification");
const MarkNotificationsModel = require("../models/mark_notifications");
const KeyPayTimesheetController = require("../controllers/keyPayTimesheetController");
const DeputyTimesheetController = require("../controllers/deputyTimesheetRequestController");
const XeroTimesheetController = require("../controllers/xeroTimesheetController");
const ReckonTimesheetController = require("../controllers/reckonTimesheetController");
const GroupModel = require("../models/group");
var globalModel = require('../config/global');
const TrialUserModel = require("../models/trial_user")
const DirectDebitModel = require("../models/direct_debit_form");
const {sendMailchimpTransactionalEmail} = require("../service/mailChimpTransactionalEmailService");
const {emailToCashDReckonTrialTemplateBuilder} = require("../email/reckonTrialEmailTemplates/emailToCashDReckonTrialTemplate");
const { emailDeleteAccountToCashDTemplateBuilder } = require("../email/parametersCompanyEmailTemplates/emailDeleteAccountToCashDTemplate");
const SettingsModel = require("../models/setting");
const {nominatedEmailTemplate} = require("../email/reckonTrialEmailTemplates/nominatedEmployerEmailTemplate");
const {NOMINATED_EMAIL_SUBJECT, API_URL, WEB_URL} = require("../email/reckonTrialEmailTemplates/constants");
const {STEP8_RECKON_TRIAL_EMAIL_SUBJECT} = require("../email/reckonTrialEmailTemplates/constants");
const {EMAIL_SUBJECT_SENT_TO_NOTIFY_CASHD_ABOUT_NEW_REGISTRATION} = require("../email/reckonTrialEmailTemplates/constants");
const { CASHD_ALERT_EMAIL_SENDER,  CASHD_ACCOUNT_DELETION_REQUEST_SUBJECT} = require("../email/parametersCompanyEmailTemplates/constants");
const {step8EmailTemplateBuilder} = require("../email/reckonTrialEmailTemplates/step8EmailTemplate");
const path = require('path');
const AuthService = require('../service/twoFactorAuthenticationService')
const OTCService = require('../service/otcService')
const { encodeBase64 } = require("../utilities/utils");
const astuteService = require('../service/astuteService')
const BusinessUnitModel = require("../models/business_unit");
const PaymentSystemModel = require("../models/payment_system");

function getToken(headers) {
    if (headers && headers.authorization) {
        var parted = headers.authorization.split(" ");
        if (parted.length === 2) {
            return parted[1];
        } else {
            return null;
        }
    } else {
        return null;
    }
}

exports.createAndSendOTC = async function (req, res) {
    const {staff_id, user_id} = req
    const {expireTime, resendsIn, mobile} = req.body

    const userId = new mongoose.Types.ObjectId(user_id)
    const staffId = new mongoose.Types.ObjectId(staff_id)

    const otcObject = await OTCService.getLatestOTC(staffId, userId);
    if (otcObject) {
        const createdDate = new Date(otcObject.created_date);
        const now = new Date();
        const subTime = now.getTime() - createdDate.getTime();
        if (subTime <= resendsIn) {
            const remainTime = resendsIn - subTime;
            return res.status(400).json({
                success: false,
                remainTimeToSend: remainTime,
                message: "Please resend OTC within " + remainTime / 1000 + "s",
                code: 400,
                errorCode: "ERROR_RESEND_MULTIPLE_TIME",
            });
        }
    }

    await OTCService.removeOTCs(staffId, userId);
    
    const otc = randomCode();
    // Send code via SMS
    var smsResult = await commonController.sendSms(
        mobile,
        otc + " is your Mumba Pay Now verification code. This code will expire in "+ expireTime / 60000 +"mins. Don't share this with anyone.",
        "MumbaPayNow"
    );
    if (smsResult.sid == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Twilio: " + smsResult.message,
            code: 400,
            errorCode: "ERROR_FROM_TWILIO",
        });
    }
    await OTCService.createOTC(otc, staffId, userId, expireTime)

    return res.json({
        success: true,
        result: null,
        message: "Get OTC successfully.",
        code: 200,
    });
};

exports.validateOTC = async function (req, res) {
    const {staff_id, user_id} = req
    const {otc} = req.body
    
    const userId = new mongoose.Types.ObjectId(user_id)
    const staffId = new mongoose.Types.ObjectId(staff_id)

    const otcObject = await OTCService.getOTC(otc, staffId, userId)
    if(otcObject){
        const now = new Date();
        const expireTime = new Date(otcObject.expire_time);
        if(now.getTime() > expireTime.getTime()){
            await OTCService.removeOTCs(staffId, userId);
            return res.status(400).json({success: false, message: 'The OTC has expired', code: 400, errorCode: "PAYMENT_VERIFICATION_CODE_EXPIRED"}); 
        } 
        await OTCService.updateOTCToValidated(otcObject._id)
        return res.json({success: true, otcID : encodeBase64(otc), message: 'The OTC has been verified successfully.', code: 200}); 
    } else {
        return res.status(400).json({success: false, message: 'The OTC is invalid.', code: 400, errorCode: "PAYMENT_VERIFICATION_CODE_INVALID"});
    }
};

exports.getMasterData = async function (req, res) {
    var settings = await Setting.findOne({});
    var data = {
        settings: settings,
    };
    if (req.query.staff_id != null) {
        var staffObj = await StaffModel.findOne({
            _id: new mongoose.Types.ObjectId(req.query.staff_id),
        });
        if (staffObj != null) {
            //Get suburbs
            var suburbs1 = await StaffModel.distinct("suburb", {
                company_id: staffObj.company_id,
                suburb: {$ne: ""},
            });
            var suburbs2 = await UnregisteredStaffModel.distinct("suburb", {
                company_id: staffObj.company_id,
                suburb: {$ne: ""},
            });
            var suburbs = suburbs1.concat(
                suburbs2.filter((item) => suburbs1.indexOf(item) < 0)
            );
            suburbs.sort();
            data["suburbs"] = suburbs;

            //Get locations
            var locations = await KeyPayLocationModel.find({
                company_id: staffObj.company_id,
            });
            data["keypay_locations"] = locations;
        }
    }
    return res.json({
        success: true,
        result: data,
        message: "Get successfully.",
        code: 200,
    });
};

exports.getWithdrawalConditions = async function (req, res) {
    if (!req.query.staff_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "staff_id" is required.',
            code: 400,
            errorCode: "REQUIRE_STAFF_ID"
        });
    }
    var staff = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.query.staff_id)});
    var data = {}
    if (staff != null) {
        var company = await CompanyModel.findOne({_id: staff.company_id})
        if (company != null) {
            // Check Hudson company to get latest fee from business unit
            if(astuteService.isHudsonCompany(company._id)){
                company.transaction_fee_value = await astuteService.getLatestWithdrawalFeeOfHudson(company, staff.business_unit_id)
            }
            data["transaction_fee_type"] = company.transaction_fee_type
            data["transaction_fee_value"] = company.transaction_fee_value
            data["min_withdrawal"] = staff.min_withdrawal
        }
    }
    return res.json({success: true, result: data, message: "Get data successfully.", code: 200});
};


exports.getPayrollAccessToken = async function (req, res) {
    if (!req.query.staff_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "staff_id" is required.',
            code: 400,
            errorCode: "REQUIRE_STAFF_ID"
        });
    }
    var accessToken = null
    var staff = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.query.staff_id)})
    if (staff != null) {
        var company = await CompanyModel.findOne({_id: staff.company_id})
        if (company != null) {
            var system = await SystemModel.findOne({_id: company.system_id})
            if (system != null) {
                switch (system.code) {
                    case "KEYPAY":
                        accessToken = await KeyPayTimesheetController.getAccessToken(system, company)
                        break

                    case "DEPUTY":
                        accessToken = await DeputyTimesheetController.getAccessToken(system, company)
                        break

                    case "XERO":
                        accessToken = await XeroTimesheetController.getAccessToken(system, company)

                        break

                    case "RECKON":
                        accessToken = await ReckonTimesheetController.getAccessToken(system, company)

                        break
                }
            }
        }
    }
    return res.json({
        success: true,
        result: accessToken,
        message: "Get access token successfully.",
        code: 200,
    });
}

exports.signup = async function (req, res) {
    var isNewCompany = 0;
    var newCompany = null;
    var companyObjectReturn = null;
    if (req.body.is_new_company) {
        if (req.body.system_id == null) {
            return res.status(400).json({
                success: false,
                result: null,
                message: 'The field "system_id" is required.',
                code: 400,
                errorCode: "REGISTER_REQUIRE_SYSTEM_ID",
            });
        }
        isNewCompany = req.body.is_new_company;
        if (req.body.new_company) {
            newCompany = req.body.new_company;
            if (newCompany.abn == null) {
                return res.status(400).json({
                    success: false,
                    result: null,
                    message: 'The field "new_company.abn" is required.',
                    code: 400,
                    errorCode: "REGISTER_REQUIRE_ABN_COMPANY",
                });
            }
            if (newCompany.company_name == null) {
                return res.status(400).json({
                    success: false,
                    result: null,
                    message: 'The field "new_company.company_name" is required.',
                    code: 400,
                    errorCode: "REGISTER_REQUIRE_COMPANY_NAME",
                });
            }
            if (newCompany.address == null) {
                return res.status(400).json({
                    success: false,
                    result: null,
                    message: 'The field "new_company.address" is required.',
                    code: 400,
                    errorCode: "REGISTER_REQUIRE_COMPANY_ADDRESS",
                });
            }
        } else {
            return res.status(400).json({
                success: false,
                result: null,
                message: 'The field "new_company" is required.',
                code: 400,
                errorCode: "REGISTER_REQUIRE_NEW_COMPANY",
            });
        }
    }
    if (!req.body.first_name) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "first_name" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_FIRSTNAME",
        });
    }
    if (!req.body.last_name) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "last_name" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_LASTNAME",
        });
    }
    if (!req.body.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_EMAIL",
        });
    }
    if (!validateEmail(req.body.email)) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Your email is invalid.",
            code: 400,
            errorCode: "REGISTER_INVALID_EMAIL",
        });
    }
    if (!req.body.mobile) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "mobile" is required.',
            code: 400,
            errorCode: "REGISTER_INVALID_MOBILE",
        });
    }
    if (!req.body.device_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "device_id" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_DEVICE_ID",
        });
    }

    if (req.body.registration_code) {
        await RegistrationModel.findOneAndRemove({
            registration_code: req.body.registration_code,
        });
    }

    var password = randomCodePassword();

    var newUser = new User();
    if (req.body.company_id) {
        newUser.company_id = new mongoose.Types.ObjectId(req.body.company_id);
    }
    var mobileCountryCode = 61;
    if (req.body.mobile_country_code != null) {
        mobileCountryCode = req.body.mobile_country_code;
    }

    newUser.first_name = req.body.first_name;
    newUser.last_name = req.body.last_name;
    (newUser.fullname =
        req.body.first_name.trim() + " " + req.body.last_name.trim()),
        (newUser.mobile = req.body.mobile);
    newUser.mobile_country_code = mobileCountryCode;
    newUser.email = req.body.email.toLowerCase();
    newUser.password = md5(password);
    newUser.birth_date = req.body.birth_date;
    newUser.address = req.body.address;
    (newUser.address_line_1 = req.body.address_line_1
        ? req.body.address_line_1
        : null),
        (newUser.address_line_2 = req.body.address_line_2
            ? req.body.address_line_2
            : null),
        (newUser.address_line_3 = req.body.address_line_3
            ? req.body.address_line_3
            : null),
        (newUser.address_line_city = req.body.address_line_city
            ? req.body.address_line_city
            : null),
        (newUser.address_line_suburb_id = req.body.address_line_suburb_id
            ? req.body.address_line_suburb_id
            : null),
        (newUser.address_line_state_id = req.body.address_line_state_id
            ? req.body.address_line_state_id
            : null),
        (newUser.address_country_id = req.body.address_country_id
            ? req.body.address_country_id
            : null);

    if (req.body.role) {
        newUser.role = req.body.role;
    }
    if (req.file && req.file.filename) {
        newUser.avatar_path = req.file.filename;
    }

    //check email/mobile
    var conditionUser = {
        email: new RegExp("^" + req.body.email.toLowerCase() + "$", "i"),
    };
    var userObject = await User.findOne(conditionUser);
    if (userObject != null) {
        if (
            req.body.system_cashd_code &&
            req.body.system_company &&
            req.body.system_company != null &&
            req.body.system_company.system_company_id != null
        ) {
            var conditionSystem = {
                code: req.body.system_cashd_code,
            };
            var system = await SystemModel.findOne(conditionSystem);
            if (system != null) {
                if(system.code == "HR3"){
                    if(!req.body.system_company?.short_code){
                        return res.status(400).json({
                            success: false,
                            result: null,
                            message: 'The field "short_code" is required.',
                            code: 400,
                            errorCode: "REGISTER_REQUIRE_COMPANY_CODE",
                        });
                    }
                }
                var conditionCompany = {
                    system_company_id: req.body.system_company.system_company_id,
                    system_id: system._id,
                };
                if(system.code == "ASTUTE" || system.code == "HR3"){
                    conditionCompany = {...conditionCompany, system_cm_cid: req.body.system_company.system_cm_cid}
                }

                var dbCompany = await CompanyModel.findOne(conditionCompany);

                if (dbCompany != null) {
                    var conditionStaff = null;
                    if (system.code == "DEPUTY") {
                        conditionStaff = {
                            company_id: dbCompany._id,
                            system_user_id: req.body.system_user.system_user_id,
                        };
                    } else {
                        conditionStaff = {
                            company_id: dbCompany._id,
                            system_user_id: req.body.system_user.system_user_id,
                            user_id: userObject._id,
                        };
                    }
                    var staffObject = await StaffModel.findOne(conditionStaff);
                    if (staffObject != null) {
                        if (system.code == "DEPUTY") {
                            return res.status(400).json({
                                success: false,
                                result: null,
                                message: "Deputy account should be linked a CashD user.",
                                code: 400,
                                errorCode: "REGISTER_DEPUTY_ACCOUNT_LINKED_ONE",
                            });
                        } else {
                            return res.status(400).json({
                                success: false,
                                result: null,
                                message: "All information is linked before.",
                                code: 400,
                                errorCode: "REGISTER_ACCOUNTS_LINKED",
                            });
                        }
                    }
                }
            }
        } else {
            return res.status(400).json({
                success: false,
                result: null,
                message: "Email already exists in system.",
                code: 400,
                errorCode: "REGISTER_EMAIL_EXISTS",
            });
        }
    }

    var staffEmployerFromOtherSystem = null;
    if (
        req.body.system_cashd_code &&
        req.body.system_company &&
        req.body.system_company != null &&
        req.body.system_company.system_company_id != null
    ) {
        //Is Deputy/Xero/Austute System
        staffEmployerFromOtherSystem = await StaffController.syncEmployerOfSystem(
            req.body.system_cashd_code,
            req.body.system_company,
            req.body.system_user
        );
        companyObjectReturn = staffEmployerFromOtherSystem.company_infor;
    } else {
        //Other system
        if (!isNewCompany) {
            if (req.body.staff_id) {
                var conditionStaff = {
                    _id: new mongoose.Types.ObjectId(req.body.staff_id),
                };
                var staffObject = await StaffModel.findOne(conditionStaff);
                if (staffObject == null) {
                    return res.status(400).json({
                        success: false,
                        result: null,
                        message: "This staff not found.",
                        code: 400,
                        errorCode: "REGISTER_STAFF_NOT_FOUND",
                    });
                }
                if (staffObject.user_id != null) {
                    return res.status(400).json({
                        success: false,
                        result: null,
                        message: "This staff is mapped to another users.",
                        code: 400,
                        errorCode: "REGISTER_STAFF_MAPPED_ANOTHER_USER",
                    });
                }
            }
            //check role -> Each company should have one employer
            if (req.body.company_id) {
                companyObjectReturn = await CompanyModel.findOne({
                    _id: new mongoose.Types.ObjectId(req.body.company_id),
                });
            }
            if (req.body.company_id && req.body.role && req.body.role == 1) {
                var conditionStaff = {
                    company_id: new mongoose.Types.ObjectId(req.body.company_id),
                    role: 1,
                };
                var staffObject = await User.findOne(conditionStaff);
                if (staffObject != null) {
                    return res.status(400).json({
                        success: false,
                        result: null,
                        message: "This company is mapped to another employer.",
                        code: 400,
                        errorCode: "REGISTER_COMPANY_MAPPED_ANOTHER_EMPLOYER",
                    });
                }
            }
        } else {
            var abnOrNameOfCompany = await CompanyModel.findOne({
                $or: [
                    {abn: newCompany.abn.trim()},
                    {name: new RegExp(newCompany.company_name, "i")},
                ],
            });
            if (abnOrNameOfCompany != null) {
                return res.status(400).json({
                    success: false,
                    result: null,
                    message: "This ABN/Company Name of company already exists in system.",
                    code: 400,
                    errorCode: "REGISTER_NAME_OR_ABN_COMPANY_EXISTS",
                });
            }

            //Add new company
            var companies = await CompanyModel.find({})
                .sort({created_date: -1})
                .limit(1);
            var code = 0;
            if (companies.length > 0) {
                code = companies[0].cashdid_code + 1;
            }
            var company = new CompanyModel();
            company.company_name = newCompany.company_name;
            company.abn = newCompany.abn;
            company.address = newCompany.address;
            company.suburb = newCompany.suburb;
            company.city = newCompany.city;
            company.state = newCompany.state;
            company.postcode = newCompany.postcode;
            company.cashdid_code = code;
            company.system_id = new mongoose.Types.ObjectId(req.body.system_id);
            var companyInfor = await company.save();
            companyObjectReturn = companyInfor;

            newUser.company_id = companyInfor._id;
            newUser.role = 1;
            company.created_date = new Date();
        }
    }

    var user = null;
    if (userObject == null) {
        //Send password to mail
        StaffController.sendMailEmployeeHasPassword(
            req.body.email,
            req.body.first_name + " " + req.body.last_name,
            companyObjectReturn.company_name,
            password
        );
        var user = await newUser.save();
    } else {
        StaffController.sendMailEmployeeNotHasPassword(
            req.body.email,
            req.body.first_name + " " + req.body.last_name,
            companyObjectReturn.company_name
        );
        user = userObject;
    }

    if (user != null) {
        //Save user_id to staff collection
        if (!isNewCompany || staffEmployerFromOtherSystem != null) {
            var staffId = new mongoose.Types.ObjectId(req.body.staff_id);
            if (staffEmployerFromOtherSystem != null) {
                staffId = staffEmployerFromOtherSystem._id;
            }
            await StaffModel.findOneAndUpdate(
                {_id: staffId},
                {
                    $set: {
                        user_id: user._id,
                    },
                }
            );
            user.staff_infor = staffEmployerFromOtherSystem;

            //create token
            var token = jwt.sign(user.toJSON(), config.SECRET_KEY, {
                expiresIn: TOKEN_EXPIRES_IN,
            });

            var refreshToken = jwt.sign(
                {user_id: user._id, device_id: req.body.device_id},
                config.REFRESH_SECRET_KEY,
                {
                    expiresIn: 31536000, //1 Y
                }
            );
            var appRefreshToken = await AppRefreshToken.findOne({
                user_id: user._id,
                device_id: req.body.device_id,
            });
            if (appRefreshToken != null) {
                await AppRefreshToken.findOneAndUpdate(
                    {_id: appRefreshToken._id},
                    {
                        $set: {
                            value: "JWT " + refreshToken,
                            last_value: "JWT " + refreshToken,
                            updated_at: new Date(),
                        },
                    }
                );
            } else {
                appRefreshToken = new AppRefreshToken();
                appRefreshToken.user_id = user._id;
                appRefreshToken.device_id = req.body.device_id;
                appRefreshToken.value = "JWT " + refreshToken;
                appRefreshToken.last_value = "JWT " + refreshToken;
                appRefreshToken.updated_at = new Date();
                appRefreshToken = await appRefreshToken.save();
            }
            var userObject = await processProfile(
                user._id,
                staffId,
                companyObjectReturn._id,
                null
            );
            return res.json({
                success: true,
                result: {
                    token: "JWT " + token,
                    refresh_token: refreshToken != null ? "JWT " + refreshToken : null,
                    user: userObject,
                },
                message: "Successful created new user.",
                code: 200,
            });
        } else {
            user.company_infor = companyObjectReturn;
            return res.json({
                success: true,
                result: user,
                message: "Successful created new user.",
                code: 200,
            });
        }
    }
    return res.status(400).json({
        success: false,
        result: null,
        message: "Created new user unsuccessful.",
        code: 200,
    });
};

exports.checkRegistrationAutoEmployee = async function (req, res) {
    if (!req.body.activation_code) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "activation_code" is required.',
            code: 400,
            errorCode: "REQUIRE_ACTIVATION_CODE",
        });
    }
    var activationCode = await ActivationCodeModel.findOne({
        activation_code: req.body.activation_code,
    });
    if (activationCode == null) {
        var staff = await StaffModel.findOne({
            from_activation_code: req.body.activation_code,
        });
        if (staff != null) {
            return res.json({
                success: true,
                result: null,
                message: "This employee already registered on CashD",
                code: 200,
            });
        }
        return res.json({
            success: false,
            result: null,
            message: "Activation Code is invalid.",
            code: 200,
            errorCode: "REQUIRE_ACTIVATION_CODE_INVALID",
        });
    }
    let businessUnit = null
    if(activationCode.staff_infor.business_unit_id){
        businessUnit = await BusinessUnitModel.findOne({_id: activationCode.staff_infor.business_unit_id})
    }
    const isHudsonCompany = await astuteService.isHudsonCompany(activationCode.company_infor.id)
    return res.json({
        success: true,
        result: { is_flexhive_company: isHudsonCompany, payroll_system_id: activationCode.staff_infor.system_employee_id, company_id: activationCode.company_infor.id},
        message: "Activation code is valid.",
        code: 200
    });
};

exports.registerAutoEmployee = async function (req, res) {
    if (!req.body.activation_code) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "activation_code" is required.',
            code: 400,
            errorCode: "REQUIRE_ACTIVATION_CODE",
        });
    }
    var activationCode = await ActivationCodeModel.findOne({
        activation_code: req.body.activation_code,
    });
    if (activationCode == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Activation Code is invalid.",
            code: 400,
            errorCode: "REQUIRE_ACTIVATION_CODE_INVALID",
        });
    }

    //Check user
    var userObject = await User.findOne({
        email: new RegExp("^" + activationCode.email.toLowerCase() + "$", "i"),
    });
    if (userObject == null) {
        var password = randomCodePassword();
        var newUser = new User();
        newUser.first_name = activationCode.first_name;
        newUser.last_name = activationCode.last_name;
        (newUser.fullname =
            activationCode.first_name + " " + activationCode.last_name),
            (newUser.mobile = activationCode.mobile);
        newUser.email = activationCode.email;
        newUser.password = md5(password);
        newUser.avatar_path = activationCode.avatar_path;
        userObject = await newUser.save();

        //Send Mail has password
        StaffController.sendMailEmployeeHasPassword(
            activationCode.email,
            activationCode.first_name.trim() + " " + activationCode.last_name.trim(),
            activationCode.company_infor.company_name,
            password
        );
    } else {
        //Send Mail has password
        StaffController.sendMailEmployeeNotHasPassword(
            activationCode.email,
            activationCode.first_name.trim() + " " + activationCode.last_name.trim(),
            activationCode.company_infor.company_name
        );
    }
    var userDBId = userObject._id;

    //Should check this staff is employer?
    var conditionEmployer = {
        company_id: activationCode.company_infor._id,
        user_id: userDBId,
        is_allow_login_other_system: 1,
    };
    var isEmployerLinkedStaff = false;
    var staffObject = await StaffModel.findOne(conditionEmployer);
    if (staffObject === null) {
        //Check this staff is employee?
        var conditionStaff = {
            company_id: activationCode.company_infor._id,
            system_employee_id: activationCode.staff_infor.system_employee_id,
            user_id: userDBId,
        };
        staffObject = await StaffModel.findOne(conditionStaff);
    } else {
        isEmployerLinkedStaff = true;
    }

    let companyObj = await CompanyModel.findOne({_id: activationCode.company_infor._id})

    if (staffObject === null) {
        var staffs = await StaffModel.find({}).sort({created_date: -1}).limit(1);
        var cashdidCode = 0;
        if (staffs.length > 0) {
            cashdidCode = staffs[0].cashdid_code + 1;
        }
        var encryptionKey = await StaffController.generateEncryptionKey();
        var newStaff = new StaffModel({
            user_id: userDBId,
            company_id: activationCode.company_infor._id,
            code: "",
            first_name: activationCode.staff_infor.first_name,
            last_name: activationCode.staff_infor.last_name,
            fullname:
                activationCode.staff_infor.first_name +
                " " +
                activationCode.staff_infor.last_name,
            alpha_sort: "",
            mobile: activationCode.staff_infor.mobile,
            phone: activationCode.staff_infor.phone,
            start_date: activationCode.staff_infor.start_date,
            address: "",
            suburb: "",
            country: "",
            email: activationCode.staff_infor.email,
            limit_allowable_percent_drawdown: companyObj.limit_allowable_percent_drawdown,
            min_withdrawal: companyObj.min_withdrawal,
            system_user_id: activationCode.staff_infor.system_user_id,
            system_employee_id: activationCode.staff_infor.system_employee_id,
            business_unit_id: activationCode.staff_infor.business_unit_id,
            cashdid_code: cashdidCode,
            cm_cid: activationCode.staff_infor.cm_cid,
            salary_wag: activationCode.staff_infor.salary_wag,
            from_activation_code: activationCode.activation_code,
            encryption_key: encryptionKey,
        });
        staffObject = await newStaff.save();
    } else {
        //Didn't update system_user_id -> It use check employer?
        let data = {
            code: "",
            first_name: activationCode.staff_infor.first_name,
            last_name: activationCode.staff_infor.last_name,
            fullname:
                activationCode.staff_infor.first_name +
                " " +
                activationCode.staff_infor.last_name,
            alpha_sort: "",
            mobile: activationCode.staff_infor.mobile,
            phone: activationCode.staff_infor.phone,
            start_date: activationCode.staff_infor.start_date,
            address: "",
            suburb: "",
            country: "",
            email: activationCode.staff_infor.email,
            system_employee_id: activationCode.staff_infor.system_employee_id,
            is_linked_employee: isEmployerLinkedStaff,
            cm_cid: activationCode.staff_infor.cm_cid,
            salary_wag: activationCode.staff_infor.salary_wag,
            business_unit_id: activationCode.staff_infor.business_unit_id
        }
        if(activationCode.system_infor.code == "ASTUTE"){
            data["system_user_id"] = activationCode.staff_infor.system_user_id
        }
        await StaffModel.findOneAndUpdate(
            {_id: staffObject._id},
            {
                $set: data,
            }
        );
    }
    //Should remove the registered employee from Unregistered Tab for all system
    var tmpStaffObj = await UnregisteredStaffModel.findOne({
        company_id: activationCode.company_infor._id,
        system_employee_id: activationCode.staff_infor.system_employee_id,
    });
    if (tmpStaffObj != null) {
        if (activationCode.system_infor.code == "KEYPAY") {
            //Update all locations from TMP staf to staff
            await StaffModel.findOneAndUpdate(
                {_id: staffObject._id},
                {
                    $set: {
                        keypay_location_ids: tmpStaffObj.keypay_location_ids,
                    },
                }
            );
        }
        //Need to remove this employee on Tmp staff collection
        await UnregisteredStaffModel.deleteMany({_id: tmpStaffObj._id});
    }
    
    switch(activationCode.system_infor.code){
        //Generate wallet, pay-period, rate automatically
        case "RECKON":
            await ReckonTimesheetController.syncDataForAnEmployee(staffObject, companyObj)
        break
        case "XERO":
            await XeroTimesheetController.syncDataForAnEmployee(staffObject, companyObj)
        break
        case "KEYPAY":
            await KeyPayTimesheetController.syncDataForAnEmployee(staffObject, companyObj)
        break
        case "DEPUTY":
            await DeputyTimesheetController.syncDataForAnEmployee(staffObject, companyObj)
        break
    }
    await ActivationCodeModel.deleteMany({_id: activationCode._id});
    return res.json({
        success: true,
        result: null,
        message: "Activated code successful.",
        code: 200,
    });
};

exports.enterActivationCode = async function (req, res) {
    if (!req.body.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "REQUIRE_EMAIL",
        });
    }
    if (!req.body.activation_code) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "activation_code" is required.',
            code: 400,
            errorCode: "REQUIRE_ACTIVATION_CODE",
        });
    }
    if (!req.body.device_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "device_id" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_DEVICE_ID",
        });
    }
    var activationCode = await ActivationCodeModel.findOne({
        email: new RegExp("^" + req.body.email.toLowerCase() + "$", "i"),
        activation_code: req.body.activation_code,
    });
    if (activationCode == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Activation Code is invalid.",
            code: 400,
            errorCode: "REQUIRE_ACTIVATION_CODE_INVALID",
        });
    }

    //Check user
    var userObject = await User.findOne({
        email: new RegExp("^" + activationCode.email.toLowerCase() + "$", "i"),
    });
    if (userObject == null) {
        var password = randomCodePassword();
        var newUser = new User();
        newUser.first_name = activationCode.first_name;
        newUser.last_name = activationCode.last_name;
        (newUser.fullname =
            activationCode.first_name + " " + activationCode.last_name),
            (newUser.mobile = activationCode.mobile);
        newUser.email = activationCode.email;
        newUser.password = md5(password);
        newUser.avatar_path = activationCode.avatar_path;
        userObject = await newUser.save();

        //Send Mail has password
        StaffController.sendMailEmployeeHasPassword(
            activationCode.email,
            activationCode.first_name.trim() + " " + activationCode.last_name.trim(),
            activationCode.company_infor.company_name,
            password
        );
    } else {
        //Send Mail has password
        StaffController.sendMailEmployeeNotHasPassword(
            activationCode.email,
            activationCode.first_name.trim() + " " + activationCode.last_name.trim(),
            activationCode.company_infor.company_name
        );
    }
    var userDBId = userObject._id;

    //Should check this staff is employer?
    var conditionEmployer = {
        company_id: activationCode.company_infor._id,
        user_id: userDBId,
        is_allow_login_other_system: 1,
    };
    var isEmployerLinkedStaff = false;
    var staffObject = await StaffModel.findOne(conditionEmployer);
    if (staffObject === null) {
        //Check this staff is employee?
        var conditionStaff = {
            company_id: activationCode.company_infor._id,
            system_employee_id: activationCode.staff_infor.system_employee_id,
            user_id: userDBId,
        };
        staffObject = await StaffModel.findOne(conditionStaff);
    } else {
        isEmployerLinkedStaff = true;
    }
    if (staffObject === null) {
        var staffs = await StaffModel.find({}).sort({created_date: -1}).limit(1);
        var cashdidCode = 0;
        if (staffs.length > 0) {
            cashdidCode = staffs[0].cashdid_code + 1;
        }
        var encryptionKey = await StaffController.generateEncryptionKey();
        var newStaff = new StaffModel({
            user_id: userDBId,
            company_id: activationCode.company_infor._id,
            code: "",
            first_name: activationCode.staff_infor.first_name,
            last_name: activationCode.staff_infor.last_name,
            fullname:
                activationCode.staff_infor.first_name +
                " " +
                activationCode.staff_infor.last_name,
            alpha_sort: "",
            mobile: activationCode.staff_infor.mobile,
            phone: activationCode.staff_infor.phone,
            start_date: activationCode.staff_infor.start_date,
            address: "",
            suburb: "",
            country: "",
            email: activationCode.staff_infor.email,
            system_user_id: activationCode.staff_infor.system_user_id,
            system_employee_id: activationCode.staff_infor.system_employee_id,
            cashdid_code: cashdidCode,
            cm_cid: activationCode.staff_infor.cm_cid,
            salary_wag: activationCode.staff_infor.salary_wag,
            encryption_key: encryptionKey,
        });
        staffObject = await newStaff.save();
    } else {
        //Didn't update system_user_id -> It use check employer?
        await StaffModel.findOneAndUpdate(
            {_id: staffObject._id},
            {
                $set: {
                    code: "",
                    first_name: activationCode.staff_infor.first_name,
                    last_name: activationCode.staff_infor.last_name,
                    fullname:
                        activationCode.staff_infor.first_name +
                        " " +
                        activationCode.staff_infor.last_name,
                    alpha_sort: "",
                    mobile: activationCode.staff_infor.mobile,
                    phone: activationCode.staff_infor.phone,
                    start_date: activationCode.staff_infor.start_date,
                    address: "",
                    suburb: "",
                    country: "",
                    email: activationCode.staff_infor.email,
                    system_employee_id: activationCode.staff_infor.system_employee_id,
                    is_linked_employee: isEmployerLinkedStaff,
                    cm_cid: activationCode.staff_infor.cm_cid,
                    salary_wag: activationCode.staff_infor.salary_wag,
                },
            }
        );
    }
    if (
        activationCode.system_infor.code == "KEYPAY" ||
        activationCode.system_infor.code == "XERO" ||
        activationCode.system_infor.code == "DEPUTY" ||
        activationCode.system_infor.code == "RECKON"
    ) {
        var tmpStaffObj = await UnregisteredStaffModel.findOne({
            company_id: activationCode.company_infor._id,
            system_employee_id: activationCode.staff_infor.system_employee_id,
        });
        if (tmpStaffObj != null) {
            if (activationCode.system_infor.code == "KEYPAY") {
                //Update all locations from TMP staf to staff
                await StaffModel.findOneAndUpdate(
                    {_id: staffObject._id},
                    {
                        $set: {
                            keypay_location_ids: tmpStaffObj.keypay_location_ids,
                        },
                    }
                );
            }
            //Need to remove this employee on Tmp staff collection
            await UnregisteredStaffModel.deleteMany({_id: tmpStaffObj._id});
        }
    }
    await ActivationCodeModel.deleteMany({_id: activationCode._id});

    //create token
    var token = jwt.sign(userObject.toJSON(), config.SECRET_KEY, {
        expiresIn: TOKEN_EXPIRES_IN,
    });

    var refreshToken = jwt.sign(
        {user_id: userObject._id, device_id: req.body.device_id},
        config.REFRESH_SECRET_KEY,
        {
            expiresIn: 31536000, //1 Y
        }
    );
    var appRefreshToken = await AppRefreshToken.findOne({
        user_id: userObject._id,
        device_id: req.body.device_id,
    });
    if (appRefreshToken != null) {
        await AppRefreshToken.findOneAndUpdate(
            {_id: appRefreshToken._id},
            {
                $set: {
                    value: "JWT " + refreshToken,
                    last_value: "JWT " + refreshToken,
                    updated_at: new Date(),
                },
            }
        );
    } else {
        appRefreshToken = new AppRefreshToken();
        appRefreshToken.user_id = userObject._id;
        appRefreshToken.device_id = req.body.device_id;
        appRefreshToken.value = "JWT " + refreshToken;
        appRefreshToken.last_value = "JWT " + refreshToken;
        appRefreshToken.updated_at = new Date();
        appRefreshToken = await appRefreshToken.save();
    }
    var userObject = await processProfile(
        userObject._id,
        staffObject._id,
        staffObject.company_id,
        null
    );

    return res.json({
        success: true,
        result: {
            token: "JWT " + token,
            refresh_token: refreshToken != null ? "JWT " + refreshToken : null,
            user: userObject,
        },
        message: "Activated code successful.",
        code: 200,
    });
};

exports.xeroEmployerLinkStaff = async function (req, res) {
    if (!req.body.staff_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "staff_id" is required.',
            code: 400,
            errorCode: "REQUIRE_STAFF_ID",
        });
    }
    if (!req.body.staff) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "staff" is required.',
            code: 400,
            errorCode: "REQUIRE_STAFF",
        });
    }

    //Check staff
    var staffDb = await StaffModel.findOne({
        _id: new mongoose.Types.ObjectId(req.body.staff_id),
    });
    if (staffDb == null || staffDb.is_allow_login_other_system != 1) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "This staff is not employer.",
            code: 400,
            errorCode: "REQUIRE_STAFF_NOT_EMPLOYER",
        });
    }

    var staffObject = req.body.staff;
    //Check this employer is registered / not
    var staff = await StaffModel.findOne({
        company_id: staffDb.company_id,
        system_employee_id: staffObject.system_employee_id,
        is_allow_login_other_system: 0,
    });
    if (staff != null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "This staff is linked another user on CashD.",
            code: 400,
            errorCode: "REQUIRE_STAFF_LINKED_ANOTHER",
        });
    }

    //Check and add pay template from xero
    var arrSalaryEarningsRate = new Array();
    var companyObj = await CompanyModel.findOne({_id: staffDb.company_id});
    var systemObj = await SystemModel.findOne({_id: companyObj.system_id});
    if (
        systemObj != null &&
        systemObj.code === "XERO" &&
        companyObj.system_refresh_token != null
    ) {
        let headers = {
            Authorization: companyObj.system_base64_authentication,
            "Content-Type": "application/x-www-form-urlencoded",
        };
        let body = {
            grant_type: "refresh_token",
            refresh_token: companyObj.system_refresh_token,
        };
        var formData = querystring.stringify(body);
        let urlRefreshToken = "https://identity.xero.com/connect/token";
        var refreshTokenResult = await new Promise((resolve, reject) => {
            request(
                {
                    url: urlRefreshToken,
                    method: "POST",
                    headers: headers,
                    body: formData,
                },
                function (error, res, body) {
                    if (!error) {
                        resolve(body);
                    } else {
                        reject(error);
                    }
                }
            );
        }).catch((error) => {
        });

        if (refreshTokenResult != null) {
            var refreshTokenJson = JSON.parse(refreshTokenResult);
            if (refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
                //Update new refresh token for company
                await CompanyModel.findOneAndUpdate(
                    {_id: companyObj._id},
                    {
                        $set: {
                            system_refresh_token: refreshTokenJson.refresh_token,
                        },
                    }
                );

                var newAccessToken = refreshTokenJson.access_token;
                let headers = {
                    Authorization: "Bearer " + newAccessToken,
                    Accept: "application/json",
                    "Xero-tenant-id": companyObj.system_tenant_id,
                };
                //Get pay items list
                var urlPayItemList = "https://api.xero.com/payroll.xro/1.0/PayItems";
                var payItemListJson = await XeroTimesheetController.requestXeroApi(
                    urlPayItemList,
                    headers
                );

                var urlEmployeesDetail =
                    "https://api.xero.com/payroll.xro/1.0/Employees/" +
                    staffObject.system_employee_id;
                var employeesDetailJson = await XeroTimesheetController.requestXeroApi(
                    urlEmployeesDetail,
                    headers
                );
                if (
                    employeesDetailJson != null &&
                    employeesDetailJson.Employees != null &&
                    employeesDetailJson.Employees.length > 0
                ) {
                    var employeeDetail = employeesDetailJson.Employees[0];
                    if (
                        employeeDetail.PayTemplate != null &&
                        employeeDetail.PayTemplate.EarningsLines != null
                    ) {
                        for (
                            var k = 0;
                            k < employeeDetail.PayTemplate.EarningsLines.length;
                            k++
                        ) {
                            var earningsLine = employeeDetail.PayTemplate.EarningsLines[k];
                            //Check to get earningRate detail
                            if (
                                payItemListJson != null &&
                                payItemListJson.PayItems != null &&
                                payItemListJson.PayItems.EarningsRates != null
                            ) {
                                console.log(payItemListJson.PayItems.EarningsRates);
                                for (
                                    var k = 0;
                                    k < payItemListJson.PayItems.EarningsRates.length;
                                    k++
                                ) {
                                    var earningRate = payItemListJson.PayItems.EarningsRates[k];
                                    if (
                                        earningRate.EarningsRateID == earningsLine.EarningsRateID
                                    ) {
                                        if (earningsLine.CalculationType == "ANNUALSALARY") {
                                            var salaryEarningsRate = {};
                                            salaryEarningsRate.earnings_rate_id =
                                                earningRate.EarningsRateID;
                                            salaryEarningsRate.name = earningRate.Name;
                                            salaryEarningsRate.account_code = earningRate.AccountCode;
                                            salaryEarningsRate.earnings_type =
                                                earningRate.EarningsType;
                                            salaryEarningsRate.annual_salary =
                                                earningsLine.AnnualSalary;
                                            salaryEarningsRate.calculation_type =
                                                earningsLine.CalculationType;
                                            salaryEarningsRate.number_of_units_per_week =
                                                earningsLine.NumberOfUnitsPerWeek;
                                            arrSalaryEarningsRate.push(salaryEarningsRate);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    //Don't update system_user_id -> It use to check employer is/not registered
    await StaffModel.findOneAndUpdate(
        {_id: staffDb._id},
        {
            $set: {
                first_name: staffObject.first_name,
                last_name: staffObject.last_name,
                fullname: staffObject.first_name + " " + staffObject.last_name,
                mobile: staffObject.mobile,
                phone: staffObject.phone,
                start_date: staffObject.start_date,
                email: staffObject.email,
                system_employee_id: staffObject.system_employee_id,
                xero_salary_earnings_rates: arrSalaryEarningsRate,
                cm_cid: staffObject.cm_cid,
                is_linked_employee: true,
            },
        }
    );

    //Create pay period for employer
    if (
        staffObject.payrollCalendarID != null &&
        staffObject.payrollCalendarID.length > 0
    ) {
        var conditionPayrollCalendar = {
            company_id: staffDb.company_id,
            PayrollCalendarID: staffObject.payrollCalendarID,
        };
        var payRollCalendar = await PayrollCalendarModel.findOne(
            conditionPayrollCalendar
        );
        if (payRollCalendar != null) {
            //Update to staff
            await StaffModel.findOneAndUpdate(
                {_id: staffDb._id},
                {
                    $set: {
                        xero_pay_calendar_id: payRollCalendar._id,
                    },
                }
            );

            //Get current period
            var today = new Date();
            today.setUTCHours(0, 0, 0, 0);
            var conditionPeriod = {
                company_id: staffDb.company_id,
                start_date: {$lte: today},
                end_date: {$gte: today},
                xero_pay_calendar_id: payRollCalendar._id,
            };
            var payPeriod = await PayPeriod.findOne(conditionPeriod);
            if (payPeriod != null) {
                var conditionPayCalculate = {
                    pay_period_id: payPeriod._id,
                    staff_id: staffDb._id,
                };
                var payCalculate = await PayCalculate.findOne(conditionPayCalculate);
                if (payCalculate == null) {
                    var newPayCalculate = new PayCalculate({
                        pay_period_id: payPeriod._id,
                        staff_id: staffDb._id,
                    });
                    await newPayCalculate.save();
                }
            }
        }
    }

    var staffDb = await StaffModel.findOne({
        _id: new mongoose.Types.ObjectId(req.body.staff_id),
    });
    if (staffDb != null && staffDb.xero_pay_calendar_id != null) {
        staffDb.xero_pay_calendar = await XeroPayrollCalendarModel.findOne({
            _id: staffDb.xero_pay_calendar_id,
        });
    } else {
        staffDb.xero_pay_calendar = null;
    }

    if (
        systemObj != null &&
        (systemObj.code === "KEYPAY" ||
            systemObj.code === "XERO" ||
            systemObj.code === "DEPUTY" ||
            systemObj.code === "RECKON")
    ) {
        var tmpStaffObj = await UnregisteredStaffModel.findOne({
            company_id: companyObj._id,
            system_employee_id: staffDb.system_employee_id,
        });
        if (tmpStaffObj != null) {
            if (systemObj.code === "KEYPAY") {
                //Update all locations from TMP staf to staff
                await StaffModel.findOneAndUpdate(
                    {_id: staffDb._id},
                    {
                        $set: {
                            keypay_location_ids: tmpStaffObj.keypay_location_ids,
                        },
                    }
                );
            }
            //Need to remove this employee on Tmp staff collection
            await UnregisteredStaffModel.deleteMany({_id: tmpStaffObj._id});
        }
    }
    return res.json({
        success: true,
        result: staffDb,
        message: "Link employer successfully.",
        code: 200,
    });
};

exports.getStaffsOfCompany = async function (req, res) {
    if (!req.query.company_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "company_id" is required.',
            code: 400,
            errorCode: "REQUIRE_DEPUTY_COMPANY_ID",
        });
    }
    // var staffs = await StaffModel.find({"company_id": new mongoose.Types.ObjectId(req.query.company_id)})
    var staffs = await StaffModel.aggregate([
        {
            $match: {
                company_id: new mongoose.Types.ObjectId(req.query.company_id),
                is_allow_login_other_system: {$ne: 1},
            },
        },
        {
            $lookup: {
                from: "users",
                localField: "user_id",
                foreignField: "_id",
                as: "user",
            },
        },
        {$unwind: "$user"},
        {
            $project: {
                "user.password": 0,
            },
        },
    ]);
    return res.json({
        success: true,
        result: staffs,
        message: "Get staffs successful.",
        code: 200,
    });
};

exports.getAllStaffsOfCompany = async function (req, res) {
    if (!req.query.company_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "company_id" is required.',
            code: 400,
            errorCode: "REQUIRE_DEPUTY_COMPANY_ID",
        });
    }
    if (!req.query.staff_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "staff_id" is required.',
            code: 400,
            errorCode: "REQUIRE_DEPUTY_STAFF_ID",
        });
    }

    var staffs = await StaffModel.aggregate([
        {
            $match: {
                $or: [
                    {
                        company_id: new mongoose.Types.ObjectId(req.query.company_id),
                        is_allow_login_other_system: {$ne: 1},
                    },
                    {
                        _id: new mongoose.Types.ObjectId(req.query.staff_id),
                    },
                ],
            },
        },
        {
            $lookup: {
                from: "users",
                localField: "user_id",
                foreignField: "_id",
                as: "user",
            },
        },
        {$unwind: "$user"},
        {
            $project: {
                "user.password": 0,
            },
        },
    ]);
    return res.json({
        success: true,
        result: staffs,
        message: "Get staffs successful.",
        code: 200,
    });
};

exports.searchStaffsOfCompanyKeyPay = async function (req, res) {
    if (!req.body.company_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "company_id" is required.',
            code: 400,
            errorCode: "REQUIRE_DEPUTY_COMPANY_ID",
        });
    }
    if (!req.body.staff_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "staff_id" is required.',
            code: 400,
            errorCode: "REQUIRE_DEPUTY_STAFF_ID",
        });
    }
    if (req.body.type == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "type" is required.(0: registered, 1: unregistered)',
            code: 400,
            errorCode: "REQUIRE_TYPE",
        });
    }

    var staff = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.body.staff_id)})
    var filters = {};
    var supportFilters = {is_admin: 1, is_support: true};
    if (req.body.keyword != null) {
        filters = {
            $or: [
                {fullname: new RegExp(req.body.keyword, "i")},
                {email: new RegExp(req.body.keyword, "i")},
            ],
        };
        supportFilters = {
            is_admin: 1,
            is_support: true,
            $or: [
                {fullname: new RegExp(req.body.keyword, "i")},
                {email: new RegExp(req.body.keyword, "i")},
            ],
        };
    }
    if (req.body.location_id != null && req.body.location_id.length > 0) {
        var arrIds = Array();
        arrIds.push(new mongoose.Types.ObjectId(req.body.location_id));
        filters["keypay_location_ids"] = {$in: arrIds};
    }
    if (req.body.state != null && req.body.state.length > 0) {
        filters["suburb"] = new RegExp(
            "^" + req.body.state.toLowerCase() + "$",
            "i"
        );
    }
    var page = 0, pageSize = 1000;

    if (req.body.page != null && req.body.page_size != null) {
        page = parseInt(req.body.page);
        pageSize = parseInt(req.body.page_size);
    }

    var company = await CompanyModel.findOne({_id: new mongoose.Types.ObjectId(req.body.company_id)})
    var isAllowChat = company.chat_type != null && (company.chat_type == "EMPLOYEES_IN_COMPANY" || company.chat_type == "EMPLOYEE_TO_BOTH")
    if (req.body.type == 0) {
        //Registered
        var registeredStaffs = await StaffModel.aggregate([
            {
                $match: {
                    $and: [
                        {
                            company_id: new mongoose.Types.ObjectId(req.body.company_id),
                            $or: [
                                {
                                    is_allow_login_other_system: 0,
                                },
                                {
                                    is_allow_login_other_system: 1,
                                    is_support: true
                                },
                                {
                                    _id: new mongoose.Types.ObjectId(req.body.staff_id),
                                },
                            ],
                        },
                        filters,
                    ],
                },
            },
            {
                $lookup: {
                    from: "keypay_locations",
                    let: {keypay_location_ids: "$keypay_location_ids"},
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        {
                                            $in: ["$_id", "$$keypay_location_ids"],
                                        },
                                    ],
                                },
                            },
                        },
                    ],
                    as: "keypay_locations",
                },
            },
            {
                $lookup: {
                    from: "users",
                    localField: "user_id",
                    foreignField: "_id",
                    as: "user",
                },
            },
            {$unwind: "$user"},
            {$sort: {is_support: -1, fullname: 1}},
            {
                $project: {
                    "user.password": 0,
                },
            },
            {$addFields: {is_allow_chat: isAllowChat}},
            {$skip: page * pageSize},
            {$limit: pageSize},
        ]);
        if (page == 0) {
            if (company != null && (company.chat_type == null || company.chat_type == "EMPLOYEE_TO_CASHD" || company.chat_type == "EMPLOYEE_TO_BOTH")) {
                var supports = await User.find(supportFilters);
                for (var i = 0; i < supports.length; i++) {
                    supports[i].is_allow_chat = true
                    registeredStaffs.splice(0, 0, supports[i]);
                }
            }
        }
    } else if (req.body.type == 1) {
        // Un-register
        var unregisteredStaffs = await UnregisteredStaffModel.aggregate([
            {
                $match: {
                    $and: [
                        {
                            company_id: new mongoose.Types.ObjectId(req.body.company_id),
                        },
                        filters,
                    ],
                },
            },
            {
                $lookup: {
                    from: "keypay_locations",
                    let: {keypay_location_ids: "$keypay_location_ids"},
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        {
                                            $in: ["$_id", "$$keypay_location_ids"],
                                        },
                                    ],
                                },
                            },
                        },
                    ],
                    as: "keypay_locations",
                },
            },
            {$sort: {fullname: 1}},
            {
                $lookup: {
                    from: "activation_codes",
                    let: {
                        company_id: "$company_id",
                        system_employee_id: "$system_employee_id",
                    },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        {
                                            $eq: ["$company_infor._id", "$$company_id"],
                                        },
                                        {
                                            $eq: [
                                                "$staff_infor.system_employee_id",
                                                "$$system_employee_id",
                                            ],
                                        },
                                    ],
                                },
                            },
                        },
                    ],
                    as: "activation_codes",
                },
            },
            {$addFields: {is_invited: {$size: "$activation_codes"}}},
            {$addFields: {is_allow_chat: false}},
            {$skip: page * pageSize},
            {$limit: pageSize},
        ]);
    } else if (req.body.type == 2) {
        //Only get employers and supervisor is support
        var staffConditions = {
            company_id: new mongoose.Types.ObjectId(req.body.company_id),
            $or: [
                {
                    is_allow_login_other_system: 1,
                },
                {
                    role: "SUPERVISOR",
                    is_support: true
                }
            ]
        }
        if (staff != null && staff.role === "SUPERVISOR") {
            //If supervisor logins, need to return all employees for his managing
            staffConditions = {company_id: new mongoose.Types.ObjectId(req.body.company_id)}
        }
        var employerStaffs = await StaffModel.aggregate([
            {
                $match: {
                    $and: [
                        staffConditions
                        ,
                        filters,
                    ],
                },
            },
            {
                $lookup: {
                    from: "keypay_locations",
                    let: {keypay_location_ids: "$keypay_location_ids"},
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        {
                                            $in: ["$_id", "$$keypay_location_ids"],
                                        },
                                    ],
                                },
                            },
                        },
                    ],
                    as: "keypay_locations",
                },
            },
            {
                $lookup: {
                    from: "users",
                    localField: "user_id",
                    foreignField: "_id",
                    as: "user",
                },
            },
            {$unwind: "$user"},
            {$sort: {is_support: -1, fullname: 1}},
            {
                $project: {
                    "user.password": 0,
                },
            },
            {$addFields: {is_allow_chat: isAllowChat}},
            {$skip: page * pageSize},
            {$limit: pageSize},
        ]);

        if (page == 0) {
            if (company != null && (company.chat_type == null || company.chat_type == "EMPLOYEE_TO_CASHD" || company.chat_type == "EMPLOYEE_TO_BOTH")) {
                var supports = await User.find(supportFilters);
                for (var i = 0; i < supports.length; i++) {
                    supports[i].is_allow_chat = true
                    employerStaffs.splice(0, 0, supports[i]);
                }
            }
        }
    }
    return res.json({
        success: true,
        result: {
            registered: registeredStaffs,
            unRegistered: unregisteredStaffs,
            employers: employerStaffs,
        },
        message: "Get staffs successful.",
        code: 200,
    });
};

exports.getAllEmployersOfUser = async function (req, res) {
    var staffs = await StaffModel.aggregate([
        {
            $match: {
                user_id: req.user_id,
                is_allow_login_other_system: 1,
            },
        },
        {
            $lookup: {
                from: "companies",
                localField: "company_id",
                foreignField: "_id",
                as: "company_infor",
            },
        },
        {
            $lookup: {
                from: "systems",
                localField: "company_infor.system_id",
                foreignField: "_id",
                as: "system_infor",
            },
        },
        {$unwind: "$company_infor"},
        {$unwind: "$system_infor"},
    ]);
    return res.json({
        success: true,
        result: staffs,
        message: "Get all employers successful.",
        code: 200,
    });
};

exports.encryptPassword = async function (req, res) {
    var salt = await new Promise((resolve, reject) => {
        bcrypt.genSalt(10, function (err, salt) {
            if (err) reject(err);
            resolve(salt);
        });
    });
    var hashedPassword = await new Promise((resolve, reject) => {
        bcrypt.hash("123456", salt, null, function (err, hash) {
            if (err) reject(err);
            resolve(hash);
        });
    });
    return res.json({
        success: true,
        result: hashedPassword,
        message: "new password.",
        code: 200,
    });
};

var dateFormat = require("dateformat");
var pushNotification = require("../config/pushNotification");

var commonController = require("../controllers/commonController");

// var ReverseMd5 = require('reverse-md5')

function sleep(ms) {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}

var bankInforController = require("./bankInforController");
var CommonController = require("./commonController");
var LenderModel = require("../models/lender");
exports.sendPush = async function (req, res) {
    // var lenders = await LenderModel.find({})
    // await bankInforController.syncMonoovaTransactionsFuntion(lenders, false)

    var lastPayRun = new Date("2021-03-14T00:00:00");
    var startDate = lastPayRun.addDays(1);
    var today = new Date("2021-03-29T23:00:01");

    var diffTime = today.getTime() - startDate.getTime();
    var diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    if (diffTime > 0) {
        diffDays = diffDays - 1;
    }

    var startNewPeriod = null;
    var endNewPeriod = null;

    // 2 Weeks
    var totalDaysOfPeriod = 7 * 2;
    var divDays = parseInt(diffDays / totalDaysOfPeriod);
    if (diffTime < 0) {
        divDays = divDays - 1;
    }
    startNewPeriod = startDate.addDays(divDays * totalDaysOfPeriod).getTime();
    endNewPeriod = startDate
        .addDays(divDays * totalDaysOfPeriod + totalDaysOfPeriod - 1)
        .getTime();

    // startNewPeriod = new Date("2021-03-29T15:00:00").getTime()
    // endNewPeriod = new Date(startNewPeriod).addDays(totalDaysOfPeriod - 1).getTime()

    console.log(new Date(startNewPeriod));
    console.log(new Date(endNewPeriod));

    // var liveApiKey = await CommonController.encryption("NkySbgsHatk2KDUA", "cadb665f-364b-46bb-a1c7-955f7fdc5e32")
    // console.log(liveApiKey)
    // var result = await commonController.sendSms("+84973354359", "Your Verification CashD code is: 098891")
    // console.log(result)
    // req.setTimeout(6000)
    // console.log("started");
    // await sleep(5000)
    // var hash = await commonController.encrypt("abc")
    // var text = await commonController.decrypt(hash)
    // console.log(hash);
    // console.log(text);
    // console.log(new Date("2020-11-30T02:30:00+00:00"));
    // var hash = await commonController.encryption("A85a1561566z111Z", "abc")
    // console.log(hash);
    // console.log(await commonController.decryption("A85a1561566z111Z", hash))

    // var bank = "12345"
    // if(bank.length > 4) {
    //     var asterisk = ""
    //     for(var t = 0; t < bank.length - 4; t++) {
    //         asterisk += "*"
    //     }
    //     bank = bank.replace(bank.substring(0, bank.length - 4), asterisk)
    // }
    // console.log(bank)

    // var reverseMd5 = ReverseMd5({
    //   lettersUpper: false,
    //   lettersLower: true,
    //   numbers: true,
    //   special: false,
    //   whitespace: true,
    //   maxLen: 12
    // })

    // var data = reverseMd5('e10adc3949ba59abbe56e057f20f883e')//123456
    // console.log(data.str)
    // var data2 = reverseMd5('4feeb5ed932713f070f757660abd397c')//Dang1212@!#$%^&*_
    // console.log(data2.str)

    // commonController.sendSms("+84973354354", "Hello Men")
    // console.log(new Date("2020-08-02T00:00:00.000Z").toISOString().substr(0,19))
    // console.log(new Date("2020-08-02T00:00:00.000Z").toDateString())
    // console.log(new Date("2020-08-02T00:00:00.000Z").toTimeString())
    // var subject = 'Get Paid Today with CashD'
    // var body = `<html>
    //               <head>
    //               </head>
    //               <body>
    //                   <p class="browsehappy">You are using an <strong>outdated</strong> browser. Please <a href="#">upgrade your browser</a> to improve your experience.</p>
    //                   <div style="width: 600px; margin-left: auto; margin-right: auto; font-family: sans-serif;">
    //                       <div style="background-color: rgb(13, 158, 248); height: 60px;"><img style="width: 40px; margin-top: 10px; margin-left: 5px;" src="https://api.cashd.co:3002/images/ic_logo_app.png" alt=""></div>
    //                       <div style="height: 400px;">
    //                           <img style="width: 100%; height: 100%; object-fit: contain; margin-top: 20px;" src="https://api.cashd.co:3002/images/login.png" alt="">
    //                       </div>
    //                       <p style="margin-top: 40px;">Hi <b>Graham</b></p>
    //                       <p style="line-height: 1.7;">Welcome to <b>Demo Company</b>. We're happy to have you! Just click on the button to start filling out your new starter details.</p>
    //                       <a style="width: 330px;
    //                       margin-left: auto;
    //                       margin-right: auto;
    //                       height: 55px;
    //                       background-color:rgb(8 135 214);
    //                       display: block;
    //                       border-radius: 6px;
    //                       text-align: center;
    //                       line-height: 55px;
    //                       font-size: 20px;
    //                       color: #fff;
    //                       text-decoration: none;
    //                       margin-top: 40px; margin-bottom: 40px;" href="https://cashd.co/auto-registration">Get started</a>
    //                       <p><strong>Thanks,</strong></p>
    //                       <p>Cashd Support Team</p>
    //                   </div>
    //               </body>
    //             </html>`

    // await sendSmtpEmail("dcm.it.bkdn@gmail.com", subject, body)
    // user: "dcm.it.bkdn@gmail.com",
    // clientId: "42652623713-isrkkq6m5jkghg20va4b30s4cck2k256.apps.googleusercontent.com",
    // clientSecret: "HbV60DcUUXr5CI8B39iatgxP",
    // refreshToken: "1//04VKhAtpGmgkGCgYIARAAGAQSNwF-L9IrF-WX4_MVmK814ib3Re62FVyvZ1MAbQMaW6yA2plHdcO0igFIaH4l9T9znt3PwUqP_Cg",
    // console.log(new Date("2020-10-02T00:00:00+07:00".substr(0, 10)))
    // oauth2Client.setCredentials({
    //   refresh_token: "1//0frkqNFqi4m1bCgYIARAAGA8SNwF-L9IrQTZOhN2YjrUR7rW6sUb781PhKf_ekyRR9aO8CrZ6nBMURzc9ooc4E-y-QP2cTKXcoX0"
    // });
    // const accessToken = oauth2Client.getAccessToken()
    // const smtpTransport = nodemailer.createTransport({
    //     service: "gmail",
    //     auth: {
    //         type: "OAuth2",
    //         user: "hoozanga@gmail.com",
    //         clientId: "1038665095166-jkhvgptibc657cgfvjddkbrm3tne5t93.apps.googleusercontent.com",
    //         clientSecret: "ECUB8oWfO7QurgPC9zGgoHQP",
    //         refreshToken: "1//0frkqNFqi4m1bCgYIARAAGA8SNwF-L9IrQTZOhN2YjrUR7rW6sUb781PhKf_ekyRR9aO8CrZ6nBMURzc9ooc4E-y-QP2cTKXcoX0",
    //         accessToken: accessToken
    //     },
    //     tls: {
    //       rejectUnauthorized: false
    //     }
    // });
    // const mailOptions = {
    //     from: "noreply@cashd.com.au",
    //     to: ["dcmen4@yopmail.com", "dcmen5@yopmail.com"],
    //     subject: "Node.js Email with Secure OAuth",
    //     generateTextFromHTML: true,
    //     html: 'Dear '+'<strong> Thuan </strong>' + ',' +'<hr>'+
    //     'You have been added to company companyName.' +'<br>'+
    //     'From now on, during your login, select companyName to access your timesheet data.<br><br>' +
    //     'Get started now and try getting paid instantly today!' +
    //     '<hr>'+
    //     'Thanks and Regards.<br>' +
    //     'The CashD Support Team.<br><br>' +
    //     'This email and any attachment is confidential. If you are not the intended recipient, please delete this message. CashD Pty Ltd does not guarantee the integrity of any emails or attachments. For important disclosures and information about the incorporation and regulated status of CashD Pty Ltd please see: https://cashd.com.au/terms-conditions'
    // };

    // var mailResult = await new Promise((resolve, reject) => {
    //             smtpTransport.sendMail(mailOptions, (error, response) => {
    //               if (!error) {
    //                 resolve(response);
    //               } else {
    //                   reject(error);
    //               }
    //               smtpTransport.close();
    //             });
    // }).catch((error) => {

    // });
    // console.log(mailResult)

    // console.log("sada!#@!#".replace(/[^a-zA-Z0-9]/g,'_'))
    //General default period by payroll calendar ID
    // var startDate = new Date("2020-08-02T00:00:00.000Z")
    // var today = new Date()
    // var diffTime = today.getTime() - startDate.getTime();
    // var diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    // if(diffTime > 0){
    //     diffDays = diffDays - 1
    // }

    // var startNewPeriod = null
    // var endNewPeriod = null
    // if(payRollCalendar.CalendarType === "WEEKLY"){
    //     // Week

    // var divDays = parseInt(diffDays/7)
    // if(diffTime < 0){
    //   divDays = divDays - 1
    // }
    // startNewPeriod = startDate.addDays(divDays*7).getTime()
    // endNewPeriod = startDate.addDays(divDays*7 + 6).getTime()

    // return res.json({startNewPeriod: new Date(startNewPeriod), endNewPeriod : new Date(endNewPeriod)});
    // } else if(payRollCalendar.CalendarType === "FORTNIGHTLY"){
    // 2 Weeks

    // var totalDaysOfPeriod = 7 * 2
    // var divDays = parseInt(diffDays/totalDaysOfPeriod)
    // if(diffTime < 0){
    //     divDays = divDays - 1
    // }
    // startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
    // endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()

    // } else if(payRollCalendar.CalendarType === "FOURWEEKLY"){
    //     // 4 Weeks
    //     var totalDaysOfPeriod = 7 * 4
    //     var divDays = parseInt(diffDays/totalDaysOfPeriod)
    //     startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
    //     endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
    // } else if(payRollCalendar.CalendarType === "MONTHLY"){
    //     // month

    // var divMonths = monthDiff(today, startDate)

    //     startNewPeriod = startDate.addMonths(divMonths).getTime()
    //     startDate.addMonths(1)
    //     endNewPeriod = startDate.addDays(-1)

    // }

    // pushNotification.sendNotifications()
    // var employers = await StaffModel.find({is_allow_login_other_system: 1}, {_id : 1})
    // var employerIds = new Array()
    // for (var i = 0; i < employers.length; i++){
    //     employerIds.push(employers[i]._id)
    // }
    // var arrayTokens = new Array()
    // var tokens = await DeviceModel.find({staff_id: {$in : employerIds}}, {device_token : 1, _id : 0})
    // for (var i = 0; i < tokens.length; i++){
    //     arrayTokens.push(tokens[i].device_token)
    // }

    //Send push
    // var timesheetId = await CompanyModel.findOne({})
    // await pushNotification.sendNotifications(["ffjWnTAtGI0:APA91bFlPEy51LVaNCW70ycK-iVG629UmFCwSUZldjpNKaDVkUYOHJA0AISZEFyLdKqrXEft8nYZdgaWpV4GvsX8gZKyBVQ6m-cUU8BMMAdlEq7NaGMJOrUL-GrjEdtEmhZzDRcIYnsg"], "XERO", "Men Dang", "SEND_NEW_TIMESHEET_REQUEST", "20/12/2019", "", timesheetId.id)

    //   var today = new Date();
    //   today.setUTCHours(0, 0, 0, 0)
    //   var conditionPeriod = {
    //     "company_id": new mongoose.Types.ObjectId("5ddba0c8359b521b4ca78005"),
    //     "start_date":  {$lte: today},
    //     "end_date":  {$gte: today}
    // }
    // var payPeriod = await PayPeriod.findOne(conditionPeriod)

    // return res.json({success : true, data: {diffTime: diffTime, diffDays: diffDays, startNewPeriod : new Date(startNewPeriod), endNewPeriod: new Date(endNewPeriod)}});

    // var json = JSON.parse("{\"ab\" : \"cd\"}")
    // json.a = 1

    // var date = "/Date(0131312314+10:00)/"
    // date = date.replace("/Date(", '').replace(")/", '')
    // if(date.indexOf("+") > -1) {
    //     date = date.substring(0, date.indexOf("+"))
    // }

    // var arrs = new Array()
    // Object.keys(map).forEach(key => {
    //   arrs.push(map[key])
    // })

    // var url = "https://f49a3e3b-68db-4fcf-aca3-df6342a77ad4:@api.m-pay.com.au/financial/v2/transaction/validate"
    // var headers = {"Content-Type" : "application/json"}
    // var params = {
    //   "totalAmount": "100",
    //   "disbursements": [
    //     {
    //       "disbursementMethod": "directCredit",
    //       "description": "Sign-In mAccount to DirectCredit",
    //       "toDirectCreditDetails": {
    //         "bsbNumber": "032-000",
    //         "accountNumber": "2681849",
    //         "accountName": "Monoova"
    //       },
    //       "amount": "100"
    //     }
    //   ]
    // }

    // var response = await requestMonoovaApi(url, headers, params)

    // var arrs = new Array()

    // var title = "CashD"
    // var body = "Khoa sent a request to approve the timesheet on 14/02/2020"
    // var android = new Array()
    // var ios = new Array()
    // android.push("fNxphFfg6hA:APA91bF11ToUTjJ2-aVnJ18kgvCB15SJI5N-03UtEKw6kam5rkCT6_Mj-Mg7z0zxw_D01HQ5v5ujNxfviOVAQzoQrxIVr7B5gqgstMD-ahv3Lf9_nivwgkS3-HiJ_FafjL_vMTow7Wxx")
    // await pushNotification.sendNotifications(android, ios, title, body, "XERO", "Khoa Nguyen", "SEND_NEW_TIMESHEET_REQUEST", "14/02/2020", "", "dHQWrFY_MPY:--wDbqQMUnNsJ8EraCgm6", ["dHQWrFY_MPY:--wDbqQMUnNsJ8EraCgm6"])

    var test = {};
    // test.a = 123
    // test.b = 456
    // for (var i in test) {
    //   console.log("Key: " + i + ", Value: " + test[i]);
    // }

    var acc = await CommonController.decryption(
        "yGyvNV1g6Sf0ObQ3",
        "syBMG/yNjaclOAXue2d8hA=="
    );

    const monoovaService = new MonoovaService()
    try {
        var company = {is_monoova_live_mode: true}
        await monoovaService.initializeProperties(false, null, "j3vXwKjhOWiTYsh+hBIJZaegyCt7Zr/XN6xfLiMk6C/lidc9R7j6HWX35aI/F66E")
        let balance = await monoovaService.getBalanceMAccount("6279059724208670")
    } catch (error) {
        return res.status(400).json({
            success: false,
            result: null,
            message: error.message,
            code: error.code,
            errorCode: error.errorCode
        })
    }
    return res.json({data: acc});
};

const MonoovaService = require("../service/monoovaService.js")

async function requestMonoovaApi(url, headers, params) {
    if (params != null) {
        var result = await new Promise((resolve, reject) => {
            request.post(
                {url: url, headers: headers, body: params, json: true},
                function (error, res, body) {
                    if (!error) {
                        resolve(body);
                    } else {
                        reject(error);
                    }
                }
            );
        }).catch((error) => {
        });
        if (result != null) {
            return result;
        } else {
            return null;
        }
    } else {
        var result = await new Promise((resolve, reject) => {
            request.get({url: url, headers: headers}, function (error, res, body) {
                if (!error) {
                    resolve(body);
                } else {
                    reject(error);
                }
            });
        }).catch((error) => {
        });
        if (result != null) {
            return result;
        } else {
            return null;
        }
    }
}

module.exports.requestMonoovaApi = requestMonoovaApi;

const nodemailer = require("nodemailer");
const {google} = require("googleapis");
const OAuth2 = google.auth.OAuth2;
const oauth2Client = new OAuth2(
    configModel.SMTP_CLIENT_ID,
    configModel.SMTP_CLIENT_SECRET,
    configModel.SMTP_REDIRECT_URL
);
oauth2Client.setCredentials({
    refresh_token: configModel.SMTP_REFRESH_TOKEN,
});

async function sendSmtpEmail(toMails, subject, body) {
    const header = `<!doctype html>
  <html>
    <head>	
      <meta charset="utf-8">	
      <meta http-equiv="content-type" content="text/html">	
      <title></title>	
      <meta name="description" content="">	
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>
      @media all {
        .ExternalClass {
          width: 100%;
        }
      
        .ExternalClass,
      .ExternalClass p,
      .ExternalClass span,
      .ExternalClass font,
      .ExternalClass td,
      .ExternalClass div {
          line-height: 100%;
        }
      
        .btn-primary table td:hover {
          background-color: #2e92f7 !important;
        }
      
        .btn-primary a:hover {
          background-color: #2e92f7 !important;
          border-color: #2e92f7 !important;
        }

        .btn-danger table td:hover {
          background-color: #a80000 !important;
        }
  
        .btn-danger a:hover {
          background-color: #a80000 !important;
          border-color: #a80000 !important;
        }
      }
      </style>
    </head>
    <body>
  <div style="background-color:#eeeeee;margin:0!important;padding:0!important">
  <table align="center" border="0" cellpadding="0" cellspacing="0" width="600px"
      style="font-family: 'Lato',Helvetica,sans-serif; font-size: 15px;">
      <tbody>
          <tr>
              <td align="center" valign="top">
                  <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%"
                      style="max-width:600px">
                      <tbody>
                          <!-- header -->
                          <tr bgcolor="#fff">
                            <td align="center" valign="top" style="height: 107px;">
                              <img src="${WEB_URL}/images/header.png">
                            </td>
                          </tr>
                          <!-- end header -->`;


    const footer = `<!-- footer -->
  <!--[if mso]>
  <style type="text/css">
    #td-2 {
      padding-left: 100px;
      padding-right: 100px;
    }
  </style>          
<![endif]-->
  <tr>
  <td width="600px" bgcolor="#E4E4ED" style="padding: 30px 15px">
      <table align="center" border="0" cellpadding="0" bgcolor="#E4E4ED" cellspacing="0"
      style="max-width:570px" width="570px">
      <tr>
          <td style="padding-bottom: 30px;">
              <table align="center" width="570px">
                  <tr>
                      <td id="td-1" width="200px" align="center" valign="top"><a
                          href="mailto:support@CashD.com.au"
                          style="text-decoration:none"
                          target="_blank">
                          <img alt="Twitter"
                              border="0" height="45"
                              width="45"
                              src="${WEB_URL}/images/icon-mail-black.png"
                              style="font-family: 'Lato',Helvetica,sans-serif;display:block;font-size:9px;line-height:22px;color:#ffffff;"
                              class="CToWUd">
                      </a></td>
                      <td id="td-2" width="200px" align="center" valign="top"><a
                              href="https://cashd.com.au"
                              style="text-decoration:none"
                              target="_blank">
                              <img alt="Blog" border="0"
                                  height="45" width="45"
                                  src="${WEB_URL}/images/icon-web.png"
                                  style="font-family: 'Lato',Helvetica,sans-serif;display:block;font-size:9px;line-height:22px;color:#ffffff;"
                                  class="CToWUd">
                          </a></td>
                      <td id="td-3" width="200px" align="center" valign="top"><a
                              href="https://www.linkedin.com/company/cashd"
                              style="text-decoration:none"
                              target="_blank">
                              <img alt="LinkedIn"
                                  border="0" height="45"
                                  width="45"
                                  src="${WEB_URL}/images/linkedin-icon-for-website-7.png"
                                  style="font-family: 'Lato',Helvetica,sans-serif;display:block;font-size:9px;line-height:22px;color:#ffffff;"
                                  class="CToWUd">
                          </a></td>
                  </tr>
              </table>
          </td>
      </tr>
      <tr>
          <td align="center"
              style="font-family: 'Lato',Helvetica,sans-serif;font-size:13px;line-height:22px;color:#444444; padding-bottom: 10px;">
              Copyright © CashD 2021. All Rights Reserved</td>
      </tr>
      </table>
  </td>
</tr>
    <!-- end footer -->
    </tbody>
    </table>
    </td>
    </tr>
    </tbody>
    </table>
    </div>
    </body>
    </html>`;

    let receivers;

    if (Array.isArray(toMails)) {
        receivers = toMails.map(email => {
          return {email, type: "to"}
        });
    } else {
      receivers = [{email: toMails, type: "to"}]
    }

    await sendMailchimpTransactionalEmail(subject, "CashD Support", configModel.MAILCHIMP_FROM_EMAIL, receivers, header + body + footer);
}

module.exports.sendSmtpEmail = sendSmtpEmail;

function monthDiff(d1, d2) {
    var months =
        d1.getMonth() - d2.getMonth() + 12 * (d1.getFullYear() - d2.getFullYear());

    if (d1.getDate() < d2.getDate()) {
        months--;
    }
    return months;
}

exports.addSystemForCompany = async function (req, res) {
    if (
        !req.body.system_id ||
        req.body.system_id == null ||
        (req.body.system_id != null && req.body.system_id.length == 0)
    ) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "new_company.system_id" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_COMPANY_SYSTEM_ID",
        });
    }
    if (
        !req.body.company_id ||
        req.body.company_id == null ||
        (req.body.company_id != null && req.body.company_id.length == 0)
    ) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "new_company.company_id" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_COMPANY_ID",
        });
    }

    await CompanyModel.findOneAndUpdate(
        {_id: new mongoose.Types.ObjectId(req.body.company_id)},
        {
            $set: {
                system_id: new mongoose.Types.ObjectId(req.body.system_id),
            },
        }
    );
    return res.json({
        success: true,
        result: null,
        message: "Asigned system to company Successfully.",
        code: 200,
    });
};

exports.getProfile = async function (req, res) {
    var userId = req.user_id;
    var staffId = null;
    if (req.query.staff_id != null && req.query.staff_id.length > 0) {
        staffId = new mongoose.Types.ObjectId(req.query.staff_id);
    }
    return processProfile(userId, staffId, req.query.company_id, res);
};

exports.updateProfile = async (req, res) => {
    let staffId = null;
    if (req.body.staff_id) {
        staffId = new mongoose.Types.ObjectId(req.body.staff_id);
    }
    if (!req.body.staff_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "staff_id" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_EMPLOYEE_STAFF_ID",
        });
    }
    if (!req.body.first_name) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "first_name" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_FIRST_NAME",
        });
    }
    if (!req.body.last_name) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "last_name" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_LAST_NAME",
        });
    }
    if (!req.body.mobile) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "mobile" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_MOBILE",
        });
    }
    var mobileCountryCode = 61;
    if (req.body.mobile_country_code != null) {
        mobileCountryCode = req.body.mobile_country_code;
    }
    const bodyUser = {
        first_name: req.body.first_name,
        last_name: req.body.last_name,
        fullname: req.body.first_name + " " + req.body.last_name,
        mobile: req.body.mobile,
        mobile_country_code: mobileCountryCode,
        address: req.body.address,
        address_line_1: req.body.address_line_1 ? req.body.address_line_1 : null,
        address_line_2: req.body.address_line_2 ? req.body.address_line_2 : null,
        address_line_3: req.body.address_line_3 ? req.body.address_line_3 : null,
        address_line_city: req.body.address_line_city
            ? req.body.address_line_city
            : null,
        address_line_suburb_id: req.body.address_line_suburb_id
            ? req.body.address_line_suburb_id
            : null,
        address_line_state_id: req.body.address_line_state_id
            ? req.body.address_line_state_id
            : null,
        address_country_id: req.body.address_country_id
            ? req.body.address_country_id
            : null,
        postcode: req.body.postcode ? req.body.postcode : null,
    };
    if (req.file) {
        bodyUser.avatar_path = `/images/uploads/${req.file.filename}`;
    }
    const staff = await StaffModel.findOne({_id: staffId});
    //update profile
    await User.update(
        {_id: staff.user_id},
        {
            $set: bodyUser,
        }
    );

    return processProfile(staff.user_id, staffId, staff.company_id, res);
};

exports.postCreateUser = async (req, res) => {
    if (!req.body.first_name) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "first_name" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_FIRST_NAME",
        });
    }
    if (!req.body.last_name) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "last_name" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_LAST_NAME",
        });
    }
    // if (!req.body.mobile) {
    //   return res.status(400).json({
    //     success: false,
    //     result: null,
    //     message: 'The field "mobile" is required.',
    //     code: 400,
    //     errorCode: "REGISTER_REQUIRE_MOBILE",
    //   });
    // }
    if (!req.body.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_EMAIL",
        });
    }

    //check email/mobile
    let userObject = await User.findOne({
        email: new RegExp("^" + req.body.email.toLowerCase() + "$", "i"),
    });

    if (userObject == null) {
        let mobileCountryCode = 61;
        if (req.body.mobile_country_code != null) {
            mobileCountryCode = req.body.mobile_country_code;
        }
        let password = randomCodePassword();
        const bodyUser = {
            first_name: req.body.first_name,
            last_name: req.body.last_name,
            fullname: req.body.first_name + " " + req.body.last_name,
            mobile: req.body.mobile,
            email: req.body.email.toLowerCase(),
            mobile_country_code: mobileCountryCode,
            address: req.body.address,
            address_line_1: req.body.address_line_1 ? req.body.address_line_1 : null,
            address_line_2: req.body.address_line_2 ? req.body.address_line_2 : null,
            address_line_3: req.body.address_line_3 ? req.body.address_line_3 : null,
            address_line_city: req.body.address_line_city
                ? req.body.address_line_city
                : null,
            address_line_suburb_id: req.body.address_line_suburb_id
                ? req.body.address_line_suburb_id
                : null,
            address_line_state_id: req.body.address_line_state_id
                ? req.body.address_line_state_id
                : null,
            address_country_id: req.body.address_country_id
                ? req.body.address_country_id
                : null,
            postcode: req.body.postcode ? req.body.postcode : null,
            is_active: req.body.password ? 1 : 0,
            is_admin: 1,
            password: req.body.password ? md5(req.body.password) : md5(password),
            bypass_2fa: req.body.bypass_2fa == 'on' ? true : false,
        };

        if (req.file) {
            bodyUser.avatar_path = `/images/uploads/${req.file.filename}`
        }

        userObject = await User.create(bodyUser);

        if (req.body.group_id && req.body.group_id != 0) {
            await GroupModel.findByIdAndUpdate({_id: req.body.group_id}, {"$push": {"manager_ids": userObject._id}});
        }

    } else if (!userObject.is_admin) {
        await User.findOneAndUpdate({email: new RegExp("^" + req.body.email.toLowerCase() + "$", "i")}, {
            $set: {
                is_admin: 0,
                is_admin_invitation_sent: true,
                bypass_2fa: req.body.bypass_2fa == 'on' ? true : false
            }
        });
        if (req.body.group_id && req.body.group_id != 0) {
            await GroupModel.findByIdAndUpdate({_id: req.body.group_id}, {"$push": {"manager_ids": userObject._id}});
        }
        await CodeForgotPasswordModel.findOneAndUpdate({
            email: new RegExp("^" + req.query.email.toLowerCase() + "$", "i"),
            type: 2,
            },
            {
                $set: {
                    remember_30_days: req.body.bypass_2fa == 'on' ? true : false
                }
            }
        );
    } else {
        return res.json({
            success: false,
            result: userObject,
            message: "User existed",
            code: 200,
        });
    }

    if (!req.body.password) {
        let stringCode = ActivationCodeController.generateCodeString()
        let activationCode = "";
        let activationCodeResult = await ActivationCodeModel.create({
            activation_code: stringCode,
            first_name: userObject.first_name,
            last_name: userObject.last_name,
            fullname: userObject.first_name + " " + userObject.last_name,
            mobile: userObject.mobile,
            email: userObject.email,
            is_password: false,
        });
        if (activationCodeResult != null) {
            //Update activation code
            activationCode = activationCodeResult._id.toString() + stringCode
            await ActivationCodeModel.findOneAndUpdate({"_id": activationCodeResult._id},
                {
                    $set: {
                        activation_code: activationCode,
                    }
                });
        }

        sendMailInvitationToAdmin(req.body.email, req.body.first_name.trim() + " " + req.body.last_name.trim(), activationCode);
    }

    return res.json({
        success: true,
        result: userObject,
        message: "Create manager success",
        code: 200,
    });
}

exports.updateProfileManager = async (req, res) => {
    if (!req.body._id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "_id" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_MANAGER_ID",
        });
    }
    if (!req.body.first_name) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "first_name" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_FIRST_NAME",
        });
    }
    if (!req.body.last_name) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "last_name" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_LAST_NAME",
        });
    }
    if (!req.body.mobile) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "mobile" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_MOBILE",
        });
    }
    var mobileCountryCode = 61;
    if (req.body.mobile_country_code != null) {
        mobileCountryCode = req.body.mobile_country_code;
    }
    const bodyUser = {
        first_name: req.body.first_name,
        last_name: req.body.last_name,
        fullname: req.body.first_name + " " + req.body.last_name,
        mobile: req.body.mobile,
        mobile_country_code: mobileCountryCode,
        address: req.body.address,
        address_line_1: req.body.address_line_1 ? req.body.address_line_1 : null,
        address_line_2: req.body.address_line_2 ? req.body.address_line_2 : null,
        address_line_3: req.body.address_line_3 ? req.body.address_line_3 : null,
        address_line_city: req.body.address_line_city
            ? req.body.address_line_city
            : null,
        address_line_suburb_id: req.body.address_line_suburb_id
            ? req.body.address_line_suburb_id
            : null,
        address_line_state_id: req.body.address_line_state_id
            ? req.body.address_line_state_id
            : null,
        address_country_id: req.body.address_country_id
            ? req.body.address_country_id
            : null,
        postcode: req.body.postcode ? req.body.postcode : null,
        bypass_2fa: req.body.bypass_2fa == 'on' ? true : false,
    };

    const user = await User.findOne({_id: mongoose.Types.ObjectId(req.body._id)});
    if (req.file) {
        bodyUser.avatar_path = `/images/uploads/${req.file.filename}`
        if (fs.existsSync(user.avatar_path)) {
            fs.unlinkSync(user.avatar_path);
        }
    }

    //update profile
    await User.update(
        {_id: user._id},
        {
            $set: bodyUser,
        }
    );

    return res.json({
        success: true,
        result: user,
        message: "Update manager success",
        code: 200,
    });
}

async function processProfile(userId, staffId, companyId, res) {
    const userObject = await User.findOne({_id: userId}, {password: 0});
    var notificationCompanySettings = [];
    var country,
        state,
        suburb = null;
    if (userObject != null) {
        if (
            userObject.address_country_id != null &&
            userObject.address_country_id != 0
        ) {
            country = await CountryModel.findOne({
                id_key: userObject.address_country_id,
            });
        }
        if (
            userObject.address_line_state_id != null &&
            userObject.address_line_state_id != 0
        ) {
            state = await StateModel.findOne({
                id_key: userObject.address_line_state_id,
            });
        }
        if (
            userObject.address_line_suburb_id != null &&
            userObject.address_line_suburb_id != 0
        ) {
            suburb = await SuburModel.findOne({
                _id: userObject.address_line_suburb_id,
            });
        }
        if (companyId == null || (companyId != null && companyId.length == 0)) {
            companyId = userObject.company_id;
        }
        userObject._doc.country = country != null ? country.name : null;
        userObject._doc.state = state != null ? state.ios2 : null;
        userObject._doc.suburb = suburb != null ? suburb.name : null;
        //Get staff infor
        var staff = null;
        if (staffId != null) {
            staff = await StaffModel.findOne({_id: staffId});
        } else {
            staff = await StaffModel.findOne({
                company_id: companyId,
                user_id: userId,
            });
        }
        //Xero pay_calendar_type
        if (staff != null && staff.xero_pay_calendar_id != null) {
            staff.xero_pay_calendar = await XeroPayrollCalendarModel.findOne({
                _id: staff.xero_pay_calendar_id,
            });
        }
        //KeyPay pay_calendar_type
        if (staff != null && staff.keypay_pay_schedule_id != null) {
            staff.keypay_pay_schedule = await KeyPayScheduleModel.findOne({
                _id: staff.keypay_pay_schedule_id,
            });
        }
        //Deputy pay_period_origination_id
        if (staff != null && staff.pay_period_origination_id != null) {
            staff.pay_period_origination = await PayPeriodOriginationModel.findOne({
                _id: staff.pay_period_origination_id,
            });
        }
        if (staff != null && staff.bank_account_id != null) {
            staff.bank_account = await BankInforModel.findOne({
                _id: staff.bank_account_id,
            });
        }
        userObject.staff_infor = staff;

        //Get company infor
        if (staff != null && staff.company_id != null) {
            companyId = staff.company_id;
        }
        var company = await CompanyModel.findOne({_id: companyId});
        if (company != null && company.deduction_type_xero_id != null) {
            company.deduction_type_xero = await XeroDeductionTypeModel.findOne({
                _id: company.deduction_type_xero_id,
            });
        }
        if (company != null && company.deduction_type_xero_fee_id != null) {
            company.deduction_type_xero_fee = await XeroDeductionTypeModel.findOne({
                _id: company.deduction_type_xero_fee_id,
            });
        }
        if (company != null && company.keypay_deduction_category_id != null) {
            company.keypay_deduction_category = await KeyPayDeductionCategoryModel.findOne(
                {_id: company.keypay_deduction_category_id}
            );
        }
        if (company != null && company.keypay_deduction_category_fee_id != null) {
            company.keypay_deduction_category_fee = await KeyPayDeductionCategoryModel.findOne(
                {_id: company.keypay_deduction_category_fee_id}
            );
        }

        if (company != null && company.system_id != null) {
            company.system_infor = await SystemModel.findOne({
                _id: company.system_id,
            });
        }

        let paymentSystem = null; 
        if(company.payment_system_id != null){
            paymentSystem = await PaymentSystemModel.findOne({_id: company.payment_system_id})
        }

        if(!(paymentSystem != null && paymentSystem.code == "MANUAL")){
            //Get lender
            var lenders = await LenderLinkCompanyModel.aggregate([
                {
                    $match: {
                        company_id: companyId,
                        is_active: true,
                    },
                },
                {
                    $lookup: {
                        from: "lenders",
                        localField: "lender_id",
                        foreignField: "_id",
                        as: "lender",
                    },
                },
                {
                    $unwind: "$lender",
                },
                {
                    $project: {
                        "lender._id": 1,
                        "lender.lender_name": 1,
                        "lender.monoova_account_type": 1,
                        "lender.funding_type": 1,
                        "lender.interest_rate_type": 1,
                        "lender.interest_rate_value": 1,
                        "lender.start_date": 1,
                    },
                },
            ]);
            if (lenders.length > 0) {
                company.lender = lenders[0].lender;
            }
        } else {
            company.lender = {}
        }
        // Check Hudson company to get latest fee from business unit
        if(astuteService.isHudsonCompany(company._id)){
            company.transaction_fee_value = await astuteService.getLatestWithdrawalFeeOfHudson(company, staff.business_unit_id)
        }
        userObject.company_infor = company;

        //Check and get notification settings list, only apply for employer of Xero now
        var system = await SystemModel.findOne({_id: company.system_id});
        if (system != null && system.code == "XERO") {
            if (staff.is_allow_login_other_system == 1) {
                notificationCompanySettings = await NotificationCompanySettingController.syncOrGetNotificationsForCompany(
                    company._id,
                    system._id,
                    true
                );
            } else {
                notificationCompanySettings = await NotificationCompanySettingController.syncOrGetNotificationsForCompany(
                    company._id,
                    system._id,
                    false
                );
            }
        }
    }
    userObject.notification_company_settings = notificationCompanySettings;
    userObject.salary_wag_settings = await SalaryWagModel.find({}).sort({
        type: 1,
    });
    if (res != null) {
        return res.json({
            success: true,
            result: userObject,
            message: "Get user Informations successfully.",
            code: 200,
        });
    } else {
        return userObject;
    }
}

module.exports.processProfile = processProfile;

exports.changePassword = async function (req, res) {
    var userId = req.user_id;
    if (req.body.new_password == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "new_password" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_NEW_PASSWORD",
        });
    }
    if (req.body.current_password == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "current_password" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_CURRENT_PASSWORD",
        });
    }
    if (req.body.device_id == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "device_id" is required.',
            code: 400,
            errorCode: "REQUIRE_DEVICE_ID",
        });
    }
    var user = await User.findOne({_id: userId});
    //Compare old password
    await user.comparePassword(
        req.body.current_password,
        async function (err, isMatch) {
            if (isMatch) {
                bcrypt.genSalt(10, async function (err, salt) {
                    if (!err) {
                        bcrypt.hash(
                            req.body.new_password,
                            salt,
                            null,
                            function (err, hash) {
                                if (err) {
                                    return res.status(400).json({
                                        success: false,
                                        result: saltObj,
                                        message: "Cannot new password.",
                                        code: 400,
                                    });
                                }
                                User.findOneAndUpdate(
                                    {_id: userId},
                                    {
                                        $set: {
                                            password: hash,
                                            is_first_login: 0,
                                        },
                                    },
                                    async function (err, user) {
                                        if (err) {
                                            return res.status(400).json({
                                                success: false,
                                                result: saltObj,
                                                message: "Cannot new password.",
                                                code: 400,
                                            });
                                        } else {
                                            await AppRefreshToken.deleteMany({
                                                user_id: user._id,
                                                device_id: {$ne: req.body.device_id},
                                            });
                                            return res.json({
                                                success: true,
                                                result: null,
                                                message: "Create new password successfully.",
                                                code: 200,
                                            });
                                        }
                                    }
                                );
                            }
                        );
                    } else {
                        return res.status(400).json({
                            success: false,
                            result: saltObj,
                            message: "Cannot new password.",
                            code: 400,
                        });
                    }
                });
            } else {
                return res.status(400).json({
                    success: false,
                    result: null,
                    message: "Current password is incorrect.",
                    code: 400,
                    errorCode: "CURRENT_PASSWORD_INCORECT",
                });
            }
        }
    );
};

exports.checkUserByPhoneOrEmail = async function (req, res) {
    if (!req.body.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_EMAIL",
        });
    }
    var usersOfCheckingBoth = await User.findOne({email: req.body.email});
    var staff = null;
    if (usersOfCheckingBoth != null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "This email is already existed in system.",
            code: 200,
            errorCode: "REGISTER_EMAIL_EXISTS",
        });
    } else {
        return res.json({
            success: true,
            result: null,
            message: "Data is valid.",
            code: 200,
        });
    }
};

exports.searchCompanyFromAbnName = function (req, res) {
    if (!req.query.search_term) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "search_term" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_COMPANY_SERCHTERM",
        });
    }

    CompanyModel.find(
        {
            $or: [
                {abn: req.query.search_term},
                {company_name: new RegExp(req.query.search_term, "i")},
            ],
        },
        function (err, companys) {
            return res.json({
                success: true,
                result: companys,
                message: "",
                code: 200,
            });
        }
    );
};

exports.searchEmployeesFromCompany = async function (req, res) {
    if (!req.query.company_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "company_id" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_EMPLOYEE_COMPANY_ID",
        });
    }
    if (!req.query.first_name) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "first_name" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_FIRST_NAME",
        });
    }
    if (!req.query.last_name) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "last_name" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_LAST_NAME",
        });
    }
    if (!req.query.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_EMAIL",
        });
    }

    // var staffsArray = await User.find({
    //       company_id: req.query.company_id,
    //       staff_id: {$ne: null}
    // }, {"staff_id":1, "_id" : 0});

    // var staffIds = new Array();
    // for(var i = 0; i < staffsArray.length; i++){
    //     staffIds.push(staffsArray[i].staff_id);
    // }

    var name = req.query.first_name.trim() + " " + req.query.last_name.trim();
    var nameRevert =
        req.query.last_name.trim() + " " + req.query.first_name.trim();
    var staffs = await StaffModel.find({
        company_id: new mongoose.Types.ObjectId(req.query.company_id),
        // _id: { $nin : staffIds },
        user_id: null,
        $or: [
            {first_name: new RegExp("^" + req.query.first_name.toLowerCase(), "i")},
            {last_name: new RegExp("^" + req.query.last_name.toLowerCase(), "i")},
            {first_name: new RegExp("^" + req.query.last_name.toLowerCase(), "i")},
            {last_name: new RegExp("^" + req.query.first_name.toLowerCase(), "i")},
            {fullname: new RegExp(name, "i")},
            {fullname: new RegExp(nameRevert, "i")},
            {email: req.query.email},
        ],
    });

    return res.json({success: true, result: staffs, message: "", code: 200});
};

exports.checkAuthorization = function (req, res, next) {
    passport.authenticate("jwt", {session: false}, function (err, user, info) {
        if (err) {
            return res.status(401).send({
                success: false,
                result: null,
                message: "Unauthorized request.",
                code: 401,
            });
        } else {
            if (!user) {
                return res.status(401).send({
                    success: false,
                    result: null,
                    message: "Unauthorized request.",
                    code: 401,
                });
            }
            req.allowance_ratio = user.allowance_ratio;
            req.user_id = user._id;
            req.staff_id = user.staff_id;
            req.company_id = user.company_id;
            req.is_admin = user.is_admin;
            req.client_id = user.client_id;
            if (user.is_admin != null && user.is_admin == 1) {
                //is admin
                next();
            } else {
                var staffId = null;
                if (req.query != null && req.query.staff_id != null) {
                    staffId = req.query.staff_id;
                }
                if (req.body != null && req.body.staff_id != null) {
                    staffId = req.body.staff_id;
                }
                if (staffId != null) {
                    StaffModel.findOne(
                        {
                            user_id: user._id,
                            _id: new mongoose.Types.ObjectId(staffId),
                        },
                        function (err, staff) {
                            if (staff == null) {
                                return res.status(401).send({
                                    success: false,
                                    result: null,
                                    message: "Unauthorized request.",
                                    code: 401,
                                });
                            } else {
                                req.is_allow_login_other_system = staff.is_allow_login_other_system;
                                next();
                            }
                        }
                    );
                } else if (req.body.employer_staff_id != null) {
                    StaffModel.findOne(
                        {
                            _id: new mongoose.Types.ObjectId(req.body.employer_staff_id),
                            is_allow_login_other_system: 1
                        },
                        function (err, staff) {
                            if (staff == null) {
                                return res.status(403).send({
                                    success: false,
                                    result: null,
                                    message: "Forbidden.",
                                    code: 403,
                                });
                            } else {
                                req.is_allow_login_other_system = staff.is_allow_login_other_system;
                                next();
                            }
                        }
                    );
                } else {
                    next();
                }
            }
        }
    })(req, res, next);
};

exports.signin = async function (req, res) {
    console.log("DEBUGGING: Reached this means api is connected");
    if (!req.body.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_EMAIL",
        });
    }

    if (!req.body.password) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "password" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_PASSWORD",
        });
    }
    if (req.body.time_offset == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "time_offset " is required.',
            code: 400,
            errorCode: "REQUIRE_TIME_OFFSET_OF_TIMEZONE",
        });
    }
    if (!req.body.device_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "device_id" is required.',
            code: 400,
            errorCode: "REQUIRE_DEVICE_ID",
        });
    }

    var user = await User.findOne({
        $or: [
            {email: new RegExp("^" + req.body.email.toLowerCase() + "$", "i")},
            {mobile: req.body.email},
        ],
    });
    if (!user) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Login failed: Email or password incorrect.",
            code: 400,
            errorCode: "LOGIN_ACCOUNT_INCORRECT",
        });
    } else {
        await user.comparePassword(
            req.body.password,
            async function (err, isMatch) {
                var systemArrs = Array();
                //Get staff infor
                var staffs = await StaffModel.aggregate([
                    {$match: {user_id: user._id}},
                    {
                        $lookup: {
                            from: "companies",
                            localField: "company_id",
                            foreignField: "_id",
                            as: "company_infor",
                        },
                    },
                    {
                        $lookup: {
                            from: "systems",
                            localField: "company_infor.system_id",
                            foreignField: "_id",
                            as: "system_infor",
                        },
                    },
                    {$unwind: "$company_infor"},
                    {$unwind: "$system_infor"},
                    {$sort: {created_date: -1}},
                ]);

                //Get groups to manage
                var groups = await GroupModel.find({manager_ids: {$in: [user._id]}})

                var systemIds = new Array();
                for (var i = 0; i < staffs.length; i++) {
                    if (staffs[i].system != null) {
                        systemIds.push(staffs[i].system_infor._id);
                    }
                }
                if (systemIds.length == 0) {
                    //Get System from Users Table
                    if (user.system_id != null) {
                        systemArrs = await SystemModel.find({_id: user.system_id});
                    }
                } else {
                    //Get System from Staffs Table
                    systemArrs = await SystemModel.find({_id: {$in: systemIds}});
                }

                const cloneUser = user;
                delete cloneUser.password;

                let allowOTPLogin = false;
                if(req.body.login_type == "otp"){
                    try {
                        await AuthService.getInstance().verifyCodeLogin(req.body.email, req.body.password)
                        allowOTPLogin = true
                    } catch (error) {
                        return res.status(400).json({
                            success: false,
                            result: null,
                            message: error.message,
                            code: 400,
                            errorCode: error.errorCode,
                        });
                    }
                }

                if (isMatch || allowOTPLogin) {
                    // Remove active_code
                    if (user.is_admin_invitation_sent) {
                        await ActivationCodeModel.deleteMany({email: new RegExp("^" + req.body.email.toLowerCase() + "$", "i")});
                        await User.findOneAndUpdate({_id: user._id}, {$set: {is_admin_invitation_sent: false}});
                    }
                    //if user is found and password is right create a token
                    var token = jwt.sign(user.toJSON(), config.SECRET_KEY, {
                        expiresIn: TOKEN_EXPIRES_IN, //31536000: 1 Year
                    });
                    var refreshToken = null;
                    if (req.body.device_id != null) {
                        refreshToken = jwt.sign(
                            {user_id: user._id, device_id: req.body.device_id},
                            config.REFRESH_SECRET_KEY,
                            {
                                expiresIn: 31536000, //1 Y
                            }
                        );
                        var appRefreshToken = await AppRefreshToken.findOne({
                            user_id: user._id,
                            device_id: req.body.device_id,
                        });
                        if (appRefreshToken != null) {
                            await AppRefreshToken.findOneAndUpdate(
                                {_id: appRefreshToken._id},
                                {
                                    $set: {
                                        value: "JWT " + refreshToken,
                                        last_value: "JWT " + refreshToken,
                                        updated_at: new Date(),
                                    },
                                }
                            );
                        } else {
                            appRefreshToken = new AppRefreshToken();
                            appRefreshToken.user_id = user._id;
                            appRefreshToken.device_id = req.body.device_id;
                            appRefreshToken.value = "JWT " + refreshToken;
                            appRefreshToken.last_value = "JWT " + refreshToken;
                            appRefreshToken.updated_at = new Date();
                            appRefreshToken = await appRefreshToken.save();
                        }
                        console.log(req.body.device_id);
                    }

                    // get token firebase
                    let tokenFirebase;
                    await admin
                        .auth()
                        .getUser(user._id.toString())
                        .then(async (userRecord) => {
                            tokenFirebase = await createCustomToken(userRecord.uid);
                        })
                        .catch(async (error) => {
                            await admin
                                .auth()
                                .createUser({
                                    uid: user._id.toString(),
                                    email: user.email,
                                })
                                .then(async (userRecord) => {
                                    tokenFirebase = await createCustomToken(userRecord.uid);
                                })
                                .catch((error) => {
                                    console.log("Error creating new user:", error);
                                });
                        });

                    var staff = await StaffModel.findOne({user_id: user._id});
                    if (staff != null) {
                        var nowUtc = new Date();
                        var today = new Date(nowUtc.getTime() + parseInt(req.body.time_offset));
                        var periods = await PayPeriod.aggregate([
                            {
                                $match: {
                                    start_date: {$lte: today},
                                    end_date: {$gte: today},
                                },
                            },
                            {
                                $lookup: {
                                    from: "pay_calculates",
                                    localField: "_id",
                                    foreignField: "pay_period_id",
                                    as: "pay_calculates",
                                },
                            },
                            {$unwind: "$pay_calculates"},
                            {$match: {"pay_calculates.staff_id": staff._id}},
                            {$project: {companies: 0}},
                            {$sort: {type_period: 1}},
                        ]);
                        return res.json({
                            success: true,
                            result: {
                                token: "JWT " + token,
                                refresh_token: refreshToken != null ? "JWT " + refreshToken : null,
                                token_type: "JWT",
                                expires_in: TOKEN_EXPIRES_IN,
                                has_dashboard_data: periods.length > 0,
                                systems: systemArrs,
                                staffs: staffs,
                                groups: groups,
                                firebase_token: tokenFirebase,
                            },
                            message: "Login successfully.",
                            code: 200,
                            errorCode: "LOGIN_SUCCESSFULLY",
                        });
                    } else {
                        return res.json({
                            success: true,
                            result: {
                                token: "JWT " + token,
                                refresh_token:
                                    refreshToken != null ? "JWT " + refreshToken : null,
                                token_type: "JWT",
                                expires_in: TOKEN_EXPIRES_IN,
                                has_dashboard_data: false,
                                systems: systemArrs,
                                staffs: staffs,
                                groups: groups,
                                firebase_token: tokenFirebase,
                            },
                            message: "Login successfully.",
                            code: 200,
                            errorCode: "LOGIN_SUCCESSFULLY",
                        });
                    }
                } else {
                    return res.status(400).json({
                        success: false,
                        result: null,
                        message: "Login failed: Email or password incorrect.",
                        code: 400,
                        errorCode: "LOGIN_ACCOUNT_INCORRECT",
                    });
                }
            }
        );
    }
};

async function createCustomToken(userUid) {
    let createdCustomToken = "";
    await admin
        .auth()
        .createCustomToken(userUid)
        .then((customToken) => {
            createdCustomToken = customToken;
        })
        .catch((error) => {
            console.log("Error creating custom token:", error);
        });
    return createdCustomToken;
}

exports.checkLoginAuthorization = function (req, res, next) {
    passport.authenticate("jwt", {session: false}, function (err, user, info) {
        if (err) {
            return res.status(401).send({
                success: false,
                result: null,
                message: "Unauthorized request.",
                code: 401,
            });
        } else {
            if (!user) {
                return res.status(401).send({
                    success: false,
                    result: null,
                    message: "Unauthorized request.",
                    code: 401,
                });
            }
            req.user_id = user._id;
            req.is_admin = user.is_admin;
            next();
        }
    })(req, res, next);
};

exports.getAccessoken = async (req, res) => {
    if (!req.body.staff_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "staff_id" is required.',
            code: 400,
            errorCode: "REQUIRE_STAFF_ID",
        });
    }
    var userId = req.user_id;
    if (userId != null) {
        var userInfo = await User.findOne({
            _id: new mongoose.Types.ObjectId(userId),
        });
        var staffInfo = await StaffModel.findOne({
            _id: new mongoose.Types.ObjectId(req.body.staff_id),
        });
        if (userInfo != null) {
            var objNew = {
                ...userInfo,
                staff_id: staffInfo._id,
                company_id: staffInfo.company_id,
            };

            const token = jwt.sign(objNew, config.SECRET_KEY, {
                expiresIn: 43200, // 1/2 day
            });
            const refreshToken = jwt.sign(
                {
                    user_id: userInfo._id,
                    staff_id: staffInfo._id,
                    company_id: staffInfo.company_id,
                },
                config.REFRESH_SECRET_KEY,
                {
                    expiresIn: 31536000, // 1 Y
                }
            );
            try {
                const refresh = new Refresh({
                    value: refreshToken,
                    user_id: userInfo._id,
                });
                await refresh.save();
                return res.json({
                    success: true,
                    access_token: "JWT " + token,
                    refresh_token: refreshToken,
                    message: "",
                    code: 200,
                    errorCode: "",
                });
            } catch (error) {
                console.log(error);
                return res.status(400).json({
                    success: false,
                    message: "Invalidate params",
                    code: 400,
                    errorCode: "",
                });
            }
        } else {
            return res.status(400).json({
                success: false,
                message: "Invalidate params",
                code: 400,
                errorCode: "",
            });
        }
    } else {
        return res.status(400).json({
            success: false,
            result: null,
            message: "",
            code: 400,
            errorCode: "INVALIDATE_PARAMS",
        });
    }
};

exports.refreshToken = async (req, res) => {
    if (!req.body.device_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "device_id" is required.',
            code: 400,
            errorCode: "REQUIRE_DEVICE_ID",
        });
    }
    if (!req.body.refresh_token) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "refresh_token" is required.',
            code: 400,
            errorCode: "REQUIRE_REFRESH_TOKEN",
        });
    }
    var refreshToken = req.body.refresh_token;
    try {
        var decode = await utils.verifyJwtToken(
            refreshToken.replace("JWT ", ""),
            config.REFRESH_SECRET_KEY
        );
        const refreshTokenResult = await AppRefreshToken.findOne({
            $or: [{value: refreshToken}, {last_value: refreshToken}],
            user_id: decode.user_id,
            device_id: req.body.device_id,
        });
        if (refreshTokenResult) {
            //Create new access token
            const user = await User.findOne({_id: refreshTokenResult.user_id});
            var userObj = user.toJSON();
            if (user.employee_id && !user.email) {
                const staff = await StaffModel.findOne({user_id: refreshTokenResult.user_id, system_user_id: user.employee_id});
                userObj = {
                    first_name: user.first_name,
                    last_name: user.last_name,
                    fullname: user.fullname,
                    employee_id: user.employee_id,
                    staff_id: user.staff_id,
                    _id: user._id,
                    company_id: user.company_id,
                    is_admin: user.is_admin,
                    staff_id: staff._id
                };
            }
            const token =
                "JWT " +
                jwt.sign(userObj, config.SECRET_KEY, {
                    expiresIn: TOKEN_EXPIRES_IN,
                });

            var updatedAt = new Date(refreshTokenResult.updated_at);
            var now = new Date();
            var diffTime = now.getTime() - updatedAt.getTime();
            if (diffTime > REFRESH_TOKEN_TIME_CHANGE) {
                refreshToken =
                    "JWT " +
                    jwt.sign(
                        {user_id: user._id, device_id: req.body.device_id},
                        config.REFRESH_SECRET_KEY,
                        {
                            expiresIn: 31536000, // 1 Y
                        }
                    );
                await AppRefreshToken.findOneAndUpdate(
                    {_id: refreshTokenResult._id},
                    {
                        $set: {
                            value: refreshToken,
                            last_value: req.body.refresh_token,
                            updated_at: new Date(),
                        },
                    }
                );
            } else {
                refreshToken = refreshTokenResult.value;
            }
            return res.json({
                success: true,
                token: token,
                refresh_token: refreshToken,
                token_type: "JWT",
                expires_in: TOKEN_EXPIRES_IN,
                code: 200,
            });
        } else {
            return res.status(403).json({
                success: false,
                result: null,
                message: "Invalid refresh token.",
                code: 403,
                errorCode: "REFRESH_TOKEN_INVALID",
            });
        }
    } catch (err) {
        return res.status(403).json({
            success: false,
            result: null,
            message: "Invalid refresh token.",
            code: 403,
            errorCode: "REFRESH_TOKEN_INVALID",
        });
    }
};

exports.getSystems = async function (req, res) {
    return res.json({
        success: true,
        result: await SystemModel.find(),
        message: "",
        code: 200,
    });
};

exports.getCodeForgotPassword = async function (req, res) {
    if (!req.query.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_EMAIL",
        });
    }
    if (!validateEmail(req.query.email)) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Your email is invalid.",
            code: 400,
            errorCode: "FORGOT_PASSWORD_INVALID_EMAIL",
        });
    }
    var user = await User.findOne({
        email: new RegExp("^" + req.query.email.toLowerCase() + "$", "i"),
    });
    if (user != null) {
        await CodeForgotPasswordModel.deleteMany({
            email: req.query.email,
            type: 0,
        });
        var codeObject = new CodeForgotPasswordModel();
        codeObject.code = randomCode();
        codeObject.email = req.query.email;
        codeObject.type = 0;
        codeObject.created_date = new Date();
        var newCode = await codeObject.save();

        await sendMailForgot(
            configModel.SENDGRID_APIKEY,
            req.query.email,
            user.first_name + " " + user.last_name,
            "CashD Verification Code",
            codeObject.code
        );
    }
    return res.json({
        success: true,
        result: null,
        message: "Send mail successfully.",
        code: 200,
    });
};

exports.enterCodeForgotPassword = async function (req, res) {
    if (!req.body.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_EMAIL",
        });
    }
    if (!validateEmail(req.body.email)) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Your email is invalid.",
            code: 400,
            errorCode: "FORGOT_PASSWORD_INVALID_EMAIL",
        });
    }
    if (!req.body.code) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "code" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_CODE",
        });
    }
    var codeModel = await CodeForgotPasswordModel.findOne({
        email: req.body.email,
        code: req.body.code,
        type: 0,
    });
    if (!codeModel) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'Not found "Code" in system',
            code: 400,
            errorCode: "FORGOT_PASSWORD_NOT_CODE",
        });
    }
    var createdDate = new Date(codeModel.created_date);
    var now = new Date();
    var diffTime = now.getTime() - createdDate.getTime();
    if (diffTime > 30 * 60 * 1000) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Your Code was expired",
            code: 400,
            errorCode: "FORGOT_PASSWORD_CODE_EXPIRED",
        });
    }
    return res.json({
        success: true,
        result: codeModel,
        message: "Code is valid.",
        code: 200,
    });
};

exports.createNewPassword = async function (req, res) {
    if (!req.body.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_EMAIL",
        });
    }
    if (!req.body.code) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "code" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_CODE",
        });
    }
    if (!req.body.new_password) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "new_password" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_NEW_PASSWORD",
        });
    }
    var codeModel = await CodeForgotPasswordModel.findOne({
        email: req.body.email,
        code: req.body.code,
        type: 0,
    });
    if (!codeModel) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'Not found "Code" in system',
            code: 400,
            errorCode: "FORGOT_PASSWORD_NOT_CODE",
        });
    }
    var createdDate = new Date(codeModel.created_date);
    var now = new Date();
    if (now.getTime() - createdDate.getTime() > 30 * 60 * 1000) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Your Code was expired",
            code: 400,
            errorCode: "FORGOT_PASSWORD_CODE_EXPIRED",
        });
    }
    var user = await User.findOne({
        email: new RegExp("^" + req.body.email.toLowerCase() + "$", "i"),
    });
    if (!user) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'Not found "Email" in system',
            code: 400,
            errorCode: "FORGOT_PASSWORD_NOT_FOUND_EMAIL",
        });
    }

    await AppRefreshToken.deleteMany({user_id: user._id});

    bcrypt.genSalt(10, function (err, salt) {
        if (!err) {
            bcrypt.hash(req.body.new_password, salt, null, function (err, hash) {
                if (err) {
                    return res.status(400).json({
                        success: false,
                        result: saltObj,
                        message: "Cannot new password.",
                        code: 400,
                    });
                }
                User.findOneAndUpdate(
                    {_id: user._id},
                    {
                        $set: {
                            password: hash,
                            is_first_login: 0,
                            is_admin_invitation_accepted: true,
                            is_admin_invitation_sent: false
                        },
                    },
                    async function (err, user) {
                        if (err) {
                            return res.status(400).json({
                                success: false,
                                result: saltObj,
                                message: "Cannot new password.",
                                code: 400,
                            });
                        } else {
                            await ActivationCodeModel.deleteMany({email: req.body.email});
                            CodeForgotPasswordModel.deleteMany(
                                {email: req.body.email, type: 0},
                                function (err, users) {
                                    return res.json({
                                        success: true,
                                        result: null,
                                        message: "Create new password successfully.",
                                        code: 200,
                                    });
                                }
                            );
                        }
                    }
                );
            });
        } else {
            return res.status(400).json({
                success: false,
                result: saltObj,
                message: "Cannot new password.",
                code: 400,
            });
        }
    });
};

exports.check2fa = async function (req, res) {
    try {
        await AuthService.getInstance().isExistingOTPValid(req.query)
    } catch (error) {
        return res.status(400).json({
            success: false,
            result: null,
            message: error.message,
            code: 400,
        })
    }
    return res.json({
        success: true,
        result: null,
        message: "Code is valid.",
        code: 200,
    })
}

exports.getOTPLogin = async function (req, res) {
    try {
        const {email, fullname, code} =  await AuthService.getInstance().getOTPLogin(req.body)
        if (email && fullname && code) {
            await sendMailOTPLogin(
                email,
                fullname,
                "CashD OTP Login",
                code
            )
        }
    } catch (error) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_EMAIL",
        });
    }
    return res.status(200).json({
        success: true,
        result: null,
        message: "Code sent successfully.",
        code: 200,
    })
}

exports.postOTPLogin = async function (req, res) {
    try {
        await AuthService.getInstance().postOTPLogin(req.body)
    } catch (error) {
        return res.status(400).json({
            success: false,
            result: null,
            message: error.message,
            code: 400,
        })
    }
    return res.json({
        success: true,
        result: null,
        message: "Code is valid.",
        code: 200,
    })
}

async function sendMailOTPLogin(toMail, name, subject, code) {
    var subject = "CashD OTP to Login";
    var body = `<tr>
  <td align="center" valign="top">
      <table align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width:600px; padding: 30px 50px 30px 50px;" width="100%">
          <tbody>
              <tr>
                  <td>
                    <p><strong>Dear ${name},</strong></p>
                    <p>Your CashD OTP Login code is:</p>
                    <p><strong>${code}</strong></p>
                    <p>If you did not request this code, it is possible that someone else is trying to access your CashD Account.
                      <strong>Please do not forward or give this code to anyone.</strong></p>
                    <p><strong>Regards.</strong></p>
                  </td>
                </tr>
            </tbody>
        </table>
    </td>
</tr>`;

    await sendSmtpEmail(toMail, subject, body);
}

exports.getOTPCodeToRegister = async function (req, res) {
    if (!req.body.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_EMAIL",
        });
    }
    if (!validateEmail(req.body.email)) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Your email is invalid.",
            code: 400,
            errorCode: "FORGOT_PASSWORD_INVALID_EMAIL",
        });
    }
    await CodeForgotPasswordModel.deleteMany({email: req.body.email, type: 1});
    var codeObject = new CodeForgotPasswordModel();
    codeObject.code = randomCode();
    codeObject.email = req.body.email;
    codeObject.type = 1;
    codeObject.created_date = new Date();
    await codeObject.save();

    var registration = new RegistrationModel({
        registration_code: codeObject.code,
        first_name: req.body.first_name,
        last_name: req.body.last_name,
        email: req.body.email,
        phone: req.body.phone,
    });

    await registration.save();

    await sendMailOTPToRegisterDeputy(
        configModel.SENDGRID_APIKEY,
        req.body.email,
        req.body.fullname,
        "One Time Password (OTP)",
        codeObject.code
    );

    return res.json({
        success: true,
        result: {registration_code: codeObject.code},
        message: "Send mail successfully.",
        code: 200,
    });
};

exports.enterOTPCodeToRegister = async function (req, res) {
    if (!req.body.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_EMAIL",
        });
    }
    if (!validateEmail(req.body.email)) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Your email is invalid.",
            code: 400,
            errorCode: "FORGOT_PASSWORD_INVALID_EMAIL",
        });
    }
    if (!req.body.code) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "code" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_CODE",
        });
    }
    var codeModel = await CodeForgotPasswordModel.findOne({
        email: req.body.email,
        code: req.body.code,
        type: 1,
    });
    if (!codeModel) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'Not found "Code" in system',
            code: 400,
            errorCode: "FORGOT_PASSWORD_NOT_CODE",
        });
    }
    var createdDate = new Date(codeModel.created_date);
    var now = new Date();
    var diffTime = now.getTime() - createdDate.getTime();
    if (diffTime > 30 * 60 * 1000) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Your Code was expired",
            code: 400,
            errorCode: "FORGOT_PASSWORD_CODE_EXPIRED",
        });
    }
    CodeForgotPasswordModel.deleteMany({
        email: new RegExp("^" + req.body.email.toLowerCase() + "$", "i"),
        type: 1,
    });

    var user = await User.findOne({
        email: new RegExp("^" + req.body.email.toLowerCase() + "$", "i"),
    });
    var staffs = [];
    if (user != null) {
        staffs = await StaffModel.aggregate([
            {$match: {user_id: user._id}},
            {
                $lookup: {
                    from: "companies",
                    localField: "company_id",
                    foreignField: "_id",
                    as: "company_infor",
                },
            },
            {
                $lookup: {
                    from: "systems",
                    localField: "company_infor.system_id",
                    foreignField: "_id",
                    as: "system_infor",
                },
            },
            {$unwind: "$company_infor"},
            {$unwind: "$system_infor"},
        ]);
    }

    //Send Activation code
    // var count = await ActivationCodeController.sendActivationCodeFunction(
    //   req.body.email,
    //   false
    // );
    return res.json({
        success: true,
        result: {
            codeObject: codeModel,
            staffs: staffs,
            countActivationCodes: 0,
        },
        message: "Code is valid.",
        code: 200,
    });
};

exports.activeOTPCodeToRegister = async function (req, res) {
    if (!req.query.email) {
        return res.status(400).json({success: false});
    }
    if (!req.query.code) {
        return res.status(400).json({success: false});
    }
    var codeModel = await CodeForgotPasswordModel.findOne({
        email: req.body.email,
        code: req.body.code,
        type: 1,
    });
    if (!codeModel) {
        return res.status(400).json({success: false});
    }
    var createdDate = new Date(codeModel.created_date);
    var now = new Date();
    var diffTime = now.getTime() - createdDate.getTime();
    if (diffTime > 30 * 60 * 1000) {
        return res.status(400).json({success: false});
    }
    CodeForgotPasswordModel.deleteMany({email: req.body.email, type: 1});
    return res.json({success: true});
};

exports.checkOTPCodeToRegister = async function (req, res) {
    if (!req.body.email) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_EMAIL",
        });
    }
    if (!validateEmail(req.body.email)) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Your email is invalid.",
            code: 400,
            errorCode: "FORGOT_PASSWORD_INVALID_EMAIL",
        });
    }
    var codeModel = await CodeForgotPasswordModel.findOne({
        email: req.body.email,
        type: 1,
    });
    if (!codeModel) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'Not found "Code" in system',
            code: 400,
            errorCode: "FORGOT_PASSWORD_NOT_CODE",
        });
    }
    var createdDate = new Date(codeModel.created_date);
    var now = new Date();
    var diffTime = now.getTime() - createdDate.getTime();
    if (diffTime > 30 * 60 * 1000) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Your Code was expired",
            code: 400,
            errorCode: "FORGOT_PASSWORD_CODE_EXPIRED",
        });
    }
    if (codeModel.status == 1) {
        CodeForgotPasswordModel.deleteMany({email: req.body.email, type: 1});
        return res.json({
            success: true,
            result: null,
            message: "Code is valid.",
            code: 200,
        });
    } else {
        return res.status(400).json({
            success: false,
            result: null,
            message: "OTP code is not active.",
            errorCode: "OTP_CODE_NOT_ACTIVE",
            code: 200,
        });
    }
};

async function sendMailForgot(apiKey, toMail, name, subject, code) {
    var subject = "Complete the registration and start using CashD today !";
    var body = `<tr>
  <td align="center" valign="top">
      <table align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width:600px; padding: 30px 50px 30px 50px;" width="100%">
          <tbody>
              <tr>
                  <td>
                    <p><strong>Dear ${name},</strong></p>
                    <p>We received a request to get your new password through this email. Your CashD verification code is:</p>
                    <p><strong>${code}</strong></p>
                    <p>If you did not request this code, it is possible that someone else is trying to access your CashD Account.
                      <strong>Please do not forward or give this code to anyone.</strong></p>
                    <p><strong>Regards.</strong></p>
                  </td>
                </tr>
            </tbody>
        </table>
    </td>
</tr>`;

    await sendSmtpEmail(toMail, subject, body);

    // const sgMail = require('@sendgrid/mail');
    // sgMail.setApiKey(apiKey);
    // const msg = {
    //   to: toMail,
    //   from: configModel.FROM_EMAIL_SENDGRID,
    //   subject: subject ,
    //   html: 'Dear '+'<strong>'+name+'</strong>' + ',' +'<hr>'+
    //         'We received a request to get your new password through this email. Your CashD verification code is:' +'<br>'+
    //         '<strong>' + code + '</strong>' + '<br>'+
    //         'If you did not request this code, it is possible that someone else is trying to verify CashD or expired.'+ '<strong> Do not forward or give this code to anyone.</strong><br>' +
    //         '<hr>'+
    //         '<strong>Regards.</strong><br>'
    // };
    // sgMail.send(msg);
}

async function sendMailOTPToRegisterDeputy(
    apiKey,
    toMail,
    name,
    subject,
    code
) {
    var subject = "Complete the registration and start using CashD today !";
    var body = `<tr>
  <td align="center" valign="top">
      <table align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width:600px; padding: 30px 50px 30px 50px;" width="100%">
          <tbody>
              <tr>
                  <td>
                    <p><strong>Dear ${name},</strong></p>
                    <p>To login, use your one time password: <strong>${code}</strong></p>
                    <p>If you are having any issues with your account, please don\'t hesitate to contact us by sending an email to <a href="mailto:support@cashd.com.au">support@cashd.com.au</a>.
                      <strong> Do not forward or give this code to anyone.</strong></p>
                    <p style="margin-top: 30px; margin-bottom: 0;">Thanks!</p>
                    <p style="margin-top: 5px;"><strong>The CashD Team.</strong></p>
                    <p style="margin-top: 20px; font-size: 12px;">This email and any attachment is confidential. If you are not
                      the intended recipient, please delete this message. CashD Pty
                      Ltd does not guarantee the integrity of any emails or
                      attachments. For important disclosures and information about the
                      incorporation and regulated status of CashD Pty Ltd please see:
                      <a
                          href="https://cashd.com.au/terms-conditions">https://cashd.com.au/terms-conditions</a></p>
                  </td>
                </tr>
            </tbody>
        </table>
    </td>
</tr>`;

    await sendSmtpEmail(toMail, subject, body);

    // const sgMail = require('@sendgrid/mail');
    //   sgMail.setApiKey(apiKey);
    //   const msg = {
    //     to: toMail,
    //     from: configModel.FROM_EMAIL_SENDGRID,
    //     subject: subject ,
    //     html: 'Dear '+'<strong>'+name+'</strong>' + ',' +'<hr>'+
    //           'Your One Time Password (OTP): ' + '<strong>' + code + '</strong>' + '<br>'+
    //           'If you are having any issues with your account, please don\'t hesitate to contact us by sending an email to support@cashd.com.au.'+ '<strong> Do not forward or give this code to anyone.</strong><br>' +
    //           '<hr>' +
    //           'Thanks!' + '<br>' +
    //           '<strong>The CashD Team.</strong><br><br>' +
    //           'This email and any attachment is confidential. If you are not the intended recipient, please delete this message. CashD Pty Ltd does not guarantee the integrity of any emails or attachments. For important disclosures and information about the incorporation and regulated status of CashD Pty Ltd please see: https://cashd.com.au/terms-conditions'
    //   };
    //   sgMail.send(msg);
}

function randomCode() {
    var result = "";
    var characters = "0123456789";
    var charactersLength = characters.length;
    for (var i = 0; i < 6; i++) {
        result += characters.charAt(Math.floor(Math.random() * charactersLength));
    }
    return result;
}

function randomCodePassword() {
    var result = "";
    var characters =
        "0AaSs1DdF3fGgH4hJj5Kk6LlZz7XxCcV8vBbNnMm9QqWwEeRrTtYyUuIiOoPp";
    var lowCharacters = "abcdefghijklmnopqrstuvwxyz";
    var upCharacters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    var digitCharacters = "1234567890";
    var specialCharacters = "!@#$%^&*";

    // result += lowCharacters.charAt(
    //   Math.floor(Math.random() * lowCharacters.length)
    // );
    // result += specialCharacters.charAt(
    //   Math.floor(Math.random() * specialCharacters.length)
    // );
    // result += digitCharacters.charAt(
    //   Math.floor(Math.random() * digitCharacters.length)
    // );
    // result += upCharacters.charAt(
    //   Math.floor(Math.random() * upCharacters.length)
    // );
    // for (var i = 0; i < 4; i++) {
    //   result += characters.charAt(Math.floor(Math.random() * characters.length));
    // }
    for (var i = 0; i < 6; i++) {
        result += digitCharacters.charAt(Math.floor(Math.random() * digitCharacters.length));
    }
    return result;
}

module.exports.randomCodePassword = randomCodePassword;

async function validateEmail(email) {
    var re = /^(([^<>()\[\]\\.,;:\s@"]+(\.[^<>()\[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;
    return re.test(String(email).toLowerCase());
}

exports.sendmail = function (req, res) {
    var header = null;
    if (req.headers && req.headers.authorization) {
        var parted = req.headers.authorization.split(" ");
        if (parted.length === 2) {
            header = parted[1];
        } else {
            return res.json({
                success: true,
                result: null,
                message: "Miss authorization headers",
                code: 200,
                errorCode: "MISS_HEADER",
            });
        }
    }
    mail(
        header,
        req.body.yourName,
        req.body.yourSubject,
        req.body.email,
        req.body.message
    );
    res.status(200).json({
        message: "Success",
    });
};

function mail(header, name, subjectMail, froMail, mess) {
    const sgMail = require("@sendgrid/mail");
    sgMail.setApiKey(header);
    const msg = {
        to: "nvngoc249@gmail.com",
        // cc: 'ngolephucnguyen@gmail.com',nvngoc249@gmail.com,
        from: froMail,
        subject: "[CashD] Contact Form " + " " + "" + name,
        html:
            "You just got a request from " +
            "<strong>" +
            name +
            "</strong>" +
            "<br>" +
            "<strong>Email: </strong>" +
            froMail +
            "<br>" +
            "<strong>Subject: </strong>" +
            subjectMail +
            "<br>" +
            "<strong>Content: </strong>" +
            mess +
            "<br><br>" +
            "<hr>" +
            "<strong>Regards.</strong><br>",
        template_id: "52ee0636-e2b6-4ef4-bc6e-9395c39e989b",
        body: mess,
    };
    sgMail.send(msg);
}

exports.generateABAFromCSV = async function (req, res) {
    var csvPath = req.file.path;
    var fileName = req.file.filename;
    var data = fs.readFileSync(csvPath, "ascii");
    var fileResult = abaConverter.generateABAFile(data);

    if (fileResult.success) {
        const writeFile = promisify(fs.writeFile);
        var abaPath = `${path.resolve("./", configModel.PRIVATE_SHARED_FILES_URL)}/files/aba/` + fileName.replace(/csv/g, "aba");
        await writeFile(abaPath, fileResult.content);
        return res.json({
            success: true,
            result: {csv: csvPath, aba: abaPath},
            message: "Created ABA successfully.",
            code: 200,
        });
    } else {
        fs.unlinkSync(csvPath);
        return res.status(400).json({
            success: false,
            result: null,
            message: "Cannot create ABA",
            errorArrays: fileResult.error,
            code: 200,
        });
    }
};

exports.generateABA = async function (req, res) {
    var pemitterInfor = req.body.pemitter_infor;
    var recevierInforArrays = req.body.recevier_infor_arrays;
    var contentOfHeader01 = [];
    contentOfHeader01.push(0);
    contentOfHeader01.push(1);
    contentOfHeader01.push(pemitterInfor.name_of_user_bank);
    contentOfHeader01.push(pemitterInfor.name_of_supplying_file);
    contentOfHeader01.push(pemitterInfor.apca_number);
    contentOfHeader01.push(pemitterInfor.description);
    contentOfHeader01.push(pemitterInfor.date_processed);
    contentOfHeader01.push("");
    contentOfHeader01.push("");
    contentOfHeader01.push("");
    contentOfHeader01.push("");
    contentOfHeader01.push("");

    var contentItemArrays = [];
    for (var i = 0; i < recevierInforArrays.length; i++) {
        var item = recevierInforArrays[i];
        var content = [];
        content.push(1);
        content.push(item.bsb);
        content.push(item.account_number);
        content.push(item.indicator);
        content.push(item.transaction_code);
        content.push(item.amount);
        content.push('"' + item.title_of_account + '"');
        content.push('"' + item.lodgement_reference + '"');
        content.push(pemitterInfor.trace_record);
        content.push(pemitterInfor.account_number);
        content.push('"' + pemitterInfor.name_of_remitter + '"');
        content.push(item.amount_of_withholding_tax);
        contentItemArrays.push(content);
    }

    var contentArrays = await createContentOfAbaFile(
        contentOfHeader01,
        contentItemArrays
    );
    var fileName = "csv" + "-" + Date.now() + ".csv";
    var csvPath = `${path.resolve("./", configModel.PRIVATE_SHARED_FILES_URL)}/files/csv/` + fileName;
    let writeStream = fs.createWriteStream(csvPath);
    for (var i = 0; i < contentArrays.length; i++) {
        writeStream.write(contentArrays[i].join(",") + "\n", () => {
        });
    }
    writeStream.end();
    writeStream
        .on("finish", async () => {
            //Convert CSV to ABA file
            var data = fs.readFileSync(csvPath, "ascii");
            var fileResult = abaConverter.generateABAFile(data);
            if (fileResult.success) {
                const writeFile = promisify(fs.writeFile);
                var abaPath = `${path.resolve("./", configModel.PRIVATE_SHARED_FILES_URL)}/files/aba/` + fileName.replace(/csv/g, "aba");
                await writeFile(abaPath, fileResult.content);
                return res.json({
                    success: true,
                    result: {csv: csvPath, aba: abaPath},
                    message: "Created ABA successfully.",
                    code: 200,
                });
            } else {
                fs.unlinkSync(csvPath);
                return res.status(400).json({
                    success: false,
                    result: null,
                    message: "Cannot create ABA",
                    errorArrays: fileResult.error,
                    code: 200,
                });
            }
        })
        .on("error", (err) => {
            fs.unlinkSync(csvPath);
            return res.status(400).json({
                success: false,
                result: null,
                message: "Cannot create ABA",
                errorArrays: fileResult.error,
                code: 200,
            });
        });
};

async function createContentOfAbaFile(contentOfHeader01, contentItemArrays) {
    var contentArrays = [];
    //=======Header========//
    var header01 = [];
    header01.push("Always 0");
    header01.push("Always 1");
    header01.push("Name of User's Bank (3 characters)");
    header01.push("Name of User ID supplying file");
    header01.push("APCA User ID of User supplying file");
    header01.push("Description of entries on file e.g. DEBTORS or PAYROLL");
    header01.push("Date to be processed (DDMMYY)");
    header01.push("");
    header01.push("");
    header01.push("");
    header01.push("");
    header01.push("");
    contentArrays.push(header01);
    contentArrays.push(contentOfHeader01);

    //======Payment Content===========//
    var headerContent = [];
    headerContent.push("Always 1");
    headerContent.push("Bank/State/Branch Number (XXX-XXX)");
    headerContent.push("Account number to be credited/debited");
    headerContent.push("\"Indicator (blank, 'n', 'w', 'x' or 'y')\"");
    headerContent.push("Transaction Code");
    headerContent.push("Amount  (In cents)");
    headerContent.push("Title of Account to be credited/debited");
    headerContent.push("Lodgement Reference");
    headerContent.push("Trace Record (XXX-XXX)");
    headerContent.push("Account number");
    headerContent.push("Name of Remitter");
    headerContent.push("Amount of Withholding Tax");
    contentArrays.push(headerContent);
    var totalAmount = 0;
    for (var i = 0; i < contentItemArrays.length; i++) {
        contentArrays.push(contentItemArrays[i]);
        totalAmount += parseFloat(contentItemArrays[i][5]);
    }
    //==========Bottom content======//
    var bottomHeader = [];
    bottomHeader.push("Always 7");
    bottomHeader.push("Must be 999-999");
    bottomHeader.push("Net Total Amount (In cents)");
    bottomHeader.push("Credit Total Amount  (In cents)");
    bottomHeader.push("Debit Total Amount   (In cents)");
    bottomHeader.push("Count of Records Type 1");
    bottomHeader.push("");
    bottomHeader.push("");
    bottomHeader.push("");
    bottomHeader.push("");
    bottomHeader.push("");
    bottomHeader.push("");
    contentArrays.push(bottomHeader);
    var bottomContent = [];
    bottomContent.push("7");
    bottomContent.push("999-999");
    bottomContent.push("0");
    bottomContent.push("");
    bottomContent.push(totalAmount);
    bottomContent.push(contentItemArrays.length);
    bottomContent.push("");
    bottomContent.push("");
    bottomContent.push("");
    bottomContent.push("");
    bottomContent.push("");
    bottomContent.push("");
    contentArrays.push(bottomContent);

    return contentArrays;
}

module.exports.createContentOfAbaFile = createContentOfAbaFile;

exports.generateCodeForCompany = async function (req, res) {
    var companies = await CompanyModel.find({});
    for (var i = 0; i < companies.length; i++) {
        await CompanyModel.findOneAndUpdate(
            {_id: companies[i]._id},
            {
                $set: {
                    cashdid_code: i,
                },
            }
        );
    }
    return res.json({success: true});
};

exports.generateCodeForStaff = async function (req, res) {
    var staffs = await StaffModel.find({});
    for (var i = 0; i < staffs.length; i++) {
        await StaffModel.findOneAndUpdate(
            {_id: staffs[i]._id},
            {
                $set: {
                    cashdid_code: i,
                },
            }
        );
    }
    return res.json({success: true});
};

exports.logout = async function (req, res) {
    if (req.is_admin == 0) {
        if (!req.body.staff_id) {
            return res.status(400).json({
                success: false,
                result: null,
                message: 'The field "staff_id" is required.',
                code: 400,
                errorCode: "REQUIRE_STAFF_ID",
            });
        }
    }
    if (!req.body.device_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "device_id" is required.',
            code: 400,
            errorCode: "REQUIRE_DEVICE_ID",
        });
    }
    if (req.body.device_id) {
        if (req.is_admin == 0) {
            await DeviceModel.deleteMany({
                staff_id: new mongoose.Types.ObjectId(req.body.staff_id),
                device_id: req.body.device_id,
            });
        }
        await AppRefreshToken.deleteMany({
            user_id: req.user_id,
            device_id: req.body.device_id,
        });
    } else {
        if (req.is_admin == 0) {
            await DeviceModel.deleteMany({
                staff_id: new mongoose.Types.ObjectId(req.body.staff_id),
            });
        }
    }
    return res.json({success: true, result: null, message: "", code: 200});
};

exports.getPaymentVerficationCode = async function (req, res) {
    if (!req.query.staff_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "staff_id" is required.',
            code: 400,
            errorCode: "REQUIRE_STAFF_ID",
        });
    }
    var staff = await StaffModel.findOne({
        _id: new mongoose.Types.ObjectId(req.query.staff_id),
    });
    var company = await CompanyModel.findOne({_id: staff.company_id});
    var user = await User.findOne({_id: req.user_id});

    if (company.is_verify_code_by_sms != null && !company.is_verify_code_by_sms) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "No verify payment by SMS",
            code: 400,
            errorCode: "NO_VERIFY_PAYMENT",
        });
    } else {
        if (user.mobile == null) {
            return res.status(400).json({
                success: false,
                result: null,
                message: 'The field "phone number" is required.',
                code: 400,
                errorCode: "REQUIRE_PHONE_NUMBER",
            });
        }
    }
    var verificationCode = await PaymentVerificationCodeMode.find({
        user_id: user._id,
        staff_id: staff._id,
    })
        .sort({created_date: -1})
        .limit(1);
    var VALID_TIME = 40 * 1000;
    var LIMITED_TIME = 60 * 1000;
    if (verificationCode.length > 0) {
        var createdDate = new Date(verificationCode[0].created_date);
        var now = new Date();
        var diffTime = now.getTime() - createdDate.getTime();
        if (diffTime < LIMITED_TIME) {
            var remainTime = LIMITED_TIME - diffTime;
            var validTime = 0;
            if (diffTime < VALID_TIME) {
                validTime = VALID_TIME - diffTime;
            }
            return res.status(400).json({
                success: false,
                remainTime: remainTime,
                validTime: validTime,
                message: "Please resend code within " + diffTime / 1000 + "s",
                code: 400,
                errorCode: "ERROR_RESEND_MULTIPLE_TIME",
            });
        }
    }

    await PaymentVerificationCodeMode.deleteMany({
        staff_id: staff._id,
        user_id: req.user_id,
    });

    var code = randomCode();
    // Send code via SMS
    var smsResult = await commonController.sendSms(
        user.mobile,
        "Your CashD verification code is: " + code
    );
    if (smsResult.sid == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Twilio: " + smsResult.message,
            code: 400,
            errorCode: "ERROR_FROM_TWILIO",
        });
    }
    var currentDate = new Date();
    var paymentVerificationCodeMode = new PaymentVerificationCodeMode({
        payment_verification_code: code,
        user_id: user._id,
        staff_id: staff._id,
        created_date: currentDate,
        expire_time: new Date(currentDate.getTime() + VALID_TIME)
    });
    await paymentVerificationCodeMode.save();
    return res.json({
        success: true,
        remainTime: LIMITED_TIME,
        validTime: VALID_TIME,
        message: "Get Payment Verification Code successfully.",
        code: 200,
    });
};

exports.verifyPaymentCode = async function (req, res) {
    if (!req.body.staff_id) {
        return res.status(400).json({ success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID" });
    }
    const {user_id} = req
    const {staff_id, otc} = req.body
    
    const userId = new mongoose.Types.ObjectId(user_id)
    const staffId = new mongoose.Types.ObjectId(staff_id)

    const otcObject = await OTCService.getOTC(otc, staffId, userId)
    if(otcObject){
        const now = new Date();
        const expireTime = new Date(otcObject.expire_time);
        if(now.getTime() > expireTime.getTime()){
            await OTCService.removeOTCs(staffId, userId);
            return res.status(400).json({success: false, message: 'The OTC has expired', code: 400, errorCode: "PAYMENT_VERIFICATION_CODE_EXPIRED"}); 
        }
        return res.json({success: true, otcID : encodeBase64(otc), message: 'The OTC has been verified successfully.', code: 200}); 
    } else {
        return res.status(400).json({success: false, message: 'The OTC is invalid.', code: 400, errorCode: "PAYMENT_VERIFICATION_CODE_INVALID"});
    }
}

exports.request = async function (req, res) {
    if (!req.body.url) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "url" is required.',
            code: 400,
            errorCode: "REQUIRE_URL",
        });
    }
    if (!req.body.headers) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "headers" is required.',
            code: 400,
            errorCode: "REQUIRE_HEADERS",
        });
    }
    let url = req.body.url;
    if (req.body.params != null) {
        request.post(
            {
                url: url,
                headers: req.body.headers,
                data: req.body.params,
                json: true,
            },
            function (error, response, data) {
                if (!error && response.statusCode === 200) {
                    res.status(200).json({
                        code: response.statusCode,
                        message: response.statusMessage,
                        data: data,
                    });
                } else {
                    if (response != null) {
                        res.status(response.statusCode).json({
                            code: response.statusCode,
                            message: response.statusMessage,
                        });
                    } else {
                        res.status(202).json({
                            code: 202,
                            message: error,
                        });
                    }
                }
            }
        );
    } else {
        request.get(
            {
                url: url,
                headers: req.body.headers,
                json: true,
            },
            function (error, response, data) {
                if (!error && response.statusCode === 200) {
                    res.status(200).json({
                        code: response.statusCode,
                        message: response.statusMessage,
                        data: data,
                    });
                } else {
                    if (response != null) {
                        res.status(response.statusCode).json({
                            code: response.statusCode,
                            message: response.statusMessage,
                        });
                    } else {
                        res.status(202).json({
                            code: 202,
                            message: error,
                        });
                    }
                }
            }
        );
    }
};

exports.request = async function (req, res) {
    if (!req.body.url) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "url" is required.',
            code: 400,
            errorCode: "REQUIRE_URL",
        });
    }
    if (!req.body.headers) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "headers" is required.',
            code: 400,
            errorCode: "REQUIRE_HEADERS",
        });
    }
    let url = req.body.url;
    if (req.body.params != null) {
        request.post(
            {
                url: url,
                headers: req.body.headers,
                data: req.body.params,
                json: true,
            },
            function (error, response, data) {
                if (!error && response.statusCode === 200) {
                    res.status(200).json({
                        code: response.statusCode,
                        message: response.statusMessage,
                        data: data,
                    });
                } else {
                    if (response != null) {
                        res.status(response.statusCode).json({
                            code: response.statusCode,
                            message: response.statusMessage,
                        });
                    } else {
                        res.status(202).json({
                            code: 202,
                            message: error,
                        });
                    }
                }
            }
        );
    } else {
        request.get(
            {
                url: url,
                headers: req.body.headers,
                json: true,
            },
            function (error, response, data) {
                if (!error && response.statusCode === 200) {
                    res.status(200).json({
                        code: response.statusCode,
                        message: response.statusMessage,
                        data: data,
                    });
                } else {
                    if (response != null) {
                        res.status(response.statusCode).json({
                            code: response.statusCode,
                            message: response.statusMessage,
                        });
                    } else {
                        res.status(202).json({
                            code: 202,
                            message: error,
                        });
                    }
                }
            }
        );
    }
};

exports.requestRawForm = async function (req, res) {
    if (!req.body.url) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "url" is required.',
            code: 400,
            errorCode: "REQUIRE_URL",
        });
    }
    if (!req.body.headers) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "headers" is required.',
            code: 400,
            errorCode: "REQUIRE_HEADERS",
        });
    }
    let url = req.body.url;
    if (req.body.params != null) {
        request.post(
            {
                url: url,
                headers: req.body.headers,
                form: JSON.stringify(req.body.params),
                json: true,
            },
            function (error, response, data) {
                if (!error && response.statusCode === 200) {
                    res.status(200).json({
                        code: response.statusCode,
                        message: response.statusMessage,
                        data: data,
                    });
                } else {
                    if (response != null) {
                        res.status(response.statusCode).json({
                            code: response.statusCode,
                            message: response.statusMessage,
                            data: data,
                        });
                    } else {
                        res.status(202).json({
                            code: 202,
                            message: error,
                            data: data,
                        });
                    }
                }
            }
        );
    } else {
        request.get(
            {
                url: url,
                headers: req.body.headers,
                json: true,
            },
            function (error, response, data) {
                if (!error && response.statusCode === 200) {
                    res.status(200).json({
                        code: response.statusCode,
                        message: response.statusMessage,
                        data: data,
                    });
                } else {
                    if (response != null) {
                        res.status(response.statusCode).json({
                            code: response.statusCode,
                            message: response.statusMessage,
                            data: data,
                        });
                    } else {
                        res.status(202).json({
                            code: 202,
                            message: error,
                            data: data,
                        });
                    }
                }
            }
        );
    }
};

exports.requestFormData = async function (req, res) {
    if (!req.body.url) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "url" is required.',
            code: 501,
            errorCode: "REQUIRE_URL",
        });
    }
    if (!req.body.headers) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "headers" is required.',
            code: 501,
            errorCode: "REQUIRE_HEADERS",
        });
    }
    if (!req.body.params) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "params" is required.',
            code: 501,
            errorCode: "REQUIRE_PAMRAMS",
        });
    }

    let url = req.body.url;
    var formData = querystring.stringify(req.body.params);
    var contentLength = formData.length;

    request(
        {
            uri: url,
            headers: req.body.headers,
            body: formData,
            method: "POST",
        },
        function (error, response, data) {
            if (!error && response.statusCode === 200) {
                res.status(200).json({
                    code: response.statusCode,
                    message: response.statusMessage,
                    data: data,
                });
            } else {
                if (response != null) {
                    res.status(response.statusCode).json({
                        code: response.statusCode,
                        message: response.statusMessage,
                    });
                } else {
                    res.status(202).json({
                        code: 202,
                        message: error,
                    });
                }
            }
        }
    );
};

exports.addSuburb = async (req, res) => {
    if (req.body.suburbs) {
        req.body.suburbs.forEach(async (element) => {
            var suburb = new SuburModel();
            suburb.name = element.name ? element.name : null;
            suburb.state_id = element.stateId ? element.stateId : null;
            suburb.state_code = element.stateCode ? element.stateCode : null;
            suburb.country_id = element.countryId ? element.countryId : null;
            suburb.country_code = element.countryCode ? element.countryCode : null;
            suburb.latitude = element.latitude ? element.latitude : null;
            suburb.longitude = element.longitude ? element.longitude : null;
            suburb.flag = element.flag ? element.flag : null;
            suburb.wikiDataId = element.wikiDataId ? element.wikiDataId : null;
            suburb.created_at = new Date();
            suburb.modified_at = new Date();
            await suburb.save();
        });
        return res.json({success: true, result: null, message: "", code: 200});
    } else {
        return res.json({success: true, result: null, message: "", code: 200});
    }
};

exports.addState = async (req, res) => {
    if (req.body.states) {
        req.body.states.forEach(async (element) => {
            var state = new StateModel();
            state.id_key = element.id;
            state.name = element.name ? element.name : null;
            state.country_id = element.countryId ? element.countryId : null;
            state.country_code = element.countryCode ? element.countryCode : null;
            state.fips_code = element.fipsCode ? element.fipsCode : null;
            state.iso2 = element.iso2 ? element.iso2 : null;
            state.flag = element.flag ? element.flag : null;
            state.wikiDataId = element.wikiDataId ? element.wikiDataId : null;
            state.created_at = new Date();
            state.modified_at = new Date();
            await state.save();
        });
        return res.json({success: true, result: null, message: "", code: 200});
    } else {
        return res.json({success: false, result: null, message: "", code: 200});
    }
};

exports.addCountry = async (req, res) => {
    if (req.body.countries) {
        req.body.countries.forEach(async (element) => {
            var country = new CountryModel();
            country.id_key = element.id;
            country.name = element.name ? element.name : null;
            country.iso3 = element.iso3 ? element.iso3 : null;
            country.iso2 = element.iso2 ? element.iso2 : null;
            country.phone_code = element.phoneCode ? element.phoneCode : null;
            country.capital = element.capital ? element.capital : null;
            country.currency = element.currency ? element.currency : null;
            country.flag = element.flag ? element.flag : null;
            country.wikiDataId = element.wikiDataId ? element.wikiDataId : null;
            country.created_at = new Date();
            country.modified_at = new Date();
            await country.save();
        });
        return res.json({success: true, result: null, message: "", code: 200});
    } else {
        return res.json({success: false, result: null, message: "", code: 200});
    }
};

exports.getCountry = async (req, res) => {
    let countries = await CountryModel.find().sort({name: 1});
    return res.json({success: true, result: countries, message: "", code: 200});
};

exports.getState = async (req, res) => {
    let where = {};
    if (req.query.countryId) {
        where = {country_id: req.query.countryId};
    }
    let states = await StateModel.find(where).sort({iso2: 1});
    return res.json({success: true, result: states, message: "", code: 200});
};

exports.getSuburb = async (req, res) => {
    let where = {};
    const {countryId, stateId} = req.query;
    if (countryId == 14 && stateId != 0) {
        where = {country_id: countryId, state_id: stateId};
    }

    if (countryId == 14 && stateId == 0) {
        where = {country_id: countryId};
    }

    if (countryId != 14) {
        return res.json({success: false, result: null, message: "", code: 200});
    } else {
        let suburbs = await SuburModel.find(where).sort({name: 1});
        return res.json({success: true, result: suburbs, message: "", code: 200});
    }
};

exports.deleteState = async (req, res) => {
    const {states} = req.body;
    if (states.length > 0) {
        states.forEach(async (item) => {
            await StateModel.findOneAndDelete({id_key: item});
        });
    }
    return res.send({success: true, code: 200, result: null});
};

exports.deleteSuburb = async (req, res) => {
    const {suburbs} = req.body;
    if (suburbs.length > 0) {
        suburbs.forEach(async (item) => {
            await SuburModel.findOneAndDelete({_id: item});
        });
    }
    return res.send({success: true, code: 200, result: null});
};

exports.saveLog = async (req, res) => {
    if (!req.body.staff_id) {
        return res.send({success: false, code: 400, result: "Staff id not null"});
    }
    let data = {
        staff_id: req.body.staff_id,
        user_id: req.user_id,
        create_date: Date.now()
    };

    await UserLogModel.create(data);

    return res.send({success: true, code: 200, result: null});
};

exports.getLogs = async (req, res) => {
    const userId = req.user_id;
    let page = +req.query.page,
        pageSize = +req.query.pageSize;
    if (!page && !pageSize) {
        page = 0;
        pageSize = 10;
    }
    const user = await User.findOne({_id: mongoose.Types.ObjectId(userId)});
    let userLogs;
    if (user.is_admin) {
        userLogs = await UserLogModel.aggregate([
            {
                $lookup: {
                    from: "staffs",
                    localField: "staff_id",
                    foreignField: "_id",
                    as: "staff",
                },
            },
            {
                $unwind: {
                    path: "$staff",
                    preserveNullAndEmptyArrays: true,
                },
            },
            {
                $lookup: {
                    from: "companies",
                    localField: "staff.company_id",
                    foreignField: "_id",
                    as: "company",
                },
            },
            {
                $unwind: {
                    path: "$company",
                    preserveNullAndEmptyArrays: true,
                },
            },
            {
                $lookup: {
                    from: "users",
                    localField: "user_id",
                    foreignField: "_id",
                    as: "user",
                },
            },
            {
                $unwind: {
                    path: "$user",
                    preserveNullAndEmptyArrays: true,
                },
            },
            {$match: {"user.fullname": new RegExp(req.body.userName, "i")}},
            {$sort: {create_date: -1}},
            {$skip: page * pageSize},
            {$limit: pageSize},
        ]);
    } else {
        userLogs = await UserLogModel.aggregate([
            {
                $lookup: {
                    from: "staffs",
                    localField: "staff_id",
                    foreignField: "_id",
                    as: "staff",
                },
            },
            {
                $unwind: {
                    path: "$staff",
                    preserveNullAndEmptyArrays: true,
                },
            },
            {
                $lookup: {
                    from: "companies",
                    localField: "staff.company_id",
                    foreignField: "_id",
                    as: "company",
                },
            },
            {
                $unwind: {
                    path: "$company",
                    preserveNullAndEmptyArrays: true,
                },
            },
            {
                $match: {
                    $expr: {$eq: ["$company._id", "$staff.company_id"]},
                },
            },
            {
                $lookup: {
                    from: "users",
                    localField: "user_id",
                    foreignField: "_id",
                    as: "user",
                },
            },
            {
                $unwind: {
                    path: "$user",
                    preserveNullAndEmptyArrays: true,
                },
            },
            {$match: {"user.fullname": new RegExp(req.body.userName, "i")}},
            {$sort: {create_date: -1}},
            {$skip: page * pageSize},
            {$limit: pageSize},
        ]);
    }

    return res.send({success: true, code: 200, result: userLogs});
};

exports.getNotifications = async function (req, res) {
    let condition;
    if (req.is_admin == 1) {
        condition = {from: "ADMIN"};
    } else {
        if (!req.body.company_ids) {
            return res.status(400).json({
                success: false,
                result: null,
                message: 'The field "company_ids" is required.',
                code: 400,
                errorCode: "REQUIRE_COMPANY_IDS"
            });
        }
        var companyIds = req.body.company_ids.map(function (item) {
            return new mongoose.Types.ObjectId(item)
        })
        const staffs = await StaffModel.find({company_id: {$in: companyIds}});
        if (staffs && staffs.length > 0) {
            let staffIds = [];
            staffs.forEach(item => {
                staffIds.push(item._id);
            });
            condition = {
                $or: [
                    {
                        from: "COMPANY",
                        $or: [{sender_staff_id: {$in: staffIds}}, {receiver_staff_id: {$in: staffIds}}]
                    },
                    {from: "SYSTEM", company_id: {$in: companyIds}},
                    {from: "ADMIN"}
                ]
            };
        } else {
            return res.json({success: true, result: [], totalItem: 0});
        }
    }

    if (condition) {
        const notifications = await AlertNotificationModel.aggregate([
            {$match: condition},
            {$sort: {"created_date": -1}},
            {$skip: +req.query.page * +req.query.pageSize},
            {$limit: +req.query.pageSize}
        ]).allowDiskUse(true).exec();

        const countItem = await AlertNotificationModel.countDocuments(condition);
        return res.json({success: true, result: notifications, totalItem: countItem});

    }

    return res.json({success: true, result: [], totalItem: 0});

}

exports.sendNotificationToAllUsers = async function (req, res) {
    if (!req.body.message) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "message" is required.',
            code: 400,
            errorCode: "REQUIRE_MESSAGE",
        });
    }

    const deviceTokens = await DeviceModel.aggregate([
        {
            $group: {
                _id: "$os",
                arrayOSTokens: {$push: "$device_token"}
            }
        },
        {
            $sort: {"_id": 1}
        }
    ]);

    const arrayIOSTokens = deviceTokens[0]?.arrayOSTokens;
    const arrayAndroidTokens = deviceTokens[1]?.arrayOSTokens;

    await pushNotification.sendNotifications(arrayAndroidTokens, arrayIOSTokens, "CashD", req.body.message, "", "CashD", "ADMIN_NOTIFY", "", "", "");

    try {
        const notification = new AlertNotificationModel();
        notification.content = req.body.message;
        notification.from = "ADMIN";
        notification.type = "ADMIN_NOTIFY";
        notification.type_name = "System";
        notification.created_date = new Date();
        const result = await notification.save();
    } catch (error) {
        console.log(error);
    }

    return res.json({
        success: true,
        result: null,
        message: "Send notification successfully.",
        code: 200,
    });
};

exports.getNotificationList = async (req, res) => {
    let condition, page = 0, pageSize = 100;
    if (req.query.page != null && req.query.pageSize != null) {
        page = parseInt(req.query.page);
        pageSize = parseInt(req.query.pageSize);
    }

    const staff = await StaffModel.findById(req.query.staff_id);

    if (!staff) {
        return res.json({
            success: false,
            result: [],
            message: 'Get notifications failed.',
            code: 200,
            errorCode: "GET_NOTIFICATIONS_FAILED"
        });
    }

    if (req.is_allow_login_other_system === 1) {
        condition = {
            $or: [
                {
                    from: "COMPANY",
                    $or: [{receiver_staff_id: staff._id}]
                },
                {from: "SYSTEM", company_id: staff.company_id},
                {from: "ADMIN"}
            ],
            created_date: {"$gte": new Date(staff.created_date)},
        };
    } else {
        condition = {
            $or: [
                {
                    from: "COMPANY",
                    $or: [{receiver_staff_id: staff._id}]
                },
                {from: "ADMIN"}
            ],
            created_date: {"$gte": new Date(staff.created_date)}
        };
    }

    const notifications = await AlertNotificationModel.aggregate([
        {$match: condition},
        {
            $lookup: {
                from: "mark_notifications",
                let: {"notification_id": "$_id"},
                pipeline: [
                    {
                        "$match": {
                            "$expr": {
                                "$and": [
                                    {
                                        "$eq": ["$notification_id", "$$notification_id"]
                                    },
                                    {
                                        "$eq": ["$user_id", staff.user_id]
                                    }
                                ]
                            }
                        }
                    }
                ],
                as: 'mark_notification'
            }
        },
        {
            $addFields: {
                is_marked: {
                    $cond: {
                        if: {$eq: ["$from", "ADMIN"]},
                        then: {
                            $cond: {
                                if: {$eq: [{$arrayElemAt: ["$mark_notification.is_marked", 0]}, true]},
                                then: true,
                                else: false
                            }
                        },
                        else: "$is_marked"
                    }
                }
            }
        },
        {
            $addFields: {
                is_deleted: {
                    $cond: {
                        if: {$eq: ["$from", "ADMIN"]},
                        then: {
                            $cond: {
                                if: {$eq: [{$arrayElemAt: ["$mark_notification.is_deleted", 0]}, true]},
                                then: true,
                                else: false
                            }
                        },
                        else: "$is_deleted"
                    }
                }
            }
        },
        {
            $match: {is_deleted: {$ne: true}}
        },
        {
            $project: {
                mark_notification: 0
            }
        },
        {$sort: {"created_date": -1}},
        {$skip: page * pageSize},
        {$limit: pageSize}
    ]);
    return res.json({
        success: true,
        result: notifications,
        message: 'Get notifications successfully.',
        code: 200,
        errorCode: "GET_NOTIFICATIONS_SUCCESFULLY"
    });
}

exports.markNotification = async (req, res) => {
    const {notification_id, staff_id, is_mark_all} = req.body;
    const staff = await StaffModel.findById(staff_id);
    try {
        if (is_mark_all) {
            let condition;
            if (req.is_allow_login_other_system === 1) {
                condition = {
                    $or: [
                        {
                            from: "COMPANY",
                            $or: [{receiver_staff_id: staff._id}]
                        },
                        {from: "SYSTEM", company_id: staff.company_id},
                        {from: "ADMIN"}
                    ],
                    created_date: {"$gte": new Date(staff.created_date)},
                };
            } else {
                condition = {
                    $or: [
                        {
                            from: "COMPANY",
                            $or: [{receiver_staff_id: staff._id}]
                        },
                        {from: "ADMIN"}
                    ],
                    created_date: {"$gte": new Date(staff.created_date)}
                };
            }

            const notifications = await AlertNotificationModel.aggregate([
                {$match: condition},
                {
                    $lookup: {
                        from: "mark_notifications",
                        let: {"notification_id": "$_id"},
                        pipeline: [
                            {
                                "$match": {
                                    "$expr": {
                                        "$and": [
                                            {
                                                "$eq": ["$notification_id", "$$notification_id"]
                                            },
                                            {
                                                "$eq": ["$user_id", staff.user_id]
                                            }
                                        ]
                                    }
                                }
                            }
                        ],
                        as: 'mark_notification'
                    }
                },
                {
                    $addFields: {
                        is_marked: {
                            $cond: {
                                if: {$eq: ["$from", "ADMIN"]},
                                then: {
                                    $cond: {
                                        if: {$eq: [{$arrayElemAt: ["$mark_notification.is_marked", 0]}, true]},
                                        then: true,
                                        else: false
                                    }
                                },
                                else: "$is_marked"
                            }
                        }
                    }
                },
                {
                    $addFields: {
                        is_deleted: {
                            $cond: {
                                if: {$eq: ["$from", "ADMIN"]},
                                then: {
                                    $cond: {
                                        if: {$eq: [{$arrayElemAt: ["$mark_notification.is_deleted", 0]}, true]},
                                        then: true,
                                        else: false
                                    }
                                },
                                else: "$is_deleted"
                            }
                        }
                    }
                },
                {
                    $match: {is_deleted: {$ne: true}}
                }
            ]);

            if (notifications.length > 0) {
                notifications.forEach(async item => {
                    if (item.from == "ADMIN") {
                        if (item.mark_notification.length > 0) {
                            await MarkNotificationsModel.findByIdAndUpdate(item.mark_notification[0]._id, {is_marked: true});
                        } else {
                            let markNotification = await MarkNotificationsModel();
                            markNotification.user_id = req.user_id;
                            markNotification.notification_id = item._id;
                            markNotification.is_marked = true;
                            await markNotification.save();
                        }
                    } else {
                        await AlertNotificationModel.findByIdAndUpdate(item._id, {is_marked: true});
                    }
                })
            }
        } else {
            const notification = await AlertNotificationModel.findById(notification_id);
            if (notification) {
                if (notification.from === "ADMIN") {
                    const markNotification = await MarkNotificationsModel.findOneAndUpdate({
                        user_id: req.user_id,
                        notification_id: notification_id
                    }, {is_deleted: true});
                    if (!markNotification) {
                        let markNotificationModel = await MarkNotificationsModel();
                        markNotificationModel.user_id = req.user_id;
                        markNotificationModel.notification_id = notification_id;
                        markNotificationModel.is_marked = true;
                        await markNotificationModel.save();
                    }
                } else {
                    await AlertNotificationModel.findByIdAndUpdate(notification_id, {is_marked: true});
                }
            }
        }
    } catch (error) {
        console.log(error);
    }
    return res.json({
        success: true,
        result: [],
        message: 'Mark notification successfully.',
        code: 200,
        errorCode: "MARK_NOTIFICATION_SUCCESFULLY"
    });
}

exports.deleteNotification = async (req, res) => {
    const {notification_id, staff_id, is_delete_all} = req.body;
    const staff = await StaffModel.findById(staff_id);
    try {
        if (is_delete_all) {
            let condition;
            if (req.is_allow_login_other_system === 1) {
                condition = {
                    $or: [
                        {
                            from: "COMPANY",
                            $or: [{receiver_staff_id: staff._id}]
                        },
                        {from: "SYSTEM", company_id: staff.company_id},
                        {from: "ADMIN"}
                    ],
                    created_date: {"$gte": new Date(staff.created_date)},
                };
            } else {
                condition = {
                    $or: [
                        {
                            from: "COMPANY",
                            $or: [{receiver_staff_id: staff._id}]
                        },
                        {from: "ADMIN"}
                    ],
                    created_date: {"$gte": new Date(staff.created_date)}
                };
            }

            const notifications = await AlertNotificationModel.aggregate([
                {$match: condition},
                {
                    $lookup: {
                        from: "mark_notifications",
                        let: {"notification_id": "$_id"},
                        pipeline: [
                            {
                                "$match": {
                                    "$expr": {
                                        "$and": [
                                            {
                                                "$eq": ["$notification_id", "$$notification_id"]
                                            },
                                            {
                                                "$eq": ["$user_id", staff.user_id]
                                            }
                                        ]
                                    }
                                }
                            }
                        ],
                        as: 'mark_notification'
                    }
                },
                {
                    $addFields: {
                        is_deleted: {
                            $cond: {
                                if: {$eq: ["$from", "ADMIN"]},
                                then: {
                                    $cond: {
                                        if: {$eq: [{$arrayElemAt: ["$mark_notification.is_deleted", 0]}, true]},
                                        then: true,
                                        else: false
                                    }
                                },
                                else: "$is_deleted"
                            }
                        }
                    }
                },
                {
                    $match: {is_deleted: {$ne: true}}
                }
            ]);

            if (notifications.length > 0) {
                notifications.forEach(async item => {
                    if (item.from == "ADMIN") {
                        if (item.mark_notification.length > 0) {
                            await MarkNotificationsModel.findByIdAndUpdate(item.mark_notification[0]._id, {is_deleted: true});
                        } else {
                            let markNotification = await MarkNotificationsModel();
                            markNotification.user_id = req.user_id;
                            markNotification.notification_id = item._id;
                            markNotification.is_deleted = true;
                            await markNotification.save();
                        }
                    } else {
                        await AlertNotificationModel.findByIdAndUpdate(item._id, {is_deleted: true});
                    }
                })
            }
        } else {
            const notification = await AlertNotificationModel.findById(notification_id);
            if (notification) {
                if (notification.from === "ADMIN") {
                    const markNotification = await MarkNotificationsModel.findOneAndUpdate({
                        user_id: req.user_id,
                        notification_id: notification_id
                    }, {is_deleted: true});
                    if (!markNotification) {
                        let markNotificationModel = await MarkNotificationsModel();
                        markNotificationModel.user_id = req.user_id;
                        markNotificationModel.notification_id = notification_id;
                        markNotificationModel.is_deleted = true;
                        await markNotificationModel.save();
                    }
                } else {
                    await AlertNotificationModel.findByIdAndUpdate(notification_id, {is_deleted: true});
                }
            }
        }
    } catch (error) {
        console.log(error);
    }
    return res.json({
        success: true,
        result: [],
        message: 'Delete notification successfully.',
        code: 200,
        errorCode: "DELETE_NOTIFICATION_SUCCESFULLY"
    });
}

exports.countNewNotification = async (req, res) => {
    const staff = await StaffModel.findById(req.query.staff_id);
    let total = 0, condition;
    if (staff) {
        if (req.is_allow_login_other_system === 1) {
            condition = {
                $or: [
                    {
                        from: "COMPANY",
                        $or: [{receiver_staff_id: staff._id}]
                    },
                    {from: "SYSTEM", company_id: staff.company_id},
                    {from: "ADMIN"}
                ],
                created_date: {"$gte": new Date(staff.created_date)},
            };
        } else {
            condition = {
                $or: [
                    {
                        from: "COMPANY",
                        $or: [{receiver_staff_id: staff._id}]
                    },
                    {from: "ADMIN"}
                ],
                created_date: {"$gte": new Date(staff.created_date)}
            };
        }

        const notifications = await AlertNotificationModel.aggregate([
            {$match: condition},
            {
                $lookup: {
                    from: "mark_notifications",
                    let: {"notification_id": "$_id"},
                    pipeline: [
                        {
                            "$match": {
                                "$expr": {
                                    "$and": [
                                        {
                                            "$eq": ["$notification_id", "$$notification_id"]
                                        },
                                        {
                                            "$eq": ["$user_id", staff.user_id]
                                        }
                                    ]
                                }
                            }
                        }
                    ],
                    as: 'mark_notification'
                }
            },
            {
                $addFields: {
                    is_marked: {
                        $cond: {
                            if: {$eq: ["$from", "ADMIN"]},
                            then: {
                                $cond: {
                                    if: {$eq: [{$arrayElemAt: ["$mark_notification.is_marked", 0]}, true]},
                                    then: true,
                                    else: false
                                }
                            },
                            else: "$is_marked"
                        }
                    }
                }
            },
            {
                $addFields: {
                    is_deleted: {
                        $cond: {
                            if: {$eq: ["$from", "ADMIN"]},
                            then: {
                                $cond: {
                                    if: {$eq: [{$arrayElemAt: ["$mark_notification.is_deleted", 0]}, true]},
                                    then: true,
                                    else: false
                                }
                            },
                            else: "$is_deleted"
                        }
                    }
                }
            },
            {
                $match: {is_deleted: {$ne: true}, is_marked: {$ne: true}}
            }
        ]);

        total = notifications.length;
    }
    return res.json({
        success: true,
        result: {total},
        message: 'Count new notification successfully.',
        code: 200,
        errorCode: "COUNT_NEW_NOTIFICATION_SUCCESFULLY"
    });
}

var XeroTimesheetModel = require("../models/xero/xero_timesheet");
var XeroTimesheetRequestModel = require("../models/xero/xero_timesheet_request");
var KeyPayTimesheetModel = require("../models/keypay/keypay_timesheet");
var KeyPayTimesheetRequestModel = require("../models/keypay/keypay_timesheet_request");
var DeputyTimesheetRequestModel = require("../models/deputy_timesheet_request");
var DeputyTimesheetModel = require("../models/deputy_timesheet");
var DeductionModel = require("../models/deduction");
var PayDeductionModel = require("../models/pay_deduction");
exports.deleteCompanies = async (req, res) => {
    if (req.body.companies != null) {
        for (var i = 0; i < req.body.companies.length; i++) {
            var company = await CompanyModel.findOne({_id: new mongoose.Types.ObjectId(req.body.companies[i])})
            if (company != null) {
                var staffs = await StaffModel.find({company_id: company._id})
                for (var j = 0; j < staffs.length; j++) {
                    var staff = staffs[j]
                    //Delete pay period of each employee
                    await PayCalculate.deleteMany({staff_id: staff._id})
                    //Delete request of timesheet
                    await XeroTimesheetRequestModel.deleteMany({staff_id: staff._id})
                    await KeyPayTimesheetRequestModel.deleteMany({staff_id: staff._id})
                    await DeputyTimesheetRequestModel.deleteMany({staff_id: staff._id})
                    //Delete bank infor
                    await BankInforModel.deleteMany({staff_id: staff._id})
                    //Delete deduction
                    var payDeductions = await PayDeductionModel.find({staff_id: staff._id})
                    for (var k = 0; k < payDeductions.length; k++) {
                        await DeductionModel.findOneAndRemove({_id: payDeductions[k].deduction_id})
                    }
                    await PayDeductionModel.deleteMany({staff_id: staff._id})

                    var count = await StaffModel.count({user_id: staff.user_id})
                    if (count == 1) {
                        await User.findOneAndRemove({_id: staff.user_id})
                    }
                    await StaffModel.findOneAndRemove({_id: staff._id})
                }
                //Delete pay period of company
                await PayPeriod.deleteMany({company_id: company._id})
                //Delete timeshet
                await XeroTimesheetModel.deleteMany({company_id: company._id})
                await KeyPayTimesheetModel.deleteMany({company_id: company._id})
                await DeputyTimesheetModel.deleteMany({company_id: company._id})
                //Delete company
                await CompanyModel.findOneAndRemove({_id: company._id})
            }
        }
    }
    return res.json({success: true, result: []});
}

exports.addCities = async (req, res) => {
    if (req.body.cities) {
        req.body.cities.forEach(async (element) => {
            var city = new CityModel();
            city.name = element.name;
            city.state_id = element.state_id;
            city.state_code = element.state_code;
            city.country_id = element.country_id;
            city.country_code = element.country_code;
            city.latitude = element.latitude;
            city.longitude = element.longitude;
            await city.save();
        });
        return res.json({success: true, result: null, message: "", code: 200});
    } else {
        return res.json({success: true, result: null, message: "", code: 200});
    }
}

exports.getCities = async (req, res) => {
    if (!req.query.countryId && !req.query.stateId) {
        return res.json({success: true, result: [], message: "Get cities successfully.", code: 200});
    }
    let where = {};
    if (req.query.countryId) {
        where = {country_id: req.query.countryId};
    }
    if (req.query.stateId) {
        where = {...where, state_id: req.query.stateId};
    }
    let states = await CityModel.find(where).sort({name: 1});
    return res.json({success: true, result: states, message: "Get cities successfully.", code: 200});
}

exports.deleteCities = async (req, res) => {
    await CityModel.deleteMany();
    return res.send({success: true, code: 200, result: null});
}

exports.getGroups = async (req, res) => {
    if (!req.is_admin) {
        return res.status(403).send({
            success: false,
            result: null,
            message: "Forbidden.",
            code: 403,
        });
    }
    var page = 0, pageSize = 1000;
    if (req.query.page != null && req.query.pageSize != null && req.query.pageSize > 0) {
        page = parseInt(req.query.page);
        pageSize = parseInt(req.query.pageSize);
    }
    var queries = Array()
    if (req.query.keyword != null && req.query.keyword.length > 0) {
        queries.push({$match: {group_name: new RegExp(req.query.keyword, "i")}})
    }
    queries.push(
        {
            $lookup: {
                from: "companies",
                "let": {"company_ids": "$company_ids"},
                "pipeline": [
                    {
                        $match: {
                            "$expr": {
                                "$in": ["$_id", "$$company_ids"]
                            }
                        }
                    }
                ],
                as: 'companies'
            }
        },
        {
            $lookup: {
                from: "users",
                "let": {"manager_ids": "$manager_ids"},
                "pipeline": [
                    {
                        $match: {
                            "$expr": {
                                "$in": ["$_id", "$$manager_ids"]
                            }
                        }
                    }
                ],
                as: 'managers'
            }
        }
    )
    var totalCount = 0
    if (page == 0) {
        const countQuery = [...queries, {
            $group: {
                _id: null,
                count: {
                    $sum: 1
                }
            }
        }
        ]
        var count = await GroupModel.aggregate(countQuery)
        if (count != null && count.length > 0) {
            totalCount = count[0].count;
        }
    }
    queries.push(
        {
            $skip: page * pageSize
        },
        {
            $limit: pageSize
        },
        {
            $project: {company_ids: 0, manager_ids: 0, "managers.password": 0}
        }
    )
    var groups = await GroupModel.aggregate(queries)
    return res.json({
        success: true,
        totalCount: totalCount,
        result: groups,
        message: "Get groups successfully.",
        code: 200
    });
}

exports.activeGroup = async (req, res) => {
    if (!req.body.group_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "group_id" is required.',
            code: 400,
            errorCode: "REQUIRE_GROUP_ID",
        });
    }
    if (req.body.active == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "active" is required.',
            code: 400,
            errorCode: "REQUIRE_ACTIVE",
        });
    }
    if (![0, 1, 2].includes(Number(req.body.active))) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "active" must belong to [0, 1, 2].',
            code: 400,
            errorCode: "REQUIRE_VALID_ACTIVE",
        });
    }

    var group = await GroupModel.findOne({_id: new mongoose.Types.ObjectId(req.body.group_id)})
    if (group == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'Not group found.',
            code: 400,
            errorCode: "REQUIRE_CORRECT_GROUP_ID",
        });
    }

    await GroupModel.findOneAndUpdate({"_id": group._id},
        {
            $set: {
                is_active: req.body.active,
                updated_date: new Date()
            }
        });
    return res.json({success: true, result: null, message: "Update successfully.", code: 200});
}

exports.getGroupDetail = async (req, res) => {
    if (!req.is_admin) {
        return res.status(403).send({
            success: false,
            result: null,
            message: "Forbidden.",
            code: 403,
        });
    }
    if (!req.query.group_id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "group_id" is required.',
            code: 400,
            errorCode: "REQUIRE_GROUP_ID",
        });
    }
    var queries = [
        {$match: {_id: new mongoose.Types.ObjectId(req.query.group_id)}},
        {
            $lookup: {
                from: "companies",
                "let": {"company_ids": "$company_ids"},
                "pipeline": [
                    {
                        $match: {
                            "$expr": {
                                "$in": ["$_id", "$$company_ids"]
                            }
                        }
                    }
                ],
                as: 'companies'
            }
        },
        {
            $lookup: {
                from: "users",
                "let": {"manager_ids": "$manager_ids"},
                "pipeline": [
                    {
                        $match: {
                            "$expr": {
                                "$in": ["$_id", "$$manager_ids"]
                            }
                        }
                    }
                ],
                as: 'managers'
            }
        },
        {
            $project: {company_ids: 0, manager_ids: 0, "managers.password": 0}
        }
    ]

    var groups = await GroupModel.aggregate(queries)
    return res.json({
        success: true,
        result: groups.length > 0 ? groups[0] : null,
        message: "Get group successfully.",
        code: 200
    });
}

exports.createOrUpdateGroup = async (req, res) => {
    if (!req.is_admin) {
        return res.status(403).send({
            success: false,
            result: null,
            message: "Forbidden.",
            code: 403,
        });
    }
    if (!req.body.group_name) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "group_name" is required.',
            code: 400,
            errorCode: "REQUIRE_GROUP_NAME",
        });
    }
    var managerIds = new Array()
    try {
        var managerIdsJson = JSON.parse(req.body.manager_ids)
        if (managerIdsJson != null && Array.isArray(managerIdsJson)) {
            for (var i = 0; i < managerIdsJson.length; i++) {
                if (mongoose.Types.ObjectId.isValid(managerIdsJson[i])) {
                    managerIds.push(new mongoose.Types.ObjectId(managerIdsJson[i]))
                }
            }
        }
    } catch (e) {
    }
    var companyIds = new Array()
    try {
        var companyIdsJson = JSON.parse(req.body.company_ids)
        if (companyIdsJson != null && Array.isArray(companyIdsJson)) {
            for (var i = 0; i < companyIdsJson.length; i++) {
                if (mongoose.Types.ObjectId.isValid(companyIdsJson[i])) {
                    companyIds.push(new mongoose.Types.ObjectId(companyIdsJson[i]))
                }
            }
        }
    } catch (e) {
    }

    var groups = await GroupModel.find({ group_name: new RegExp("^" + req.body.group_name.toLowerCase() + "$", "i") });
    let group;
    let isUpdate = false;
    if (req.body.id != null && mongoose.Types.ObjectId.isValid(req.body.id)) {
        if (!groups[0]) {
            return res.status(400).json({
                success: false,
                result: null,
                message: 'Group not found.',
                code: 400,
                errorCode: "REQUIRE_CORRECT_GROUP_ID",
            });
        }
        isUpdate = true;
        if (groups[0]._id == req.body.id) {
            var logo = groups[0].logo
            var isTrueSet = (req.body.is_remove_logo.toLowerCase() === 'true');
            if (req.body.is_remove_logo != null && isTrueSet) {
                if (logo != null) {
                    //Remove old image
                    if (fs.existsSync("public/" + logo)) {
                        fs.unlinkSync("public/" + logo);
                    }
                }
                logo = null
            } else {
                if (req.file) {
                    if (logo != null) {
                        //Remove old image
                        if (fs.existsSync("public/" + logo)) {
                            fs.unlinkSync("public/" + logo);
                        }
                    }
                    logo = `/images/uploads/${req.file.filename}`;
                }
            }
            //Update group
            group = await GroupModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.id)},
                {
                    $set: {
                        group_name: req.body.group_name,
                        logo: logo,
                        manager_ids: managerIds,
                        company_ids: companyIds,
                        updated_date: new Date()
                    }
                },
                {returnDocument: "after"}
            );
        }
    } else {
        if (groups?.length >= 1) {
            return res.status(400).json({
                success: false,
                result: null,
                message: 'Group already exists.',
                code: 400,
                errorCode: "GROUP_ALREADY_EXISTS",
            });
        }
        //Create group
        group = new GroupModel()
        group.group_name = req.body.group_name
        if (req.file) {
            group.logo = `/images/uploads/${req.file.filename}`;
        }
        group.manager_ids = managerIds
        group.company_ids = companyIds
        group.updated_date = new Date()
        group.created_date = new Date()
        group = await group.save()
    }

    return res.json({success: true, result: group, message: (isUpdate ? "Update" : "Add") + " group successfully.", code: 200});
};

exports.getCompaniesToAddGroup = async (req, res) => {
    if (!req.is_admin) {
        return res.status(403).send({
            success: false,
            result: null,
            message: "Forbidden.",
            code: 403,
        });
    }
    var page = 0, pageSize = 1000;
    if (req.query.page != null && req.query.pageSize != null) {
        page = parseInt(req.query.page);
        pageSize = parseInt(req.query.pageSize);
    }
    var queries = Array()
    if (req.query.keyword != null && req.query.keyword.length > 0) {
        queries.push({
            $match: {
                $or: [
                    {abn: req.query.keyword},
                    {company_name: new RegExp(req.query.keyword, "i")},
                ]
            }
        })
    }
    queries.push(
        {
            $lookup: {
                from: "systems",
                "let": {"system_id": "$system_id"},
                "pipeline": [
                    {
                        $match: {
                            "$expr": {
                                "$eq": ["$_id", "$$system_id"]
                            }
                        }
                    }
                ],
                as: 'system'
            }
        },
        {$unwind: "$system"},
        {
            $lookup: {
                from: "groups",
                "let": {"company_id": "$_id"},
                "pipeline": [
                    {
                        $match: {
                            "$expr": {
                                "$in": ["$$company_id", "$company_ids"]
                            }
                        }
                    }
                ],
                as: 'groups'
            }
        },
        {
            "$match": {
                "groups.company_ids": {
                    "$exists": false
                }
            }
        },
        {
            $project: {
                groups: 0
            }
        }
    )
    var totalCount = 0
    if (page == 0) {
        const countQuery = [...queries, {
            $group: {
                _id: null,
                count: {
                    $sum: 1
                }
            }
        }
        ]
        var count = await CompanyModel.aggregate(countQuery)
        if (count != null && count.length > 0) {
            totalCount = count[0].count;
        }
    }
    queries.push(
        {
            $skip: page * pageSize
        },
        {
            $limit: pageSize
        }
    )
    var companies = await CompanyModel.aggregate(queries)
    return res.json({
        success: true,
        totalCount: totalCount,
        result: companies,
        message: "Get companies successfully.",
        code: 200
    });
}

exports.getUsers = async (req, res) => {
    if (!req.is_admin) {
        return res.status(403).send({
            success: false,
            result: null,
            message: "Forbidden.",
            code: 403,
        });
    }
    var page = 0, pageSize = 1000;
    if (req.query.page != null && req.query.pageSize != null) {
        page = parseInt(req.query.page);
        pageSize = parseInt(req.query.pageSize);
    }
    var conditions = {}

    if (req.query.keyword != null && req.query.keyword.length > 0) {
        conditions["$or"] = [
            {fullname: new RegExp(req.query.keyword, "i")},
            {email: new RegExp(req.query.keyword, "i")},
        ]
    }

    var totalCount = 0
    if (page == 0) {
        totalCount = await User.count(conditions)
    }

    var managers = await User.aggregate([
        {
            $match: conditions
        },
        {$sort: {'fullname': 1}},
        {$project: {password: 0}},
        {
            $skip: page * pageSize
        },
        {
            $limit: pageSize
        }
    ])
    return res.json({
        success: true,
        totalCount: totalCount,
        result: managers,
        message: "Get groups successfully.",
        code: 200
    });
}

exports.changeInternalSupport = async (req, res) => {
    if (req.body.is_support == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "is_support" is required.',
            code: 400,
            errorCode: "REQUIRE_IS_SUPPORT",
        });
    }
    //Set support for employer/suppervisor of Company
    if (req.body.owner_staff_id == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "owner_staff_id" is required.',
            code: 400,
            errorCode: "REQUIRE_OWNER_STAFF_ID",
        });
    }
    await StaffModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.owner_staff_id)},
        {
            $set: {
                is_support: req.body.is_support
            }
        });
    return res.json({
        success: true,
        result: {is_support: req.body.is_support},
        message: "Changed successfully.",
        code: 200
    });
}

exports.changeGlobalSupportRole = async (req, res) => {
    if (req.body.is_support == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "is_support" is required.',
            code: 400,
            errorCode: "REQUIRE_IS_SUPPORT",
        });
    }
    //Set support from Admin Users
    if (!req.is_admin) {
        return res.status(403).send({
            success: false,
            result: null,
            message: "Forbidden.",
            code: 403,
        });
    }
    if (req.body.user_id == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "user_id" is required.',
            code: 400,
            errorCode: "REQUIRE_USER_ID",
        });
    }
    await User.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.user_id)},
        {
            $set: {
                is_support: req.body.is_support
            }
        });
    return res.json({
        success: true,
        result: {is_support: req.body.is_support},
        message: "Changed successfully.",
        code: 200
    });
}

exports.checkRegistrationAdmin = async function (req, res) {
    if (!req.body.activation_code) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "activation_code" is required.',
            code: 400,
            errorCode: "REQUIRE_ACTIVATION_CODE",
        });
    }
    var activationCode = await ActivationCodeModel.findOne({
        activation_code: req.body.activation_code,
    });

    if (activationCode == null) {
        return res.json({
            success: false,
            result: null,
            message: "The activation code not exist.",
            code: 400,
            errorCode: "REQUIRE_ACTIVATION_CODE",
        });
    }

    var user = await User.findOne({email: new RegExp("^" + activationCode.email.toLowerCase() + "$", "i")});
    if (user && user.is_admin_invitation_sent) {
        activationCode._doc.is_user = true;
    }

    return res.json({
        success: true,
        result: activationCode,
        message: "Check successful.",
        code: 200,
        errorCode: "ACTIVATION_CODE_VALID",
    });
};

exports.registrationAdmin = async function (req, res) {
    if (!req.body.activation_code) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "activation_code" is required.',
            code: 400,
            errorCode: "REQUIRE_ACTIVATION_CODE",
        });
    }
    var activationCode = await ActivationCodeModel.findOne({
        activation_code: req.body.activation_code,
    });

    if (activationCode == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Activation Code is invalid.",
            code: 400,
            errorCode: "REQUIRE_ACTIVATION_CODE_INVALID",
        });
    }

    await User.findOneAndUpdate({email: new RegExp("^" + activationCode.email.toLowerCase() + "$", "i")}, {
        $set: {is_active: 1, is_admin: 1, is_admin_invitation_accepted: true}
    });

    await ActivationCodeModel.findOneAndUpdate({"_id": activationCode._id},
        {
            $set: {
                is_password: true,
            }
        });

    return res.json({
        success: true,
        result: null,
        message: "Activated code successful.",
        code: 200,
    });
}

async function sendMailAdminHasPassword(toMail, name, password) {
    var subject = "CashD Account Approval"
    var body = `<tr>
  <td align="center" valign="top">
      <table align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width:600px; padding: 20px 20px 30px 20px;" width="100%">
          <tbody>
              <tr>
                  <td>
                    <p style="color: #001164;">Dear <b>${name}</b></p>
                    <p style="color: #001164;">To login, use your one time password: <b>${password}</b></p>
                    <p style="color: #001164;">Remember to use your email address and One Time Password to login to CashD.</p>
                    <p style="color: #001164;"><strong>Do not forward or give this code to anyone.</strong></p>
                    <p style="color: #001164; margin-bottom: 0;">Regards</p>
                    <p style="color: #001164; margin-top: 5px;"><strong>The CashD team.</strong></p>
                    <p style="margin: 0; color: #22a1db; font-size: 28px; padding-top: 20px;"><b>Your next steps...</b></p>
                    <table style="margin-right: 0;" role="presentation" role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                      <tbody>
                        <tr>
                          <td align="center" style="padding-top:20px; width: 100%;" valign="top" >
                            <table id="table-1" align="left" style="width: 36.5%">
                                <tr>
                                    <td align="center">
                                        <img src="${WEB_URL}/images/mobile1.png" style="object-fit: contain; height: 198px;" alt="image1">
                                        <div>
                                            <p style="margin-bottom: 0px; font-size: 16px;"><strong>Download the <span style="color: #22a1db; font-size: 16px; text-decoration:none;">CashD</span> App</strong></p>
                                            <p style="margin-top: 0px; font-size: 13px;">From <a style="color: #002ba5;" href="https://play.google.com/store/apps/details?id=com.cashD">Google play</a> or <br/>the <a style="color: #002ba5;" href="https://apps.apple.com/app/cashd/id1469660123">Apple Store</a>.</p>
                                        </div>
                                    </td>
                                </tr>
                            </table>
                   
                            <table id="table-2" align="left" style="min-width: 33.6%;">
                                <tr>
                                    <td align="center">
                                        <img src="${WEB_URL}/images/mobile2.png" style="object-fit: contain; text-align: right;" alt="image2">
                                        <div>
                                            <p style="font-size: 16px; margin-bottom: 0px;"><strong>Login to the App</strong></p>
                                            <p style="margin-top: 0px; font-size: 13px;">Use the One Time Password <br/>in this email</p>
                                        </div>
                                    </td>
                                </tr>
                            </table>
                   
                            <table id="table-3" align="left"  style="width: auto;">
                                <tr>
                                    <td align="center">
                                        <img src="${WEB_URL}/images/mobile3.png" style="object-fit: contain; height: 203px;" alt="image3">
                                        <p style="font-size: 16px; margin-top: 20px;"><strong>Ready to begin</strong></p>
                                    </td>
                                </tr>
                            </table>
                        </td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
              </tr>
          </tbody>
      </table>
  </td>
</tr>
`;

    await sendSmtpEmail(toMail, subject, body)
}

async function sendMailInvitationToAdmin(toMail, name, activationCode) {
    var port = process.env.PORT
    var mode = "live"
    if (process.env.TYPE.toLowerCase() == "dev") {
        mode = "dev"
    } else if (process.env.TYPE.toLowerCase() == "test") {
        mode = "test"
    } else if (process.env.TYPE.toLowerCase() == "prod") {
        mode = "live"
    }

    var subject = 'CashD Administrator Invitation'

    var body = `<tr><td align="center" valign="top">
  <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0" style="max-width: 600px; padding: 30px 20px 40px" width="100%">
    <tbody>
      <tr>
        <td>
          <p style="margin-top: 0; font-size: 22px; color: #469ff9; text-align: center; font-weight: 600;">Welcome to CashD</p>
          <p style="color: #001164;">Hi <strong>${name}</strong></p>
          <p style="color: #001164;">
            <strong> You have been invited by <b>CashD</b> to register as an administrator on the CashD App.</strong>
          </p>
          <p style="color: #001164;">
              We are excited to have you onboard.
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
                        <td bgcolor="#469ff9" style="text-align: center; background-color: #469ff9; border-radius: 2px;" align="center"> <a href="https://cashd.com.au/almost-there?activation_code=${activationCode}&mode=${mode}" style="border: solid 1px #469ff9; border-radius: 5px; box-sizing: border-box; cursor: pointer; font-size: 14px; font-weight: bold; margin: 0; padding: 12px 25px; text-transform: capitalize; background-color: #469ff9; border-color: #469ff9; display: inline-block; text-decoration: none; color: #ffffff;" target="_blank">Get Started</a> </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>
          <p style="color: #001164;">
            Button not working? Click on
            <a style="font-size: 14px; word-break: break-all; color: #469ff9;" href="https://cashd.com.au/almost-there?activation_code=${activationCode}&mode=${mode}" target="_blank">this
              link.</a>
          </p>
          <p style="margin-top: 30px;">Regards,</p>
          <p><strong>The CashD team</strong></p>
        </td>
      </tr>                       
    </tbody>
  </table>
</td>
</tr>
  `;
    await sendSmtpEmail(toMail, subject, body)
}

exports.createAdminPassword = async function (req, res) {
    if (!req.body.activation_code) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "activation_code" is required.',
            code: 400,
            errorCode: "REQUIRE_ACTIVATION_CODE",
        });
    }
    if (!req.body.new_password) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "new_password" is required.',
            code: 400,
            errorCode: "REQUIRE_NEW_PASSWORD",
        });
    }
    var activationCode = await ActivationCodeModel.findOne({
        activation_code: req.body.activation_code,
    });
    if (activationCode == null) {
        return res.json({
            success: false,
            result: null,
            message: "Code is invalid.",
            code: 200,
            errorCode: "ACTIVATION_CODE_INVALID",
        });
    }

    var user = await User.findOne({email: new RegExp("^" + activationCode.email.toLowerCase() + "$", "i")})
    if (user != null) {
        bcrypt.genSalt(10, async function (err, salt) {
            if (!err) {
                bcrypt.hash(
                    req.body.new_password,
                    salt,
                    null,
                    function (err, hash) {
                        if (err) {
                            return res.status(400).json({
                                success: false,
                                result: saltObj,
                                message: "Cannot new password.",
                                code: 400,
                            });
                        }
                        User.findOneAndUpdate(
                            {_id: user._id},
                            {
                                $set: {
                                    password: hash,
                                    is_first_login: 0,
                                },
                            },
                            async function (err, user) {
                                if (err) {
                                    return res.status(400).json({
                                        success: false,
                                        result: saltObj,
                                        message: "Cannot new password.",
                                        code: 400,
                                    });
                                } else {
                                    await ActivationCodeModel.deleteMany({_id: activationCode._id});
                                    user.password = null
                                    return res.json({
                                        success: true,
                                        result: user,
                                        message: "Create new password successfully.",
                                        code: 200,
                                    });
                                }
                            }
                        );
                    }
                );
            } else {
                return res.status(400).json({
                    success: false,
                    result: saltObj,
                    message: "Cannot new password.",
                    code: 400,
                });
            }
        });
    } else {
        return res.json({
            success: false,
            result: null,
            message: "User does not exist.",
            code: 200,
            errorCode: "REQUIRE_USER_NOT_EXIST",
        });
    }
}

exports.updateBankAccountForAllCompanies = async function (req, res) {
    var banks = await BankInforModel.find({"is_cashd_admin": 0, "company_id": {$ne: null}})
    for (var i = 0; i < banks.length; i++) {
        var company = await CompanyModel.findOne({_id: banks[i].company_id})
        if (company != null && company.bank_account_id == null) {
            await CompanyModel.updateOne({"_id": company._id},
                {
                    $set: {
                        bank_account_id: banks[i]._id
                    }
                });
        }
    }
    return res.json({
        success: true,
        result: null,
        message: "Updated successfully.",
        code: 200,
    });
}

exports.getCompanies = async function (req, res) {
    if (req.query.group_id == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "group_id" is required.',
            code: 400,
            errorCode: "REQUIRE_GROUP_ID",
        });
    }
    if (req.query.system_id == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "system_id" is required.',
            code: 400,
            errorCode: "REQUIRE_SYSTEM_ID",
        });
    }
    var page = 0, pageSize = 1000;
    if (req.query.page != null && req.query.pageSize != null) {
        page = parseInt(req.query.page);
        pageSize = parseInt(req.query.pageSize);
    }

    var companyConditions = {}
    var companyCountConditions = {}
    var groupConditions = {}

    var companies = []
    var companyCount = 0
    var groups = []
    var companyIds = []
    if (req.is_admin == 1) {
        //Admin need to query all
        if (req.query.group_id != null && mongoose.Types.ObjectId.isValid(req.query.group_id)) {
            var companyIdsFromGroup = await GroupModel.aggregate([
                {$match: {_id: mongoose.Types.ObjectId(req.query.group_id)}},
                {
                    $group: {"_id": null, company_ids: {$push: "$company_ids"}}
                },
                {
                    $project: {company_ids: true, _id: false}
                }
            ]);
            if (companyIdsFromGroup.length > 0) {
                for (var i = 0; i < companyIdsFromGroup[0].company_ids.length; i++) {
                    for (var j = 0; j < companyIdsFromGroup[i].company_ids.length; j++) {
                        companyIds = companyIds.concat(companyIdsFromGroup[i].company_ids[j])
                    }
                }
            }
            companyConditions["_id"] = {$in: companyIds}
        }

        companyCount = 0
        groups = []
        if (req.query.page != null && req.query.page == 0) {
            companyCount = await CompanyModel.count({_id: {$in: companyIds}})
            groups = await GroupModel.find({manager_ids: {$in: [new mongoose.Types.ObjectId(req.user_id)]}})
        }
    } else {
        var groupConditions = {manager_ids: {$in: [new mongoose.Types.ObjectId(req.user_id)]}}
        var staffConditions = {
            user_id: new mongoose.Types.ObjectId(req.user_id),
            $or: [{role: "SUPERVISOR"}, {is_allow_login_other_system: 1}]
        }
        if (req.query.group_id != null && mongoose.Types.ObjectId.isValid(req.query.group_id)) {
            groupConditions = {
                manager_ids: {$in: [new mongoose.Types.ObjectId(req.user_id)]},
                _id: new mongoose.Types.ObjectId(req.query.group_id)
            }
            var group = await GroupModel.findOne({_id: req.query.group_id});
            if (group) {
                staffConditions = {...staffConditions, company_id: {$in: [...group.company_ids]}}
            }
        }
        var companyIdsFromGroup = await GroupModel.aggregate([
            {$match: groupConditions},
            {
                $group: {"_id": null, company_ids: {$push: "$company_ids"}}
            },
            {
                $project: {company_ids: true, _id: false}
            }
        ]);
        if (companyIdsFromGroup.length > 0) {
            for (var i = 0; i < companyIdsFromGroup.length; i++) {
                for (var j = 0; j < companyIdsFromGroup[i].company_ids.length; j++) {
                    companyIds = companyIds.concat(companyIdsFromGroup[i].company_ids[j])
                }
            }
        }
        //Get companyIds when don't filter by GroupId
        var companyIdsFromStaff = await StaffModel.aggregate([
            {$match: staffConditions},
            {
                $lookup: {
                    from: "companies",
                    localField: "company_id",
                    foreignField: "_id",
                    as: "company_infor",
                },
            },
            {
                $lookup: {
                    from: "systems",
                    localField: "company_infor.system_id",
                    foreignField: "_id",
                    as: "system_infor",
                },
            },
            {$unwind: "$company_infor"},
            {$unwind: "$system_infor"},
            {$sort: {created_date: -1}},
            {
                $group: {"_id": null, company_ids: {$push: "$company_infor._id"}}
            },
            {
                $project: {company_ids: true, _id: false}
            }
        ]);

        if (companyIdsFromStaff.length > 0) {
            companyIds = companyIds.concat(companyIdsFromStaff[0].company_ids);
        }

        companyConditions = {_id: {$in: companyIds}}
        groupConditions = {company_ids: {$in: companyIds}}
    }

    if (req.query.system_id != null && mongoose.Types.ObjectId.isValid(req.query.system_id)) {
        companyConditions["system_id"] = mongoose.Types.ObjectId(req.query.system_id)
    }
    if (req.query.is_connected != null && req.query.is_connected.length > 0) {
        companyConditions["is_fail_system_refresh_token"] = req.query.is_connected === 'true' ? {$in: [false, null]} : true
    }
    if (req.query.keyword != null && req.query.keyword.length > 0) {
        companyConditions["company_name"] = new RegExp(req.query.keyword, "i")
    }

    var sortValue = -1
    if (req.query.sort_value != null) {
        sortValue = Number(req.query.sort_value)
    }
    var sortWith = {'created_date': sortValue}
    if (req.query.sort_style === "GROUP") {
        sortWith = {"groups.group_name": sortValue}
    } else if (req.query.sort_style === "SYSTEM") {
        sortWith = {"system.system_name": sortValue}
    } else if (req.query.sort_style === "COMPANY_NAME") {
        sortWith = {"company_name": sortValue}
    } else if (req.query.sort_style === "CONNECTION") {
        sortWith = {"is_fail_system_refresh_token": sortValue}
    } else if (req.query.sort_style === "ADDRESS") {
        sortWith = {"address": sortValue}
    } else if (req.query.sort_style === "ABN") {
        sortWith = {"abn": sortValue}
    } else if (req.query.sort_style === "EMAIL_COMPANY") {
        sortWith = {"email_company": sortValue}
    } else if (req.query.sort_style === "PHONE_COMPANY") {
        sortWith = {"phone_company": sortValue}
    }
    companies = await CompanyModel.aggregate([
        {
            $match: companyConditions
        },
        {
            $lookup:
                {
                    from: "groups",
                    "let": {"company_id": "$_id"},
                    "pipeline": [
                        {
                            "$match": {
                                "$expr": {
                                    "$and": [
                                        {
                                            "$in": ["$$company_id", "$company_ids"]
                                        }
                                    ]
                                }
                            }
                        }
                    ],
                    as: 'groups'
                }
        },
        {
            $lookup:
                {
                    from: "systems",
                    localField: 'system_id',
                    foreignField: '_id',
                    as: 'system'
                }
        },
        {$unwind: '$system'},
        {$sort: sortWith},
        {
            $skip: page * pageSize
        },
        {
            $limit: pageSize
        }
    ])

    var systems = []
    if (req.query.page != null && req.query.page == 0) {
        companyCount = await CompanyModel.count(companyConditions)
        groups = await GroupModel.find(groupConditions)
        systems = await SystemModel.find({})
    }

    return res.json({
        success: true,
        result: {
            companies: companies,
            groups: groups,
            systems: systems,
            companyCount: companyCount,
            company_ids: companyIds
        },
        message: "Get companies successful.",
        code: 200,
    });
}

exports.postReckonTrial = async (req, res) => {

    const {
        fee_modal,
        first_name,
        last_name,
        email,
        mobile_country_code,
        mobile,
        company_name,
        is_nominate,
        nominate_first_name,
        nominate_last_name,
        nominate_email,
        nominate_mobile_country_code,
        nominate_mobile,
        dd_company_name,
        bank_account_name,
        bank_bsb,
        bank_account_number,
        url
    } = req.body

    if (![1, 2, 3].includes(fee_modal)) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "fee_modal" is invalid.',
            code: 400,
            errorCode: "REQUIRE_FEE_MODAL"
        });
    }
    try {

        let trialUser = await TrialUserModel.findOne({
            email: email,
            nominate_email: nominate_email,
            company_name: company_name
        })
        if (trialUser) {
            //Update this record
            await TrialUserModel.findOneAndUpdate({_id: trialUser._id}, {
                $set: {
                    first_name: first_name,
                    last_name: last_name,
                    mobile_country_code: mobile_country_code,
                    mobile: mobile,
                    is_nominate: is_nominate,
                    nominate_first_name: nominate_first_name,
                    nominate_last_name: nominate_last_name,
                    nominate_mobile_country_code: nominate_mobile_country_code,
                    nominate_mobile: nominate_mobile,
                    dd_company_name: dd_company_name,
                    bank_account_name: bank_account_name,
                    bank_bsb: bank_bsb,
                    bank_account_number: bank_account_number,
                    fee_modal: fee_modal
                }
            });
        } else {
            trialUser = await TrialUserModel.create(
                {
                    first_name,
                    last_name,
                    email,
                    mobile,
                    mobile_country_code,
                    company_name,
                    nominate_first_name,
                    nominate_last_name,
                    nominate_mobile_country_code,
                    nominate_mobile,
                    nominate_email,
                    is_nominate,
                    dd_company_name,
                    bank_account_name,
                    bank_bsb,
                    bank_account_number,
                    fee_modal
                })
        }

        if (is_nominate) {
            let feeModal = fee_modal === 1 ? "$2.50" : fee_modal === 2 ? "$3.00" : "5%";
            let nominateFullName = nominate_first_name + " " + nominate_last_name;
            let fullName = first_name + " " + last_name;
            await sendMailReckonCashDTrial(nominate_email, trialUser._id, nominateFullName, fullName, company_name, url, feeModal);
        }

        return res.json({success: true, result: trialUser, message: 'Trial user successfully saved.', code: 200});
    } catch (error) {
        return res.status(400).json({success: false, result: null, message: error.message, code: 400});
    }
}

async function sendMailReckonCashDTrial(toMail, id, fullName, fullNameOwner, Company, url, feeModal) {
    await sendMailchimpTransactionalEmail(NOMINATED_EMAIL_SUBJECT, "CashD Reckon Trial", "reckontrial@mail.cashd.com.au", [{
        email: toMail,
        type: "to"
    }], nominatedEmailTemplate(id, fullName, fullNameOwner, Company, url, feeModal))
}

exports.registerReckonTrialCompany = async function (req, res) {
    if (req.body.trial_user_id == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "trial_user_id" is required.',
            code: 400,
            errorCode: "REQUIRE_TRIAL_USER_ID"
        });
    }
    if (req.body.system_company == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "system_company" is required.',
            code: 400,
            errorCode: "REQUIRE_SYSTEM_COMPANY"
        });
    }
    if (req.body.system_user == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "system_user" is required.',
            code: 400,
            errorCode: "REQUIRE_SYSTEM_USER"
        });
    }
    //Get Reckon system
    let system = await SystemModel.findOne({code: "RECKON"})
    //Get trial user
    let trialUser = await TrialUserModel.findOne({_id: new mongoose.Types.ObjectId(req.body.trial_user_id)})
    if (trialUser == null) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'Trial User was not found.',
            code: 400,
            errorCode: "REQUIRE_TRIAL_USER"
        });
    }

    let conditionUser = {}
    if (trialUser.is_nominate) {
        conditionUser = {email: new RegExp("^" + trialUser.nominate_email.toLowerCase() + "$", "i")};
    } else {
        conditionUser = {email: new RegExp("^" + trialUser.email.toLowerCase() + "$", "i")};
    }
    let userObject = await User.findOne(conditionUser);

    let newUser = new User();

    //Check company from CashD
    let conditionCompany = {
        system_company_id: req.body.system_company.system_company_id,
        system_id: system._id,
    };
    let dbCompany = await CompanyModel.findOne(conditionCompany);

    let password = randomCodePassword();
    if (userObject == null) {
        //Create User
        let mobileCountryCode = 61;
        if (trialUser.is_nominate) {
            if (trialUser.nominate_mobile_country_code != null) {
                mobileCountryCode = trialUser.nominate_mobile_country_code;
            }
            newUser.first_name = trialUser.nominate_first_name;
            newUser.last_name = trialUser.nominate_last_name;
            newUser.fullname = `${trialUser.nominate_first_name.trim()} ${trialUser.nominate_last_name.trim()}`;
            newUser.mobile = trialUser.nominate_mobile;
            newUser.mobile_country_code = mobileCountryCode;
            newUser.email = trialUser.nominate_email.toLowerCase();
        } else {
            if (trialUser.mobile_country_code != null) {
                mobileCountryCode = trialUser.mobile_country_code;
            }
            newUser.first_name = trialUser.first_name;
            newUser.last_name = trialUser.last_name;
            newUser.fullname = `${trialUser.first_name.trim()} ${trialUser.last_name.trim()}`;
            newUser.mobile = trialUser.mobile;
            newUser.mobile_country_code = mobileCountryCode;
            newUser.email = trialUser.email.toLowerCase();
        }
        newUser.password = md5(password);
    } else {
        if (system != null) {
            if (dbCompany != null) {
                let conditionStaff = {
                    company_id: dbCompany._id,
                    system_user_id: req.body.system_user.system_user_id,
                    user_id: userObject._id,
                };
                let staffObject = await StaffModel.findOne(conditionStaff);
                if (staffObject != null) {
                    return res.status(400).json({
                        success: false,
                        result: null,
                        message: "All information is linked before.",
                        code: 400,
                        errorCode: "REGISTER_ACCOUNTS_LINKED",
                    });
                }
            }
        }
    }

    let employerSystem = await StaffController.syncEmployerOfSystem(system.code, req.body.system_company, req.body.system_user);

    if (userObject == null) {
        userObject = await newUser.save();
    }

    await StaffModel.findOneAndUpdate({_id: employerSystem._id},
        {
            $set: {user_id: userObject._id}
        }
    );

    userObject = await processProfile(userObject._id, employerSystem._id, employerSystem.company_infor._id, null);

    if (dbCompany == null) {
        //We should only setup parameters for new companies
        //Generate parameters automatication  
        let companyObj = employerSystem.company_infor
        let companyLender = new LenderModel();
        companyLender.lender_name = companyObj.company_name
        companyLender.monoova_account_type = "SUPPER_LENDER"
        companyLender.start_date = Date.now()
        companyLender.is_cashd = false
        companyLender.funding_type = "CASHD_FINANCED"
        companyLender.status = 1
        //Create Company Lender from CashD lender
        let cashDLender = await LenderModel.findOne({is_cashd: true, parent_id: null})
        if (cashDLender != null) {
            companyLender.parent_id = cashDLender._id
            let setting = await SettingsModel.findOne({})
            //Generate automatcher account for Test/Live mode
            if (cashDLender.live_api_key != null) {
                let liveApiKey = await CommonController.decryption(setting.encryption_key, cashDLender.live_api_key)
                let liveMonoovaApiDomain = configModel.MONOOVA_API_DOMAIN_LIVE
                let url = "https://" + liveMonoovaApiDomain + "/receivables/v1/create"
                let headers = {
                    "Content-Type": "application/json",
                    "Authorization": liveApiKey
                }
                let params = {
                    "bankAccountName": companyObj.company_name,
                    "isActive": true
                }
                let response = await requestMonoovaApi(url, headers, params)
                if (response.status == "Ok") {
                    companyLender.live_receivables_account_name = response.bankAccountName;
                    companyLender.live_receivables_account_number = await CommonController.encryption(setting.encryption_key, response.bankAccountNumber);
                    companyLender.live_receivables_account_bsb = await CommonController.encryption(setting.encryption_key, response.bsb);
                }
            }
            if (cashDLender.test_api_key != null) {
                let testApiKey = await CommonController.decryption(setting.encryption_key, cashDLender.test_api_key)
                let testMonoovaApiDomain = configModel.MONOOVA_API_DOMAIN_TEST
                let url = "https://" + testMonoovaApiDomain + "/receivables/v1/create"
                let headers = {
                    "Content-Type": "application/json",
                    "Authorization": testApiKey
                }
                let params = {
                    "bankAccountName": companyObj.company_name,
                    "isActive": true
                }
                let response = await requestMonoovaApi(url, headers, params)
                if (response.status == "Ok") {
                    companyLender.test_receivables_account_name = response.bankAccountName;
                    companyLender.test_receivables_account_number = await CommonController.encryption(setting.encryption_key, response.bankAccountNumber);
                    companyLender.test_receivables_account_bsb = await CommonController.encryption(setting.encryption_key, response.bsb);
                }
            }
            //Create new lender
            companyLender = await companyLender.save();

            //Update lender_id to company
            await CompanyModel.findOneAndUpdate({_id: companyObj._id},
                {
                    $set: {lender_id: companyLender._id}
                }
            );
            await LenderLinkCompanyModel.create(
                {
                    lender_id: companyLender._id,
                    company_id: companyObj._id,
                    is_active: true
                })
        }

        let mainUrl = "https://api.reckon.com/r1/"
        let newAccessToken = null
        if (companyObj.deduction_type_xero_id == null) {
            //Create GL code and Deduction Pay Item of Reckon system
            if (companyObj.system_refresh_token != null) {
                let headers = {
                    Authorization: "Basic " + Buffer.from(process.env.RECKON_CLIENT_ID + ":" + process.env.RECKON_CLIENT_SECRET).toString('base64'),
                    "Content-Type": "application/x-www-form-urlencoded"
                }
                let body = {
                    grant_type: "refresh_token",
                    refresh_token: companyObj.system_refresh_token
                }
                var formData = querystring.stringify(body);
                let urlRefreshToken = "https://identity.reckon.com/connect/token";
                var refreshTokenResult = await new Promise((resolve, reject) => {
                    request({
                        url: urlRefreshToken,
                        method: 'POST',
                        headers: headers,
                        body: formData
                    }, function (error, res, body) {
                        if (!error) {
                            resolve(body);
                        } else {
                            reject(error);
                        }
                    });
                }).catch((error) => {

                });
                var refreshTokenJson = null
                try {
                    refreshTokenJson = JSON.parse(refreshTokenResult);
                } catch (e) {
                    refreshTokenJson = null
                }
                if (refreshTokenJson != null && refreshTokenJson.refresh_token != null) {
                    let glCapitalName = "CashD Capital"
                    let glCapitalCode = "2-1050"
                    let glFeeName = "CashD Fees"
                    let glFeeCode = "2-1060"
                    await CompanyModel.findOneAndUpdate({"_id": companyObj._id},
                        {
                            $set: {
                                system_refresh_token: refreshTokenJson.refresh_token,
                                "is_fail_system_refresh_token": false
                            }
                        });

                    newAccessToken = refreshTokenJson.access_token
                    let headers = {
                        Authorization: "Bearer " + newAccessToken,
                        "Accept": "application/json"
                    }
                    const urlGL = mainUrl + "v2/" + companyObj.system_company_id + "/ledgeraccounts"
                    let glCapital = {
                        "name": glCapitalName,
                        "description": "CashD Capital withdrawals",
                        "status": "Active",
                        "accountType": 4,
                        "accountCode": glCapitalCode
                    }
                    let glFee = {
                        "name": glFeeName,
                        "description": "Fees On Cashd withdrawals",
                        "status": "Active",
                        "accountType": 4,
                        "accountCode": glFeeCode
                    }

                    let glCapitalPromise = requestPayrollApi(urlGL, {
                        ...headers,
                        "Ocp-Apim-Subscription-Key": process.env.RECKON_SUBSCRIPTIONS_PRIMARY_KEY
                    }, JSON.stringify(glCapital))
                    let glFeePromise = requestPayrollApi(urlGL, {
                        ...headers,
                        "Ocp-Apim-Subscription-Key": process.env.RECKON_SUBSCRIPTIONS_PRIMARY_KEY
                    }, JSON.stringify(glFee))
                    let [glCapitalJson, glFeeJson] = await Promise.all([glCapitalPromise, glFeePromise]);

                    let glCaptitalId = null, glFeeId = null
                    if (glCapitalJson != null && glFeeJson != null) {
                        if (glCapitalJson.httpCode == 201) {
                            glCaptitalId = glCapitalJson.result.id
                        }
                        if (glFeeJson.httpCode == 201) {
                            glFeeId = glFeeJson.result.id
                        }
                        if (glCaptitalId == null || glFeeId == null) {
                            // Need to check from exist GLs
                            var hasData = true
                            var currentPage = 0;
                            var ITEM_COUNT = 50;
                            while (hasData) {
                                const urlGLList = mainUrl + companyObj.system_company_id + "/accounts/" + ITEM_COUNT + "?$skip=" + (currentPage * ITEM_COUNT)
                                let glListResult = await requestPayrollApi(urlGLList, headers)
                                currentPage++;
                                if (glListResult.httpCode == 200) {
                                    hasData = glListResult.result.Items.length == ITEM_COUNT
                                    for (let j = 0; j < glListResult.result.Items.length; j++) {
                                        let gl = glListResult.result.Items[j]
                                        if (glCaptitalId == null) {
                                            if (gl.Name == glCapitalName || gl.AccountCode == glCapitalCode) {
                                                glCaptitalId = gl.Id
                                            }
                                        }
                                        if (glFeeId == null) {
                                            if (gl.Name == glFeeName || gl.AccountCode == glFeeCode) {
                                                glFeeId = gl.Id
                                            }
                                        }
                                    }
                                    if (glCaptitalId != null && glFeeId != null){
                                        break
                                    }
                                } else {
                                    break
                                }
                            }
                        }
                        if (glCaptitalId != null && glFeeId != null) {
                            //Create Deduction Pay Item
                            const urlDeductioPayItem = mainUrl + companyObj.system_company_id + "/payroll/payrollitems"
                            let deductionCapitalParams = {
                                "PayItemType": "4",
                                "SubTypeId": "17",
                                "Name": glCapitalName,
                                "Description": "CashD Capital withdrawl",
                                "LiabilityAccountId": glCaptitalId,
                                "CalculationBasisType": "3",
                                "Status": "1"
                            }
                            let deductionFeeParams = {
                                "PayItemType": "4",
                                "SubTypeId": "17",
                                "Name": glFeeName,
                                "Description": "CashD Fees",
                                "LiabilityAccountId": glFeeId,
                                "CalculationBasisType": "3",
                                "Status": "1"
                            }
                            let deductionCapitalPromise = requestPayrollApi(urlDeductioPayItem, headers, JSON.stringify(deductionCapitalParams))
                            let deductionFeePromise = requestPayrollApi(urlDeductioPayItem, headers, JSON.stringify(deductionFeeParams))
                            let [deductionCapitalJson, deductionFeeJson] = await Promise.all([deductionCapitalPromise, deductionFeePromise]);
                            if (deductionCapitalJson != null && deductionFeeJson != null) {
                                let deductionCapitalId = null, deductionFeeId = null
                                if (deductionCapitalJson.httpCode == 200) {
                                    deductionCapitalId = deductionCapitalJson.result
                                }
                                if (deductionFeeJson.httpCode == 200) {
                                    deductionFeeId = deductionFeeJson.result
                                }
                                if (deductionCapitalId == null || deductionFeeId == null) {
                                    var hasData = true
                                    var currentPage = 0;
                                    var ITEM_COUNT = 50
                                    while (hasData) {
                                        let glDeductionJson = await requestPayrollApi(urlDeductioPayItem + "?$top="+ ITEM_COUNT +"&$skip=" + (currentPage * ITEM_COUNT), headers)
                                        currentPage++;
                                        if (glDeductionJson != null && glDeductionJson.httpCode == 200) {
                                            hasData = glDeductionJson.result.length == ITEM_COUNT
                                            for (let j = 0; j < glDeductionJson.result.length; j++) {
                                                let dd = glDeductionJson.result[j]
                                                if (deductionCapitalId == null) {
                                                    if (dd.FullName == glCapitalName && dd.PayItemTypeId == 4) {
                                                        deductionCapitalId = dd.Id
                                                    }
                                                }
                                                if (deductionFeeId == null) {
                                                    if (dd.FullName == glFeeName && dd.PayItemTypeId == 4) {
                                                        deductionFeeId = dd.Id
                                                    }
                                                }
                                            }
                                            if(deductionCapitalId != null && deductionFeeId != null){
                                                break
                                            }
                                        } else {
                                            break
                                        }
                                    } 
                                }
                                if (deductionCapitalId != null && deductionFeeId != null) {
                                    //Add deduction type of Capital
                                    let conditionCapitalDeduction = {
                                        "company_id": companyObj._id,
                                        "DeductionTypeID": deductionCapitalId
                                    }
                                    let deductionCapitalObj = await XeroDeductionTypeModel.findOne(conditionCapitalDeduction)
                                    if (deductionCapitalObj == null) {
                                        let deductionCapitalModel = new XeroDeductionTypeModel();
                                        deductionCapitalModel.company_id = companyObj._id;
                                        deductionCapitalModel.DeductionTypeID = deductionCapitalId;
                                        deductionCapitalModel.Name = deductionCapitalParams.Name;
                                        deductionCapitalModel.PayItemTypeName = "Deduction";
                                        deductionCapitalModel.PayItemTypeId = Number(deductionCapitalParams.PayItemType);
                                        deductionCapitalObj = await deductionCapitalModel.save()
                                    }
                                    //Add deduction type of Fee
                                    var conditionFeeDeduction = {
                                        "company_id": companyObj._id,
                                        "DeductionTypeID": deductionFeeId
                                    }
                                    var deductionFeeObj = await XeroDeductionTypeModel.findOne(conditionFeeDeduction)
                                    if (deductionFeeObj == null) {
                                        var deductionFeeModel = new XeroDeductionTypeModel();
                                        deductionFeeModel.company_id = companyObj._id;
                                        deductionFeeModel.DeductionTypeID = deductionFeeId;
                                        deductionFeeModel.Name = deductionFeeParams.Name;
                                        deductionFeeModel.PayItemTypeName = "Deduction";
                                        deductionFeeModel.PayItemTypeId = Number(deductionFeeParams.PayItemType);
                                        deductionFeeObj = await deductionFeeModel.save()
                                    }
                                    await CompanyModel.findOneAndUpdate({_id: companyObj._id},
                                        {
                                            $set: {
                                                deduction_type_xero_id: deductionCapitalObj._id,
                                                deduction_type_xero_fee_id: deductionFeeObj._id
                                            }
                                        }
                                    );
                                }
                            }
                        }
                    }
                }
            }
        }

        //Add to group defaults by fee
        await addCompanyToGroup(companyObj, trialUser.fee_modal)
        //Update other parameters
        let feeValue = 2.5
        let feeType = "DOLLAR"
        switch (trialUser.fee_modal) {
            case 1:
                feeValue = 2.5
                feeType = "DOLLAR"
                break;
            case 2:
                feeValue = 3
                feeType = "DOLLAR"
                break;
            case 3:
                feeValue = 5
                feeType = "PERCENT"
                break;
            default:
        }

        await CompanyModel.findOneAndUpdate({_id: companyObj._id},
            {
                $set: {
                    limit_money: 1000000, //Total Payroll $
                    limit_number_of_employee: 10000, //# of Employees
                    limit_allowable_percent_drawdown: 50, //Drawdown %
                    min_withdrawal: 50, //Min Withdrawal
                    transaction_fee_value: feeValue, //Transaction Fee
                    transaction_fee_type: feeType, //Transaction Fee
                    is_monoova_live_mode: true, //Monoova Mode
                    is_validate_bank_account: false, //Validate Bank
                    is_verify_code_by_sms: false, //Payment Verification,
                    kyc_approved: 1, // KYC=Yes
                    deduction_repayment_type: "DIRECT_DEBIT_AUTO_PAY",
                    is_financial_setup: true,
                    is_payroll_setup: true,
                    deduction_file_method: "BOTH_RUN"
                }
            }
        );

        //Aysnc and Send Invitation to employee
        if (newAccessToken != null) {
            var hasData = true
            var currentPage = 0;
            var ITEM_COUNT = 100
            let headers = {
                Authorization: "Bearer " + newAccessToken,
                "Accept": "application/json"
            }
            while (hasData) {
                //Get employee list 
                var urlEmployeesList = mainUrl + companyObj.system_company_id + "/contacts/" + ITEM_COUNT + "?$filter=IsEmployee eq true&skip=" + (currentPage * ITEM_COUNT)
                var employeesListJson = await requestPayrollApi(urlEmployeesList, headers)
                currentPage++;
                if (employeesListJson.result.Items == null || employeesListJson.result.Items.length == 0) {
                    break
                }
                hasData = employeesListJson.result.Items.length == ITEM_COUNT

                //Sync employee (information and payrate)
                var currentTime = new Date().getTime()
                for (var k = 0; k < employeesListJson.result.Items.length; k += 5) {
                    var tasks = employeesListJson.result.Items.slice(k, k + 5).map(async employee => {
                        var isSalaryWage = 1
                        var conditionEmployee = {
                            "company_id": companyObj._id,
                            "system_employee_id": employee.ContactId
                        }
                        var employeeObj = await StaffModel.findOne(conditionEmployee)
                        var postalState = null
                        if (employee.Addresses.length > 0) {
                            postalState = employee.Addresses[0].State
                        }
                        if (employeeObj == null) {
                            var conditionEmployee = {
                                "company_id": companyObj._id,
                                "system_employee_id": employee.ContactId
                            }
                            var employeeObj = await UnregisteredStaffModel.findOne(conditionEmployee)
                            if (employeeObj != null) {
                                await UnregisteredStaffModel.findOneAndUpdate({"_id": employeeObj._id},
                                    {
                                        $set: {
                                            first_name: employee.FirstNameBranchName,
                                            last_name: employee.SurnameBusinessName,
                                            fullname: employee.FirstNameBranchName + " " + employee.SurnameBusinessName,
                                            email: employee.Email,
                                            salary_wag: isSalaryWage,
                                            suburb: postalState
                                        }
                                    });
                            } else {
                                var tmpStaff = new UnregisteredStaffModel();
                                tmpStaff.company_id = companyObj._id
                                tmpStaff.first_name = employee.FirstNameBranchName
                                tmpStaff.last_name = employee.SurnameBusinessName
                                tmpStaff.email = employee.Email
                                tmpStaff.system_user_id = employee.ContactId
                                tmpStaff.system_employee_id = employee.ContactId
                                tmpStaff.fullname = employee.FirstNameBranchName + " " + employee.SurnameBusinessName
                                tmpStaff.salary_wag = isSalaryWage
                                tmpStaff.suburb = postalState
                                employeeObj = await tmpStaff.save()
                            }
                        }
                    })
                    await Promise.all(tasks).then((result) => {
                    });
                    var sub = new Date().getTime() - currentTime;
                    //Reckon API limit 4 requests/1s
                    if (sub < 1050) {
                        await sleep(1050 - sub);
                    }
                    currentTime = new Date().getTime()
                }
            }
        }

    }

    //Send mail to employer
    let contactName = trialUser.first_name + " " + trialUser.last_name;
    let contactMobile = trialUser.mobile_country_code ? trialUser.mobile_country_code + trialUser.mobile : null;
    let nominateName = trialUser.is_nominate ? trialUser.nominate_first_name + " " + trialUser.nominate_last_name : null;
    let nominateMobile = trialUser.is_nominate && trialUser.nominate_mobile_country_code ? trialUser.nominate_mobile_country_code + trialUser.nominate_mobile : null
    await sendEmailToReckonTrialCashDMailbox(userObject.company_infor.company_name, contactName, trialUser.email, contactMobile, trialUser.is_nominate, nominateName, trialUser.nominate_email, nominateMobile);
    //Send email complete to employer
    await sendEmailCompleteReckonTrial(userObject.email, userObject.fullname, userObject.company_infor.company_name, trialUser.is_nominate);

    if(trialUser.is_nominate){
        await sendEmailCompleteReckonTrial(trialUser.email, `${trialUser.first_name.trim()} ${trialUser.last_name.trim()}`, userObject.company_infor.company_name, trialUser.is_nominate);
    }
    return res.json({success: true, result: userObject, message: "Successful created new company.", code: 200});
}

async function addCompanyToGroup(company, feeModal) {
    let groupName = "Reckon Trial Fee 1"
    switch (feeModal) {
        case 1:
            groupName = "Reckon Trial Fee 1"
            break;
        case 2:
            groupName = "Reckon Trial Fee 2"
            break;
        case 3:
            groupName = "Reckon Trial Fee 3"
            break;
        default:
    }
    let group = await GroupModel.findOne({group_name: groupName, fee_modal: feeModal})
    if (group == null) {
        let groupModel = new GroupModel()
        groupModel.group_name = groupName
        groupModel.company_ids = [company._id]
        groupModel.fee_modal = feeModal
        await groupModel.save()
    } else {
        let companyIds = group.company_ids
        companyIds.push(company._id)
        await GroupModel.findOneAndUpdate({"_id": group._id},
            {
                $set: {
                    company_ids: companyIds
                }
            });
    }
}


async function requestPayrollApi(url, headers, params = null) {
    let options = {url: url, headers: headers}
    if (params != null) {
        options = {...options, method: 'POST', body: params}
    }
    var result = await new Promise((resolve, reject) => {
        request(options, function (error, res, body) {
            if (!error) {
                let result = null
                try {
                    result = JSON.parse(body)
                } catch (e) {
                    result = body
                }
                resolve({httpCode: res.statusCode, result: result});
            } else {
                reject(error);
            }
        });
    }).catch((error) => {

    });
    return result
}

exports.getReckonUserTrial = async (req, res) => {
    if (!req.params.id) {
        return res.status(400).json({
            success: false,
            result: null,
            message: 'The field "id" is invalid.',
            code: 400,
            errorCode: "REQUIRE_ID"
        });
    }
    let userTrial = {};
    try {
        userTrial = await TrialUserModel.findOne({_id: req.params.id});
    } catch (error) {
    }
    return res.status(200).json({success: false, result: userTrial, message: 'Get user successfully.', code: 200});
}

async function sendEmailToReckonTrialCashDMailbox(companyName, contactName, contactEmail, contactPhone, isNominate, nominateName, nominateEmail, nominatePhone) {
    await sendMailchimpTransactionalEmail(EMAIL_SUBJECT_SENT_TO_NOTIFY_CASHD_ABOUT_NEW_REGISTRATION, "CashD Reckon Trial", "reckontrial@mail.cashd.com.au", [{
        email: "reckontrial@cashd.com.au",
        type: "to"
    }], emailToCashDReckonTrialTemplateBuilder(companyName, contactName, contactEmail, contactPhone, isNominate, nominateName, nominateEmail, nominatePhone))
}


async function sendEmailCompleteReckonTrial(email, fullName, companyName, isNominated) {
    await sendMailchimpTransactionalEmail(STEP8_RECKON_TRIAL_EMAIL_SUBJECT, "CashD Reckon Trial", process.env.MAILCHIMP_FROM_EMAIL, [{
        email,
        type: "to"
    }], step8EmailTemplateBuilder(fullName, companyName, isNominated))
}

exports.deleteEmployeeAccount = async function (req, res) {
    const { user_id } = req;
    const { staff_id } = req.body
    if (!staff_id) {
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }
    const staff = await StaffModel.findOne({"_id": new mongoose.Types.ObjectId(staff_id), user_id: new mongoose.Types.ObjectId(user_id)});
    if(!staff){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }
    const company = await CompanyModel.findOne({"_id": staff.company_id});
    await StaffModel.updateOne({"_id": staff._id},
    {
        $set: {
            is_active: 2 
        }
    });

    await sendMailchimpTransactionalEmail(CASHD_ACCOUNT_DELETION_REQUEST_SUBJECT, "CashD", CASHD_ALERT_EMAIL_SENDER, [{
        email: "support@cashd.com.au",
        type: "to"
    }], emailDeleteAccountToCashDTemplateBuilder(staff.email, `${staff.first_name} ${staff.last_name}`, staff.mobile, company.company_name))

    return res.status(200).json({success: true, message: 'Your account has been deactivated.', code: 200});
};

exports.getCodeLogin = async function (req, res) {
    try {
        const {email, fullname, code} =  await AuthService.getInstance().getCodeLogin(req.query)
        if (email && fullname && code) {
            await sendMailOTPLogin(
                email,
                fullname,
                "CashD OTP Login",
                code
            )
        }
    } catch (error) {
        return res.status(400).json({
            success: false,
            result: null,
            message: error.message,
            code: 400,
            errorCode: error.errorCode,
        });
    }
    return res.status(200).json({
        success: true,
        result: null,
        message: "Code sent successfully.",
        code: 200,
    })
}


