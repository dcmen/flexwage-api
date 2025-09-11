var jwt = require('jsonwebtoken');
var mongoose = require('mongoose');

var config = require('../config/database');
var utils = require('../utils');

var Code = require('../models/oauth/code');
var Client = require('../models/oauth/client');
var User = require("../models/user");
var StaffModel = require("../models/staff");
var Refresh = require("../models/oauth/refresh_token");
var Company = require("../models/company");
var OauthAccount = require("../models/oauth/oauth_account");
const e = require('express');
const TOKEN_EXPIRES_IN = 120;
const REFRESH_TOKEN_TIME_CHANGE = 15 * 1000;

exports.login = async (req, res) => {
    if (!req.body.email) {
        return res.json({
            success: false,
            result: null,
            message: 'The field "email" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_EMAIL"
        });
    }

    if (!req.body.password) {
        return res.json({
            success: false,
            result: null,
            message: 'The field "password" is required.',
            code: 400,
            errorCode: "REGISTER_REQUIRE_PASSWORD"
        });
    }
    if (req.body.time_offset == null) {
        return res.json({
            success: false,
            result: null,
            message: 'The field "time_offset " is required.',
            code: 400,
            errorCode: "REQUIRE_TIME_OFFSET_OF_TIMEZONE"
        });
    }

    var user = await User.findOne({
        email: new RegExp("^" + req.body.email.toLowerCase() + "$", 'i')
    });
    if (!user) {
        var oauthAccount = await OauthAccount.findOne({
            email: new RegExp("^" + req.body.email.toLowerCase() + "$", 'i')
        });
        if (oauthAccount) {
            await oauthAccount.comparePassword(req.body.password, async function (err, isMatch) {
                if (isMatch) {
                    const token = jwt.sign(oauthAccount.toJSON(), config.SECRET_KEY, {
                        expiresIn: 259200 // 3 day
                    });
                    return res.json({
                        success: true,
                        result: {
                            token: 'JWT ' + token
                        },
                        message: 'Login successfully.',
                        code: 200,
                        errorCode: "LOGIN_SUCCESSFULLY"
                    });
                } else {
                    return res.json({
                        success: false,
                        result: null,
                        message: 'Login failed: Password incorrect.',
                        code: 400,
                        errorCode: "LOGIN_ACCOUNT_INCORRECT"
                    });
                }
        });
        } else {
            return res.json({
                success: false,
                result: null,
                message: 'Login failed: Email or password incorrect.',
                code: 400,
                errorCode: "LOGIN_ACCOUNT_INCORRECT"
            });
        }
    } else {
        await user.comparePassword(req.body.password, async function (err, isMatch) {
            var systemArrs = Array()
            //Get staff infor
            var staffs = await StaffModel.aggregate([{
                    $match: {
                        "user_id": user._id
                    }
                },
                {
                    $lookup: {
                        from: "companies",
                        localField: 'company_id',
                        foreignField: '_id',
                        as: 'company_infor'
                    }
                },
                {
                    $lookup: {
                        from: "systems",
                        localField: 'company_infor.system_id',
                        foreignField: '_id',
                        as: 'system_infor'
                    }
                },
                {
                    $unwind: "$company_infor"
                },
                {
                    $unwind: "$system_infor"
                },
                {
                    $sort: {
                        created_date: -1
                    }
                }
            ]);

            var systemIds = new Array();
            for (var i = 0; i < staffs.length; i++) {
                if (staffs[i].system != null) {
                    systemIds.push(staffs[i].system_infor._id);
                }
            }
            if (systemIds.length == 0) {
                //Get System from Users Table
                if (user.system_id != null) {
                    systemArrs = await SystemModel.find({
                        _id: user.system_id
                    })
                }
            } else {
                //Get System from Staffs Table
                systemArrs = await SystemModel.find({
                    _id: {
                        $in: systemIds
                    }
                })
            }

            if (isMatch) {
                if (!req.body.client_id) {
                    // if user is found and password is right create a token
                    const token = jwt.sign(user.toJSON(), config.SECRET_KEY, {
                        expiresIn: 259200 // 3 day
                    });
                    return res.json({
                        success: true,
                        result: {
                            token: 'JWT ' + token,
                            systems: systemArrs,
                            staffs: staffs,
                            user_id: user._id
                        },
                        message: 'Login successfully.',
                        code: 200,
                        errorCode: "LOGIN_SUCCESSFULLY"
                    });
                } else {
                    var client = await Client.findOne({_id: req.body.client_id});
                    return res.json({
                        success: true,
                        result: {
                            systems: systemArrs,
                            staffs: staffs,
                            client: client,
                            user_id: user._id,
                        },
                        message: 'Login successfully.',
                        code: 200,
                        errorCode: "LOGIN_SUCCESSFULLY"
                    });
                }
            } else {
                return res.json({
                    success: false,
                    result: null,
                    message: 'Login failed: Email or password incorrect.',
                    code: 400,
                    errorCode: "LOGIN_ACCOUNT_INCORRECT"
                });
            }
        });
    }
}

exports.getCode = async (req, res) => {
    try {
        const code = makeCode(70);
        const client = await Client.findOne({_id: req.body.client_id});
        var codeSchema = new Code({
            status: 0,
            client_id: client._id,
            code: code,
            staff_id: req.body.staff_id,
            user_id: req.body.user_id,
        });
        await codeSchema.save();
        return res.json({
            success: true,
            result: {
                code: code
            },
            message: '',
            code: 200,
            errorCode: ""
        });
    }
    catch (error) {
        return res.json({
            success: false,
            result: null,
            message: 'Invalidate params',
            code: 400,
            errorCode: ""
        });
    }
}

exports.addClient = async (req, res) => {
    if (!req.body.user_id) {
        return res.json({
            success: false,
            result: null,
            message: 'The field "user_id" is required.',
            code: 400,
            errorCode: "ADD_CLIENT_REQUIRE_USER_ID"
        });
    }
    if (!req.body.name) {
        return res.json({
            success: false,
            result: null,
            message: 'The field "name" is required.',
            code: 400,
            errorCode: "ADD_CLIENT_REQUIRE_NAME"
        });
    }

    if (!req.body.redirect_uri) {
        return res.json({
            success: false,
            result: null,
            message: 'The field "redirect_uri" is required.',
            code: 400,
            errorCode: "ADD_CLIENT_REQUIRE_REDIRECT_URI"
        });
    }
    try {
        let client = new Client();
        client.user_id = req.body.user_id;
        client.name = req.body.name;
        client.description = req.body.description ? req.body.description  : null;
        client.logo_uri = req.body.logo_uri ? req.body.logo_uri : null;
        client.redirect_uri = req.body.redirect_uri ? req.body.redirect_uri : null;
        client.client_secret = makeCode(24);
        await client.save();
        return res.json({
            success: true,
            result: null,
            message: '',
            code: 200,
            errorCode: "ADD_CLIENT_SUCCESSFULLY"
        });
    } catch (error) {
        return res.json({
            success: false,
            result: null,
            message: '',
            code: 400,
            errorCode: "ADD_CLIENT_FAILED"
        });
    }
}

exports.editClient = async (req, res) => {
    const option = {
        name: req.body.name,
        description: req.body.description,
        logo_uri: req.body.logo_uri,
        redirect_uri: req.body.redirect_uri
    };

    Client.findByIdAndUpdate({_id: req.body._id}, option, function(err, result) {
        if (err) {
            return res.json({
                success: false,
                result: null,
                message: '',
                code: 202,
                errorCode: "UPDATE_CLIENT_FAILED"
            });
        } else {
            return res.json({
                success: true,
                result: result,
                message: '',
                code: 200,
                errorCode: "UPDATE_CLIENT_SUCCESSFULLY"
            });
        }
    });
}

exports.getClient = async (req, res) => {
    const client = await Client.findById({_id: mongoose.Types.ObjectId(req.query.id)});
    if (client) {
        return res.status(200).json({
            success: true,
            result: client,
            message: '',
            code: 200,
            errorCode: ""});
    } else {
        return res.status(202).json({
            success: false,
            result: null,
            message: '',
            code: 202,
            errorCode: ""});
    }
}

exports.getClients = async (req, res) => {
    var isCount = 0;
    var totalCount = await  Client.find({user_id: mongoose.Types.ObjectId(req.user_id)}).countDocuments();
    var page = 0,
        pageSize = totalCount;
    if (req.query.page && req.query.pageSize) {
        page = parseInt(req.query.page);
        pageSize = parseInt(req.query.pageSize);
    }
    if(req.query.q) {
        isCount = 1;
    }
    var clients = await Client.aggregate([
        {
            $match: {
            $or: [{
                name: new RegExp(req.query.q, "i")
            },
            {
                redirect_uri: new RegExp(req.query.q, "i")
            },
            {
                _id: new RegExp(req.query.q, "i")
            }
            ],
            $and: [{
                user_id:  mongoose.Types.ObjectId(req.user_id)
            }]
        },
        }]).skip(page * pageSize).limit(pageSize);
    let numberTotal = isCount === 1 ? clients.length : totalCount;
    return res.json({
        success: true,
        result: clients,
        pageIndex: page,
        pageSize: pageSize,
        totalCount: numberTotal,
        totalPages: Math.ceil(numberTotal / pageSize),
        hasPreviousPage: page > 0 ? true : false,
        hasNextPage: page + 1 < Math.ceil(numberTotal / pageSize) ? true : false,
        message: '',
        code: 200,
        errorCode: "GET_SUCCESSFULLY"
    });
}

exports.deleteClient = async (req, res) => {
    try {
        const client = await Client.findOneAndRemove({_id: req.body.id});
        const code = await Code.findOneAndRemove({client_id: client._id});
        return res.json({
            success: true,
            result: {client: client, code: code},
            message: '',
            code: 202,
            errorCode: "DELETE_CLIENT_SUCCESSFULLY"
        });
    } catch (err) {
        return res.json({
                success: false,
                result: null,
                message: err,
                code: 202,
                errorCode: "DELETE_CLIENT_FAILED"
            });
    }

}

exports.getAccessoken = async (req, res) => {
    const code = req.body.code;
    const client_id = req.body.client_id;
    const client_secret = req.body.client_secret;
    if (code && client_id) {
        const client = await Client.aggregate([
            {
                $match: {
                    $and: [{ "_id":  mongoose.Types.ObjectId(client_id)}, {"client_secret": client_secret}]
                }
            },
            {
                    $lookup: {
                        from: "codes",
                        pipeline: [{ 
                            $match: { 
                                $and: [
                                    { "client_id": mongoose.Types.ObjectId(client_id)},
                                    {"code": code}
                                    ]}}],
                        as: "code"
                }
            },
            {
                $lookup: {
                    from: "staffs",
                    localField: "code.staff_id",
                    foreignField: "_id",
                    as: "staff"
                }
                },
                {
                    $lookup: {
                        from: "users",
                        localField: "code.user_id",
                        foreignField: "_id",
                        as: "user"
                }
            },
            {$unwind : "$code"},
            {$unwind : "$staff"},
            {$unwind : "$user"},
        ]);
        if (client.length > 0) {
            var objNew = {
                ...client[0].user,
                client_id: client[0]._id,
                staff_id: client[0].staff._id,
                company_id: client[0].staff.company_id
            };

            const token = jwt.sign(objNew, config.SECRET_KEY, {
                expiresIn: TOKEN_EXPIRES_IN // 60s
            });

            const refreshToken = jwt.sign({client_id: client_id, staff_id: client[0].staff._id, client_secret: client_secret, company_id: client[0].staff.company_id}, config.REFRESH_SECRET_KEY, {
                expiresIn: 31536000 // 1 Y
            });

            try {
                await Code.findOneAndDelete({_id: client[0].code._id});

                var clientRefreshToken = await Refresh.findOne({client_id: client_id})
                if(clientRefreshToken != null){
                    await Refresh.findOneAndUpdate({"_id": clientRefreshToken._id}, 
                        { $set: {
                            "value": refreshToken,
                            "last_value" : refreshToken,
                            "updated_at" : new Date()
                        }}); 
                } else {
                    const refresh = new Refresh({
                        value: refreshToken,
                        last_value: refreshToken,
                        user_id: objNew._id,
                        client_id: objNew.client_id,
                        staff_id: client[0].staff._id,
                        updated_at: new Date()
                    });
                    await refresh.save();
                }
                return res.json({
                    success: true,
                    token:  "JWT " + token,
                    refresh_token: refreshToken,
                    message: "",
                    code: 200,
                    errorCode: ""
                });
            } catch (error) {
                console.log(error);
                return res.json({
                    success: false,
                    message: 'Invalidate params',
                    code: 400,
                    errorCode: ""
                });
            }
        } else {
            return res.json({
                    success: false,
                    message: 'Invalidate params',
                    code: 400,
                    errorCode: ""
                });
        }
        
    } else {
        return res.json({
            success: false,
            result: null,
            message: '',
            code: 400,
            errorCode: "INVALIDATE_PARAMS"
        });
    }
}

exports.refreshToken = async (req, res) => {
    var refreshToken = req.body.refresh_token;
    var clent_id = req.body.client_id;
    var client_secret = req.body.client_secret;
    if (refreshToken) {
        try {
            var decode = await utils.verifyJwtToken(refreshToken, config.REFRESH_SECRET_KEY);
            const client = await Client.findOne({_id: clent_id, client_secret: client_secret});
            if (client) {
                const refreshTokenResult = await Refresh.findOne({value: refreshToken, client_id: clent_id});
                if (refreshTokenResult) {
                    const user = await User.findOne({_id: refreshTokenResult.user_id});
                    var userObj = user.toJSON();
                    userObj.clent_id = clent_id;
                    userObj.staff_id = decode.staff_id;
                    userObj.company_id = decode.company_id;
                    const token = jwt.sign(userObj, config.SECRET_KEY, {
                        expiresIn: TOKEN_EXPIRES_IN,
                    });

                    var updatedAt = new Date(refreshTokenResult.updated_at);
                    var now = new Date();
                    var diffTime = now.getTime() - updatedAt.getTime();
                    if(diffTime > REFRESH_TOKEN_TIME_CHANGE){
                        refreshToken = jwt.sign({client_id: clent_id, staff_id: decode.staff_id, client_secret: client_secret, company_id: decode.company_id}, config.REFRESH_SECRET_KEY, {
                            expiresIn: 31536000 // 1 Y
                        });
                        await Refresh.findOneAndUpdate({"_id": refreshTokenResult._id}, 
                                { $set: {
                                    "value": refreshToken,
                                    "last_value" : req.body.refresh_token,
                                    "updated_at" : new Date()
                                }}); 
                    } else {
                        refreshToken = refreshTokenResult.value
                    }

                    return res.json({
                        success: true,
                        token: "JWT " + token,
                        refresh_token: refreshToken,
                        clent_id: clent_id,
                        message: '',
                        code: 200,
                        errorCode: ""
                    });
                } else {
                    return res.status(403).json({
                        message: 'Invalid refresh token',
                    });
                }
            } else {
                return res.status(403).json({
                    message: 'Invalid refresh token',
                });
            }
        } catch (err) {
            return res.status(403).json({
                message: 'Invalid refresh token',
            });
        }
    } else {
        return res.json({
            success: false,
            result: null,
            message: 'Invalid params',
            code: 400,
            errorCode: "INVALIDATE_PARAMS"
        });
    }
}

exports.getUserInfor = async (req, res) => {
    const user_id = req.user_id;
    if (user_id) {
        const user = await User.findById({_id: mongoose.Types.ObjectId(user_id)});
        return res.status(200).json({
            success: true,
            result: user,
            message: '',
            errorCode: ''
        });
    } else {
        return res.status(403).json({
            message: 'Invalid params',
        });
    }
}

exports.getCompanyInfor = async (req, res) => {
    const company_id = req.company_id;
    const company = await Company.findOne({_id: company_id});
    if (company) {
        return res.status(200).json({
            success: true,
            result: company,
            message: '',
            errorCode: ''
        });
    } else {
        return res.status(403).json({
            message: 'Invalid params',
        });
    }
}

exports.getStaffInfor = async (req, res) => {
    const { staff_id } = req;
    let staff = await StaffModel.findOne({_id: mongoose.Types.ObjectId(staff_id)});
    if (staff) {
        return res.status(200).json({
            success: true,
            result: staff,
            message: '',
            errorCode: ''
        });
    } else {
        return res.status(403).json({
            message: 'Invalid params',
        });
    }
}

exports.registerOauth = async (req, res) => {
    try {
        var {first_name, last_name, email, password} = req.body;
        var user = await OauthAccount.findOne({
            email: new RegExp("^" + req.body.email.toLowerCase() + "$", 'i')
        });
        if (user) {
            return res.json({
                success: false,
                result: null,
                message: "The email address you have entered is already registered.",
                code: 200,
                errorCode: "REGISTER_FAILED"
            });
        }
        var oauth = new OauthAccount();
        oauth.first_name = first_name;
        oauth.last_name = last_name;
        oauth.fullname = first_name + " " + last_name;
        oauth.email = email;
        oauth.password = password;
        await oauth.save();
        return res.json({
            success: true,
            result: oauth,
            message: '',
            code: 200,
            errorCode: "REGISTER_SUCCESSFULLY"
        }); 
    } catch (error) {
        return res.status(400).json({
            success: false,
            result: null,
            message: "Sorry, register failed.",
            code: 400,
            errorCode: "REGISTER_FAILED"
        });
    }
}

exports.getSecret = async (req, res) => {
    var client = await Client.findOne({_id: req.body.client_id});
    if (client) {
        return res.status(200).json({
            success: true,
            result: client,
            message: "",
            code: 200,
            errorCode: ""
        });
    } else {
        return res.status(400).json({
            success: false,
            result: null,
            message: "",
            code: 400,
            errorCode: "FAILED"
        });
    }
}

function makeCode(length) {
    var result           = '';
    var characters       = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    var charactersLength = characters.length;
    for ( var i = 0; i < length; i++ ) {
       result += characters.charAt(Math.floor(Math.random() * charactersLength));
    }
    return result;
}