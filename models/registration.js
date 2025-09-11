var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var RegistrationSchema = new Schema({
    first_name: {
        type: String
    },
    last_name: {
        type: String
    },
    email: {
        type: String,
        required: true
    },
    phone: {
        type: String
    },
    registration_code: {
        type: String,
        required: true
    },
    created_date: {
        type: Date,
        default: new Date()
    }
});

module.exports = mongoose.model('registration', RegistrationSchema);
