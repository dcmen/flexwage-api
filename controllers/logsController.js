const RegistrationModel = require('../models/registration');
const RateModel = require('../models/rate');
const StaffModel = require('../models/staff');

exports.getLogsRegistration = async (req, res) => {
    let where = {$or: [
            {
                "email": new RegExp(req.query.q, 'i')
            },
            {
                "first_name": new RegExp(req.query.q, 'i')
            },
            {
                "last_name": new RegExp(req.query.q, 'i')
            },
            {
                "phone": new RegExp(req.query.q, 'i')
            },
        ]};
    const totalItems = await RegistrationModel.countDocuments(where);
    const registration = await RegistrationModel.aggregate([
        {
            $match: where
        },
        {
            $skip: +req.params.page * +req.params.pageSize
        },
        {
            $limit: +req.params.pageSize
        }
    ]);
    return res.status(200).send({success: true, result: registration, message: null, errorCode: null, totalItems: totalItems});
};

exports.getLogsRate = async (req, res) => {
    let where = {$or: [
        {
            "first_name": new RegExp(req.query.q, 'i')
        },
        {
            "last_name": new RegExp(req.query.q, 'i')
        }
        ]};
    const totalItems = await RateModel.countDocuments(where);
    const rates = await RateModel.aggregate([
        {
            $match: where
        },
        {
            $skip: +req.params.page * +req.params.pageSize
        },
        {
            $limit: +req.params.pageSize
        }
    ]);

    const averageRate = await RateModel.aggregate([
        {
            $group:
            {
                "_id": "_id",
                avg: { $avg: "$rate" }
            }
        }
    ]);
    return res.status(200).send({success: true, result: rates, message: null, errorCode: null, totalItems: totalItems, averageRate: averageRate.length > 0 ? averageRate[0].avg : 0});
};

exports.getLogsRateByStaffId = async (req, res) => {
    const rate = await RateModel.findOne({staff_id: req.params.id});
    return res.status(200).send({success: true, result: rate ? rate : null, message: null, errorCode: null});
};

exports.addLogsRate = async (req, res) => {
    const {staff_id, rate, comment} = req.body;
    const staff = await StaffModel.findById(staff_id);
    if (staff) {
        try {
            let rateModel = new RateModel({
                staff_id: staff_id,
                rate: rate,
                comment: comment,
                first_name: staff.first_name,
                last_name: staff.last_name
            });
            await rateModel.save();
            if(staff != null){
                //Update number of transactions
                await StaffModel.findOneAndUpdate({ "_id": staff._id }, 
                                                  {
                                                      $set: {
                                                          number_transaction_of_rate: 0
                                                      }
                                                  })
            }
            return res.status(200).send({success: true, result: null, message: "Add rate successfully.", errorCode: "ADD_RATE_SUCCESS"});
        } catch (error) {
            return res.status(200).send({success: false, result: null, message: "Add rate failed.", errorCode: "ADD_RATE_FAILED"});
        }
    } else {
        return res.status(200).send({success: false, result: null, message: "The staff does not exist.", errorCode: "STAFF_NOT_EXIT"});
    }

}