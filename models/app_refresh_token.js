var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var RefreshTokenSchema = new Schema({
    value: {
        type: String,
        required: true
    },
    last_value: {
        type: String
    },
    user_id: {
        type: Schema.Types.ObjectId
    },
    device_id: {
        type: String,
        required: true
    },
    updated_at: {
        type: Date,
        default: new Date()
    }
});

module.exports = mongoose.model('App_Refresh_Token', RefreshTokenSchema);
