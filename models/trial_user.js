const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const bcrypt = require('bcrypt-nodejs');

var UserSchema = new Schema({
    first_name: {
        type: String,
        required: true
    },
    last_name: {
        type: String,
        required: true
    },
    email: {
        type: String,
        required: true
    },
    company_name: {
        type: String,
        required: true
    },
    mobile_country_code:{
        type: String
    },
    mobile: {
        type: String
    },
    is_nominate: {
        type: Boolean,
        required: false
    },
    nominate_first_name: {
        type: String
    },
    nominate_last_name: {
        type: String
    },
    nominate_email: {
        type: String
    },
    nominate_mobile_country_code:{
        type: String,
        default: null
    },
    nominate_mobile: {
        type: String,
        default: null
    },
    dd_company_name: {
        type: String
    },
    bank_account_name: {
        type: String,
        default: null
    },
    bank_bsb: {
        type: String,
        default: null
    },
    bank_account_number: {
        type: String,
        default: null
    },
    fee_modal: {
        type: Number,
        default: 1
    },
    created_date: {
        type: Date,
        default: Date.now
    }
});
module.exports = mongoose.model('Trial_User', UserSchema);
