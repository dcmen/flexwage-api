const { check2fa } = require('../userController')

const mockRequest = (obj) => {
    return {
        query: obj,
    }
}
const mockResponse = () => {
    const res = {};
    res.json = jest.fn().mockReturnValue(res);
    res.status = jest.fn().mockReturnValue(res);
    return res;
};

jest.mock('../../models/code_forgot_password', () => {
    return {
        findOne: jest.fn()
        .mockReturnValueOnce(Promise.resolve(undefined))
        .mockReturnValueOnce(Promise.resolve({remember_30_days: false}))
        .mockReturnValueOnce(Promise.resolve({remember_30_days: true, created_date: new Date("2021-06-24T02:12:54.976+00:00") }))
        .mockReturnValueOnce(Promise.resolve({remember_30_days: true, created_date: new Date() }))
    }
})

jest.mock('../../models/user', () => {
    return {
        findOne: jest.fn()
        .mockReturnValueOnce(Promise.resolve({bypass_2fa:true}))
        .mockReturnValue(Promise.resolve({bypass_2fa:false})) //default
    }
}) 

describe('testing /check2fa', () => {

    test("should 400 if email query is not set" , async () => {
        const req = mockRequest({});
        const res = mockResponse();
        await check2fa(req,res)
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            "code": 400,
            "errorCode": "FORGOT_PASSWORD_REQUIRE_EMAIL",
            "message": "The field \"email\" is required.",
            "result": null,
            "success": false,
        });
    })

    test("should pass if user bypass enable" , async () => {
        const req = mockRequest({email:"test@gmail.com"});
        const res = mockResponse();

        await check2fa(req,res)
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            message: "Admin OTP bypass enabled",
            code: 200,
        });
    })

    test("should 400 if code_forgot_password is null" , async () => {
        const req = mockRequest({email:"test@gmail.com"});
        const res = mockResponse();

        await check2fa(req,res)
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            result: null,
            message: 'Not found "Code" in system',
            code: 400,
            errorCode: "EMAIL_CODE_NOT_FOUND",
        });
    })

    test("should 400 if 30 days option is not specified" , async () => {
        const req = mockRequest({email:"test@gmail.com"});
        const res = mockResponse();

        await check2fa(req,res)
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            result: null,
            message: 'OTP "Code" not remembered for 30 days',
            code: 400,
            errorCode: "CODE_NOT_REMEMBERED",
        });
    })

    test("should 400 if 30 days option is specified but exceed 30 days limit" , async () => {
        const req = mockRequest({email:"test@gmail.com"});
        const res = mockResponse();

        await check2fa(req,res)
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            result: null,
            message: 'OTP "Code" exceeded 30 days',
            code: 400,
            errorCode: "CODE_REMEMBERED_EXPIRED",
        });
    })

    test("should pass all exceptions" , async () => {
        const req = mockRequest({email:"test@gmail.com"});
        const res = mockResponse();

        await check2fa(req,res)
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            message: "Code is valid.",
            code: 200,
        });
    })

}) 