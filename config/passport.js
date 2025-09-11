var config = require('../config/config');
var JwtStrategy = require('passport-jwt').Strategy,
    ExtractJwt = require('passport-jwt').ExtractJwt;

// load up the user model
var User = require('../models/user');
var OauthAccout = require('../models/oauth/oauth_account');

module.exports = function (passport) {
    var opts = {};
    opts.jwtFromRequest = ExtractJwt.fromAuthHeaderWithScheme("jwt");
    opts.secretOrKey = config.JWT_SECRET_KEY;
    passport.use(new JwtStrategy(opts, async function (jwt_payload, done) {
        // var user = User.findOne({
        //     _id: jwt_payload._id
        // }, function (err, user) {
        //     if (err) {
        //         return done(err, false);
        //     }
        //     if (user) {
        //         done(null, user);
        //     } else {
        //         done(null, false);
        //     }
        // });
        var user = await User.findOne({
            _id: jwt_payload._id
        });
        if (user) {
            done(null, jwt_payload);
        } else {
            var author = await OauthAccout.findOne({_id: jwt_payload._id});
            if (author) {
                done(null, author);
            } else {
                done(null, false);
            }
        }
    }));
};