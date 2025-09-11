var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var PaymentSystemSchema = new Schema({
    id: {
        type: Schema.Types.ObjectId
    },
    name: {
        type: String
    },
    code: {
        type: String
    },
    created_date: {
        type: Date,
        default: new Date()
    }
});
module.exports = mongoose.model('Payment_System', PaymentSystemSchema);
