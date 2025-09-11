class ApiError extends Error {

    constructor(message, code, errorCode) {
        super(message);
        this.code = code;
        this.errorCode = errorCode;
    }
}

module.exports = ApiError;