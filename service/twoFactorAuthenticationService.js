const User = require("../models/user")
const CodeForgotPasswordModel = require('../models/code_forgot_password')
const { sendSms } = require('../controllers/commonController');
const ApiError = require("../utilities/ApiError");

/**
 * twoFactorAuthenticationService is a Singleton that is responsible for
 * the 2 Factor Authentication functionalities.
 * Methods this class provides:
 *      - isExistingOTPValid
 *      - getOTPLogin
 *      - postOTPLogin
 *      - isEmailProvided
 *      - generateEmailQuery
 *      - getCodeViaEmail
 *      - isCode30DaysValid
 *      - isExistingUser
 *      - generateNewCode
 *      - sendSMS
 *      - randomCode
 *      - isCodeProvided
 *      - getMatchingCode
 *      - isCodeValid
 *      - calculateTimeDifference
 * */
class AuthenticationService {

    static #instance;
    #type;

    /**
     * Static method to get single instance of this class.
     * This method is not thread-safe. If multiple processes
     * call it at the same time, multiple instances might be
     * created
     * @return {AuthenticationService}
     */
    static getInstance() {
        if (!AuthenticationService.#instance) {
            AuthenticationService.#instance = new AuthenticationService()
            AuthenticationService.#instance.initializeProperty();
        }
        return AuthenticationService.#instance
    }

    /**
     * Initialize type variable to an enum
     * for code_forogt_password collection:
     * type = 0 used for forgotten password
     * type = 1 used for registration
     * type = 2 used for 2fa on login
     * @return {void}
     */
    initializeProperty() {
        this.#type = {
            forgot_password: 0,
            registration: 1,
            login_2fa: 2,
            login_code:3
        }
    }

    /**
     * Used for /check2fa route, has a series of validation checks that throws errors
     * @param {object} req.query  - destructures and extracts the email field
     * @return {void}
     */
    async isExistingOTPValid({ email }) {
        await this.isEmailProvided(email)
        const { bypass_2fa } = await this.isExistingUser(email)
        if (bypass_2fa) {
            return
        }

        const emailQuery = await this.generateEmailQuery(email)

        const code = await this.getCodeViaEmail(emailQuery, this.#type.login_2fa)
        await this.isCode30DaysValid(code)
    }

    /**
     * Used for /getOTPLogin route, has a series of validation checks that throws errors
     * Responsible for validating if OTP to login is sent via sms or email
     * @param {object} req.body  - destructures and extracts the email and sendType field
     * @return {object} 
     */
    async getOTPLogin({ email, sendType }) {
        await this.isEmailProvided(email)

        const emailQuery = await this.generateEmailQuery(email)
        const { mobile, fullname } = await this.isExistingUser(emailQuery)
        const { code } = await this.generateNewCode(email, emailQuery, this.#type.login_2fa)

        if (sendType == "email") {
            return {email, fullname, code}
        } else {
            await this.sendSMS(mobile, code)
        }
        return {}
    }

    /**
     * Used for /postOTPLogin route, has a series of validation checks that throws errors
     * Responsible for validating if OTP to login is sent via sms or email
     * @param {object} req.body  - destructures and extracts the email, code, and remember field
     * @return {void} 
     */
    async postOTPLogin({ email, code, remember }) {
        await this.isEmailProvided(email)
        await this.isCodeProvided(code)

        const emailQuery = await this.generateEmailQuery(email)

        const codeMatch = await this.getMatchingCode(emailQuery, code, this.#type.login_2fa)
        await this.isCodeValid(codeMatch, 30 * 60 * 1000)
        await this.generateNewCode(email, emailQuery, this.#type.login_2fa, remember, code)
    }

    /**
     * Throws an error if required email field is undefined.
     * @param {string} email - checks that variable email is not undefined
     * @return {void} 
     */
    async isEmailProvided(email) {
        if (!email) {
            throw new ApiError("The field 'email' is required.", 400,  "REQUIRE_EMAIL") 
        }
    }

    /**
     * Uses the email value to create an object used for database queries
     * @param {string} email - uses email for query
     * @return {object} - regular expression format for queries
     */
    async generateEmailQuery(email) {
        return {
            $regex: email,
            $options: "i",
        }
    }

    /**
     * Uses params and queries the code_forgot_password collection, 
     * if query return undefined throws an error 
     * @param {object} email - uses email regex for query
     * @param {number} type - uses type for query
     * @return {object} type - document retrieved from DB
     */
    async getCodeViaEmail(email, type) {
        const code = await CodeForgotPasswordModel.findOne({ email, type })
        if (!code) {
            throw new ApiError('Not found "Code" in system', 400,  "NOT_CODE_FOUND") 
        }
        return code
    }

    /**
     * Validates if code object has remember_30_days enabled
     * if it enabled check if it has passed 30 days.
     * @param {object} code - extracts the remeber_30_days and created_date
     * @return {void}
     */
    async isCode30DaysValid({ remember_30_days, created_date }) {
        if (!remember_30_days) {
            throw new ApiError("OTP 'Code' not remembered for 30 days", 400,  "CODE_NOT_REMEMBERED_30_DAYS") 
        }

        const diffTime = await this.calculateTimeDifference(created_date)
        
        if (diffTime > 30 * 24 * 60 * 60 * 1000) { 
            throw new ApiError("OTP 'Code' exceeded 30 days", 400,  "CODE_EXCEEDED_30_DAYS") 
        }
    }

    /**
     * Check if user exsits in the User collection via email
     * @param {object} email - used as the value regex to query
     * @return {object} - return document from DB
     */
    async isExistingUser(email) {
        const user = await User.findOne({ email })
        if (!user) {
            throw new ApiError("This user does not exist", 400,  "USER_NOT_EXIST") 
        }
        return user
    }

    /**
     * Deletes exsiting document with matching email and type and creates a new document with updated fields
     * @param {string} email - used as a value in new document
     * @param {object} emailQuery - used as the value regex in query
     * @param {number} type - used as the value in query
     * @param {string} remember - used as a value in new document
     * @param {number} code - used as a value in the new document
     * @return {object} - return document from DB
     */
    async generateNewCode(email, emailQuery, type, remember, code) {
        await CodeForgotPasswordModel.deleteMany({ email: emailQuery, type })
        const newCode = await CodeForgotPasswordModel.create(
            {
                code: code ?? this.randomCode(), // this operator is called Nullish Coalescing
                email,
                type,
                created_date: new Date(),
                remember_30_days: remember === 'on' ? true : false,
            }
        )
        return newCode
    }

    /**
     * Send the OTP code to the mobile number provided if it fails it will throw an error
     * @param {string} mobile - used and the mobile number the sms code is being sent to
     * @param {number} code - OTP code in the sms message
     * @return {void}
     */
    async sendSMS(mobile, code) {
        const sms = await sendSms( mobile, `Your CashD OTP login code is: ${code}` )
        if (sms.sid == null) {
            throw new Error(`Twilio: ${sms.message}`)
        }
    }

    /**
     * Generates a random 6 digit number
     * @return {string}
     */
    randomCode() {
        let result = "";
        const characters = "0123456789";
        const charactersLength = characters.length;
        for (let i = 0; i < 6; i++) {
            result += characters.charAt(Math.floor(Math.random() * charactersLength));
        }
        return result;
    }

    /**
     * Throws an error if required code field is undefined.
     * @param {string} code - checks that variable code is not undefined
     * @return {void} 
     */
    async isCodeProvided(code) {
        if (!code) {
            throw new ApiError("The field 'code' is required.", 400,  "CODE_REQUIRED") 
        }
    }

    /**
     * Throws an error if the document is not found using params
     * @param {object} email - uses as a value regex in query
     * @param {string} code - uses as a value in query
     * @param {string} type - uses as a value in query
     * @return {object} 
     */
    async getMatchingCode(email, code, type) {
        const codeMatch = await CodeForgotPasswordModel.findOne({ email, code, type })
        if (!codeMatch) {
            throw new ApiError("Not found 'Code' in system", 400,  "NOT_FOUND_CODE")
        }
        return codeMatch
    }

    /**
     * Throws an error if the document is not found using params
     * @param {object} codeMatch - destructures are extracts created_date field
     * @return {void} 
     */
    async isCodeValid({ created_date }, expireInTime) {
        const diffTime = await this.calculateTimeDifference(created_date)
        if (diffTime > expireInTime) {
            throw new ApiError("Your Code has expired", 400,  "CODE_EXPIRED")
        }
    }

    /**
     * Calculates the time difference between the param created_date and the current time.
     * @param {datetime} created_date - destructures are extracts created_date field
     * @return {number} - time difference 
     */
    async calculateTimeDifference(created_date) {
        const createdDate = new Date(created_date);
        const now = new Date();
        return now.getTime() - createdDate.getTime();
    }

    /**
     * used to send OTP for login by code
     * @param {string} email - used as a value in new document
     * @return {object} - return document from DB
     */
    async getCodeLogin({ email }) {
        await this.isEmailProvided(email)

        const emailQuery = await this.generateEmailQuery(email)
        const { fullname } = await this.isExistingUser(emailQuery)
        const { code } = await this.addNewCodeLogin(email, emailQuery, this.#type.login_code)

        return {email, fullname, code}
    }

    /**
     * Deletes exsiting document with matching email and type and creates a new document with updated fields
     * @param {string} email - used as a value in new document
     * @param {object} emailQuery - used as the value regex in query
     * @param {number} type - used as the value in query
     * @param {number} code - used as a value in the new document
     * @return {object} - return document from DB
     */
    async addNewCodeLogin(email, emailQuery, type) {
        await CodeForgotPasswordModel.deleteMany({ email: emailQuery, type })
        const newCode = await CodeForgotPasswordModel.create(
            {
                code: this.randomCode(),
                email,
                type,
                created_date: new Date()
            }
        )
        return newCode
    }

    /**
     * Used to verify the login code
     * @param {string} email - the user email
     * @param {number} code - the code which need to be verified
     * @return {void}
     */
    async verifyCodeLogin(email, code) {
        await this.isEmailProvided(email)
        await this.isCodeProvided(code)

        const emailQuery = await this.generateEmailQuery(email)
        const codeMatch = await this.getMatchingCode(emailQuery, code, this.#type.login_code)
        await this.isCodeValid(codeMatch, 60 * 1000)
        await CodeForgotPasswordModel.deleteMany({ email: emailQuery, type: this.#type.login_code })
    }
}

module.exports = AuthenticationService