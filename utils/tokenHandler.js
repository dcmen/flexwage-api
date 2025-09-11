
const config = require("../config/database");
const TOKEN_EXPIRES_IN = 120;
var jwt = require('jsonwebtoken');

let generateToken = async (tokenObject) => {
    const token = await jwt.sign(tokenObject, config.SECRET_KEY, {
        expiresIn: TOKEN_EXPIRES_IN // 60s
    });
    return token
}

module.exports = {
    generateToken
}