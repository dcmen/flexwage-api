var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var RateSchema = new Schema({
    first_name: {
        type: String
    },
    last_name: {
        type: String
    },
    staff_id: {
        type: Schema.Types.ObjectId
    },
    rate: {
        type: Number,
        default: 0
    },
    comment: {
        type: String,
    },
    created_date: {
        type: Date,
        default: new Date()
    }
});

module.exports = mongoose.model('rate', RateSchema);
