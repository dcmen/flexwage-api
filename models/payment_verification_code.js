var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var ObjectSchema = new Schema({
    payment_verification_code: {
        type: String,
        required: true
    },
    user_id: {
        type: Schema.Types.ObjectId,
        required: true
    },
    staff_id: {
        type: Schema.Types.ObjectId,
        required: true
    },
    expire_time: {
        type: Date
    },
    is_validated: {
        type: Boolean,
        default: false
    },
    created_date: {
        type: Date,
        default: new Date()
    }
});
module.exports = mongoose.model('Payment_Verification_Code', ObjectSchema);
