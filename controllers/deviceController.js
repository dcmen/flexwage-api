var mongoose = require('mongoose');
var DeviceModel = require("../models/device");

exports.updateDeviceToken = async function(req, res){
    if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }

    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    if(!req.body.device_id){
        return res.status(400).json({success: false, result: null, message: 'The field "device_id" is required.', code: 400, errorCode: "REQUIRE_DEVICE_ID"});
    }
    if(!req.body.device_token){
        return res.status(400).json({success: false, result: null, message: 'The field "device_token" is required.', code: 400, errorCode: "REQUIRE_DEVICE_TOKEN"});
    }
    if(req.body.os == null){
        return res.status(400).json({success: false, result: null, message: 'The field "os" is required.', code: 400, errorCode: "REQUIRE_OS"});
    }
    
    var device = await DeviceModel.findOne({ "staff_id": req.body.staff_id,
                                               "device_id": req.body.device_id,
                                               "os" : req.body.os});
    if(device != null) {
        await DeviceModel.findOneAndUpdate({"_id": device._id}, 
                        { $set: {
                            device_token: req.body.device_token
                        }});
        device.device_token = req.body.device_token
    } else {
        var newDevice = new DeviceModel({
            staff_id: req.body.staff_id,
            system_employee_id: req.body.system_employee_id,
            company_id: req.body.company_id,
            device_id: req.body.device_id,
            device_token: req.body.device_token,
            os : req.body.os
          });
        device = await newDevice.save(); 
    }
    return res.json({success: true, result: device, message: 'Updated successfully.', code: 200});
};

exports.removeDeviceToken = async function(req, res){
    if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
    }
    if(!req.body.device_id){
        return res.status(400).json({success: false, result: null, message: 'The field "device_id" is required.', code: 400, errorCode: "REQUIRE_DEVICE_ID"});
    }
    await DeviceModel.deleteMany({staff_id: new mongoose.Types.ObjectId(req.body.staff_id), device_id: req.body.device_id})
    return res.json({success: true, result: null, message: '', code: 200});
}