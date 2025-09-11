module.exports = {
    STATUS_MSG: {
        SUCCESS: {
            OTP_SEND_SUCCESSFULLY: {
                success: true,
                result: null,
                message: 'OTP send successfully',
                code: 200,
                errorCode: "OTP_SEND_SUCCESSFULLY",
            },
            SUCCESS_MESSAGE: {
                success: true,
                result: null,
                message: 'Success',
                code: 200,
                errorCode: "SUCCESS_MESSAGE",
            },
            AUTHENTICATE_WITH_TOKEN: (jwtToken) => ({
                success: true,
                result: null,
                token: jwtToken,
                code: 200,
                errorCode: "AUTHENTICATE_WITH_TOKEN",
            })
        },
        ERROR: {
            JOI_ERROR: (joiErrorString) => ({
                success: false,
                result: null,
                message: joiErrorString,
                code: 400,
                errorCode: "JOI_ERROR",
            }),
            EMAIL_ALREADY_EXISTS: {
                success: false,
                result: null,
                message: 'Email Already Exists',
                code: 400,
                errorCode: "EMAIL_ALREADY_EXISTS",
            },
            EMAIL_DOESNT_EXISTS: {
                success: false,
                result: null,
                message: 'Email Doesnt Exists',
                code: 400,
                errorCode: "EMAIL_DOESNT_EXISTS",
            },
            WRONG_OTP: {
                success: false,
                result: null,
                message: 'Wrong OTP entered',
                code: 400,
                errorCode: "WRONG_OTP",
            }
        }
    }
}