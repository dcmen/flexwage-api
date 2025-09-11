let mongoose = require("mongoose");

let CycleModel = require("../models/cycle");
let PeriodOriginationModel = require("../models/pay_period_origination");
let StaffModel = require("../models/staff");

exports.addCycles = async (req, res) => {
  try {
    let cycleCheck = await CycleModel.find().sort({position: -1});
    let position = 0;
    if (cycleCheck.length > 0) {
      position = cycleCheck[0].position;
    }
    req.body.cycles.forEach(async (element, index) => {
      const { name, cycle_system_id, cycle_type } = element;
      let cycleCheck = await CycleModel.findOne({cycle_type: cycle_type});
      if (!cycleCheck) {
        let cycle = new CycleModel();
        cycle.name = name;
        cycle.cycle_system_id = cycle_system_id;
        cycle.cycle_type = cycle_type;
        cycle.position = index + 1 + position;
        cycle.save();
      }
    });
    return res.send({
      success: true,
      result: null,
      message: "Successfully.",
      code: 200,
      errorCode: "REQUEST_OK",
    });
  } catch (error) {
    return res.status(400).send({
      success: false,
      result: null,
      message: "Failed",
      code: 400,
      errorCode: "REQUEST_OK",
    });
  }
};

exports.getCycles = async (req, res) => {
  let cycles = await CycleModel.find().sort({position: 1});
  if (cycles) {
    return res.send({
      success: true,
      result: cycles,
      message: "Successfully.",
      code: 200,
      errorCode: "REQUEST_OK",
    });
  }
  return res.status(400).send({
    success: false,
    result: null,
    message: "Failed",
    code: 400,
    errorCode: "REQUEST_OK",
  });
};

exports.addOriginationPayPeriod = async (req, res) => {
  if (!req.body.company_id) {
    return res
      .status(400)
      .json({
        success: false,
        result: null,
        message: 'The field "company_id" is required.',
        code: 400,
        errorCode: "REQUIRE_COMPANY_ID",
      });
  }
  if (!req.body.name) {
    return res
      .status(400)
      .json({
        success: false,
        result: null,
        message: 'The field "name" is required.',
        code: 400,
        errorCode: "REQUIRE_NAME",
      });
  }
  if (!req.body.start_date) {
    return res
      .status(400)
      .json({
        success: false,
        result: null,
        message: 'The field "start_date" is required.',
        code: 400,
        errorCode: "REQUIRE_START_DATE",
      });
  }
  if (!req.body.cycle_id) {
    return res
      .status(400)
      .json({
        success: false,
        result: null,
        message: 'The field "cycle_id" is required.',
        code: 400,
        errorCode: "REQUIRE_CYCLE_ID",
      });
  }
  try {
    let { company_id, name, start_date, cycle_id, status } = req.body;
    let periodOrigination = new PeriodOriginationModel();
    periodOrigination.company_id = company_id;
    periodOrigination.name = name;
    periodOrigination.start_date = start_date;
    periodOrigination.cycle_id = cycle_id;
    periodOrigination.status = status;
    await periodOrigination.save();
    return res.send({
      success: true,
      result: periodOrigination,
      message: "Successfully.",
      code: 200,
      errorCode: "REQUEST_OK",
    });
  } catch (error) {
    return res.status(400).send({
      success: false,
      result: null,
      message: "Failed",
      code: 400,
      errorCode: "REQUEST_OK",
    });
  }
};

exports.getOriginationPayPeriods = async (req, res) => {
  const idCompany = req.query.company_id;
  let page = 0,
    pageSize = 10;
  if (req.query.page && req.query.pageSize) {
    page = parseInt(req.query.page);
    pageSize = parseInt(req.query.pageSize);
  }
  const query = idCompany
    ? { company_id: mongoose.Types.ObjectId(idCompany),  is_delete: false}
    : {is_delete: false};
  let totalItem = await PeriodOriginationModel.aggregate([
    {$match: query},
    {$lookup:
      {
        from: "cycles",
        localField: 'cycle_id',
        foreignField: '_id',
        as: 'cycle'
      }
    },
    { $unwind : "$cycle"},
    { $sort: {'created_date': -1}}
  ]);
  let payPeriods = await PeriodOriginationModel.aggregate([
    {$match: query},
    {$lookup:
      {
        from: "cycles",
        localField: 'cycle_id',
        foreignField: '_id',
        as: 'cycle'
      }
    },
    { $unwind : "$cycle"},
    { $sort: {'created_date': -1}},
    { $skip: page * pageSize},
    { $limit: pageSize}
  ]);
  return res
    .status(200)
    .send({
      result: payPeriods,
      totalItems: totalItem ? totalItem.length : 0,
      success: true,
      message: "Successfully.",
      code: 200,
      errorCode: "REQUEST_OK",
    });
};

exports.editOriginationPayPeriod = async (req, res) => {
  let id = req.body.id;
  let body = req.body;
  delete body.id;
  try {
    let payperiod = await PeriodOriginationModel.findOneAndUpdate({"_id": id, is_delete: false}, 
    { $set: {...body}});
    return res.send({
      success: true,
      result: payperiod,
      message: "Successfully.",
      code: 200,
      errorCode: "REQUEST_OK",
    }); 
  } catch (error) {
    return res.status(400).send({
      success: false,
      result: null,
      message: "Failed",
      code: 400,
      errorCode: "REQUEST_OK",
    });
  }
}

exports.deleteOriginationPayPeriod = async (req, res) => {
  let staff = await StaffModel.findOne({"pay_period_origination_id": req.body.id, "company_id": req.body.company_id});
  if (!staff) {
    await PeriodOriginationModel.findOneAndUpdate({_id: req.body.id, is_delete: false}, {is_delete: true});
    return res.send({
      success: true,
      result: null,
      message: "Successfully.",
      code: 200,
      errorCode: "REQUEST_OK",
    });
  } else {
    return res.send({
      success: false,
      result: null,
      message: "This pay cycle is assigned to employees so you cannot delete it.",
      code: 204,
      errorCode: "ORIGINATION_PAY_PERIOD_HAS_BEEN",
    });
  }
}

