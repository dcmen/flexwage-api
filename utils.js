const jwt = require('jsonwebtoken');
var passport = require('passport');
require('./config/passport')(passport);

module.exports = {
    verifyJwtToken: (token, secretKey) => {
        return new Promise((resolve, reject) => {
            jwt.verify(token, secretKey, (err, decoded) => {
                if (err) {
                    return reject(err);
                }
                resolve(decoded);
            });
        });
    }
}