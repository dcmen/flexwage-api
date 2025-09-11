
const responseMessage = require("../constants/responseMessage");
const { upsertCodeLoginSignupFunc, getCodeLoginSignupFunc, updateCodeLoginSigupFunc, sendMailOTPLoginFunc } = require("../methods/codeLoginSignup.V2.methods");
const { getUserFunc, createUserFunc } = require("../methods/user.V2.methods");
const { sendError, sendSuccess } = require("../utils/responseHandler");
const { generateToken } = require("../utils/tokenHandler");
const { SIGNUP_PAYLOAD, validateFunc, LOGIN_PAYLOAD, OTP_VERIFICATION_PAYLOAD } = require("../validations/user.V2.validation");

let signup = async (req, res) => {
    try {
        let { body } = req
        let validateResult = await validateFunc(SIGNUP_PAYLOAD, body)
        if (validateResult?.message) {
            return sendError(res, responseMessage.STATUS_MSG.ERROR.JOI_ERROR(validateResult.message))
        }

        let criteria = {
            email: body.email
        }
        let project = {
            _id: 1,
            email: 1
        }
        let options = {
            lean: true
        }

        let getUserData = await getUserFunc(criteria, project, options)
        if (getUserData?._id && getUserData?.email) {
            return sendError(res, responseMessage.STATUS_MSG.ERROR.EMAIL_ALREADY_EXISTS)
        } else {
            let OTPCode = (Math.floor(Math.random() * 10000) + 10000).toString().substring(1)
            let otpGenerateData = {
                code: OTPCode,
                email: body.email,
                codeVerified: false
            }
            let [createUserData, OTP] = await Promise.all([createUserFunc(body), upsertCodeLoginSignupFunc(otpGenerateData)])
            await sendMailOTPLoginFunc({ toMail: body.email, name: body.first_name, subject: 'Cashd signup OTP', code: OTPCode })
            return res.status(200).json(createUserData)
        }
    } catch (e) {
        throw e
    }
};

let signin = async (req, res) => {
    try {
        let { email } = req.body
        let validateResult = await validateFunc(LOGIN_PAYLOAD, req.body)
        if (validateResult?.message) {
            return sendError(res, responseMessage.STATUS_MSG.ERROR.JOI_ERROR(validateResult.message))
        }

        let criteria = {
            email
        }
        let project = {
            _id: 1,
            email: 1,
            first_name: 1
        }
        let options = {
            lean: true
        }

        let getUserData = await getUserFunc(criteria, project, options)
        console.log('++++', getUserData)
        if (getUserData?._id && getUserData?.email) {
            let OTPCode = (Math.floor(Math.random() * 10000) + 10000).toString().substring(1)
            let otpGenerateData = {
                code: OTPCode,
                email,
                codeVerified: false
            }
            let [OTP] = await Promise.all([ upsertCodeLoginSignupFunc(otpGenerateData)])
            await sendMailOTPLoginFunc({ toMail: email, name: getUserData.first_name, subject: 'Cashd signup OTP', code: OTPCode })
            return sendSuccess(res, responseMessage.STATUS_MSG.SUCCESS.SUCCESS_MESSAGE)
        } else {
            return sendError(res, responseMessage.STATUS_MSG.ERROR.EMAIL_DOESNT_EXISTS)
        }
    } catch (e) {
        throw e
    }
};

let verifyOTPAuthentication = async (req, res) => {
    try {
        let { OTP, email } = req.body
        let validateResult = await validateFunc(OTP_VERIFICATION_PAYLOAD, req.body)
        if (validateResult?.message) {
            return sendError(res, responseMessage.STATUS_MSG.ERROR.JOI_ERROR(validateResult.message))
        }
        let criteria = {
            email,
        }
        let project = {}
        let options = { lean: true }
        let getOTPData = await getCodeLoginSignupFunc(criteria, project, options)
        if (getOTPData?.code === OTP && getOTPData?.codeVerified === false) {
            let criteriaCodeLoginSignup = {
                email
            }
            let datatoUpdate = {
                codeVerified: true
            }
            let criteriaUser = {
                email
            }
            await updateCodeLoginSigupFunc(criteriaCodeLoginSignup, datatoUpdate)
            let userData = await getUserFunc(criteriaUser, {email: 1, _id: 1})
            var jwtTokenObj = {
                user_id: userData._id,
                email: userData.email,
            };
            let token = await generateToken(jwtTokenObj)
            return sendSuccess(res, responseMessage.STATUS_MSG.SUCCESS.AUTHENTICATE_WITH_TOKEN(token))
        } else {
            return sendError(res, responseMessage.STATUS_MSG.ERROR.WRONG_OTP)
        }
    } catch (e) {
        throw e
    }
}

let resendVerificationOTP = async (req, res) => {               
    try {
        let { email } = req.body
        let validateResult = await validateFunc(LOGIN_PAYLOAD, req.body)
        if (validateResult?.message) {
            return sendError(res, responseMessage.STATUS_MSG.ERROR.JOI_ERROR(validateResult.message))
        }

        let criteria = {
            email,
        }
        let project = {}
        let options = { lean: true }
        let userData = await getUserFunc(criteria, project, options)
        // console.log('++++', getOTPData)
        if (userData?._id) {
            let OTPCode = (Math.floor(Math.random() * 10000) + 10000).toString().substring(1)
            let otpGenerateData = {
                code: OTPCode,
                email: body.email,
                codeVerified: false
            }
            let mailContent = { toMail: body.email, name: body.first_name, subject: 'Cashd signup OTP', code: OTPCode }
            await Promise.all([sendMailOTPLoginFunc(mailContent), upsertCodeLoginSignupFunc(otpGenerateData)])
            return sendSuccess(res, responseMessage.STATUS_MSG.SUCCESS.OTP_SEND_SUCCESSFULLY)
            
        } else {
            return sendError(res, responseMessage.STATUS_MSG.ERROR.WRONG_OTP)
        }
    } catch (e) {
        throw e
    }
}

module.exports = {
    signup,
    signin,
    verifyOTPAuthentication,
    resendVerificationOTP
}