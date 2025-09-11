var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var SettingSchema = new Schema({
    //Need to delete
    transaction_fee: {
        type: Number
    },
    //PERCENT / DOLLAR
    transaction_fee_type: {
        type: String,
        default: "PERCENT"
    },
    transaction_fee_value: {
        type: Number,
        default: 2.75
    },
    encryption_key : {
        type: String
    },
    created_date: {
        type: Date,
        default: new Date()
    }
});

module.exports = mongoose.model('Setting', SettingSchema);
