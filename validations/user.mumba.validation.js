const Joi = require('joi');

const user = {
  body: Joi.object().keys({
    employeeId: Joi.string().trim().required(),
    firstName: Joi.string().trim().required(),
    lastName: Joi.string().trim().required(),
    systemCompanyName: Joi.string().trim().required(),
    mobile: Joi.string().trim().pattern(/^[\+]?[(]?[0-9]{3}[)]?[-\s\. ]?[-\s\. ]?[0-9]{0,4}[-\s\. ]?[0-9]{0,4}[-\s\. ]?[0-9]{2,4}$/im),
    deviceId: Joi.string().trim()
  }),
};

const withdrawal = {
  body: Joi.object().keys({
    earnedPay: Joi.number().required(),
    paycycle: Joi.object().keys({
      payCycleCode: Joi.string().required(),
      currentPayCycleStartDate: Joi.date().required(),
      currentPayCycleEndDate: Joi.date().required(),
      payrollFrequency: Joi.string().required(),
      payCycleName: Joi.string().required()
    }).required(),
    withdrawAmount: Joi.number().required(),
    bankDetails: Joi.object().keys({
      accountName: Joi.string().required(),
      accountNumber: Joi.string().required(),
      bsb: Joi.string().required()
    }).required(),
    mobile: Joi.string().required(),
    otcID: Joi.string().required()
  }),
};

const balance = {
  query: Joi.object().keys({
    earnedPay: Joi.number().required(),
    paycycleCode: Joi.string().required()
  }),
};

const createAndSendOtc = {
  body: Joi.object().keys({
    expireTime: Joi.number().required(),
    resendsIn: Joi.number().required(),
    mobile: Joi.string().required()
  }),
};

const verifyOtc = {
  body: Joi.object().keys({
    otc: Joi.string().required()
  }),
};

const getDeduction = {
  query: Joi.object().keys({
    page: Joi.number().required(),
    pageSize: Joi.number().required()
  }),
};

module.exports = {
  user,
  withdrawal,
  balance,
  createAndSendOtc,
  verifyOtc,
  getDeduction
};