const { postOTPLogin } = require('../userController')

const mockRequest = (obj) => {
    return {
        body: obj,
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
        .mockReturnValueOnce(Promise.resolve({created_date: new Date("2021-06-24T02:12:54.976+00:00")}))
        .mockReturnValue(Promise.resolve({created_date: new Date()})), //default
    }
})

describe('testing /postOTPLogin', () => {

    test("should 400 if email body is not set" , async () => {
        const req = mockRequest({});
        const res = mockResponse();

        await postOTPLogin(req,res)
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_EMAIL",
        });
    })

    test("should 400 if code body is not set" , async () => {
        const req = mockRequest({email: "test@gmail.com"});
        const res = mockResponse();

        await postOTPLogin(req,res)
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            result: null,
            message: 'The field "code" is required.',
            code: 400,
            errorCode: "FORGOT_PASSWORD_REQUIRE_CODE",
        });
    })

    test("should 400 if no code_forgot_password found" , async () => {
        const req = mockRequest({email: "test@gmail.com", code: "123456"});
        const res = mockResponse();

        await postOTPLogin(req,res)
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            result: null,
            message: 'Not found "Code" in system',
            code: 400,
            errorCode: "FORGOT_PASSWORD_NOT_CODE",
        });
    })

    test("should 400 if code expired (exceeded 3 mins)" , async () => {
        const req = mockRequest({email: "test@gmail.com", code: "123456"});
        const res = mockResponse();

        await postOTPLogin(req,res)
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            result: null,
            message: "Your Code was expired",
            code: 400,
            errorCode: "FORGOT_PASSWORD_CODE_EXPIRED"
        });
    })

    test("should pass all exceptions" , async () => {
        const req = mockRequest({email: "test@gmail.com", code: "123456"});
        const res = mockResponse();

        await postOTPLogin(req,res)
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: expect.any(Boolean),
                result: expect.any(Object),
                message: expect.any(String),
                code: expect.any(Number),
            })
        )
    })
})