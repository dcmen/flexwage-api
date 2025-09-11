const Joi = require('joi');

const SIGNUP_PAYLOAD = Joi.object().keys({
  email: Joi.string().email().trim().required(),
  first_name: Joi.string().trim().required(),
  last_name: Joi.string().trim().required(),
})

const LOGIN_PAYLOAD = Joi.object().keys({
  email: Joi.string().email().trim().required()
})

const OTP_VERIFICATION_PAYLOAD = Joi.object().keys({
  email: Joi.string().email().trim().required(),
  OTP: Joi.number().required()
})

let validateFunc = async (schema, data)=>{
  let result = schema.validate(data)
  if(result?.error?.details[0]?.message){
    return result?.error?.details[0]
  }
}

module.exports = {
  SIGNUP_PAYLOAD,
  LOGIN_PAYLOAD,
  OTP_VERIFICATION_PAYLOAD,
  validateFunc
};