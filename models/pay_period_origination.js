var mongoose = require('mongoose');
var Schema = mongoose.Schema;
require("./pay_calculate");
require("./deduction");

var PayPeriodOriginationSchema = new Schema({
    company_id: {
        type: Schema.Types.ObjectId,
        required: true
    },
    pay_period_system_id: {
        type: String
    },
    name: {
        type: String
    },
    start_date: {
        type: Date
    },
    cycle_system_id: {
        type: String
    },
    cycle_id: {
        type: Schema.Types.ObjectId
    },
    status: {
        type: Boolean,
        default: false
    },
    created_date: {
        type: Date,
        default: Date.now
    },
    is_delete: {
        type: Boolean,
        default: false,
    },
    //0 (END_PAYRUN), 1 (ONE_DAY_BEFORE_END_PAYRUN), 2(TWO_DAYS_BEFORE_END_PAYRUN), 3 (THREE_DAYS_BEFORE_END_PAYRUN)
    schedule_sub_date:{
        type: Number
    },
    schedule_minute_time:{
        type: Number
    },
    frequency: {
        type: String
    }
});

module.exports = mongoose.model('Pay_Period_Origination', PayPeriodOriginationSchema);
