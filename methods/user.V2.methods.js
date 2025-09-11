let { findOneData, saveData, update } = require('../utils/queriesHandler')
let User = require('../models/user')
const { sendSmtpEmail } = require('../controllers/userController')

let getUserFunc = async (criteria, project, options) => {
    return findOneData(User, criteria, project, options)
}
let createUserFunc = async (dataToSave, options) => {
    return saveData(User, dataToSave, options)
}

module.exports = {
    getUserFunc,
    createUserFunc
}