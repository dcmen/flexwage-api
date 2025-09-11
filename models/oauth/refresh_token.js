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
    client_id: {
        type: Schema.Types.ObjectId
    },
    staff_id: {
        type: Schema.Types.ObjectId
    },
    updated_at: {
        type: Date,
        default: new Date()
    }
});

module.exports = mongoose.model('Refresh_Token', RefreshTokenSchema);
