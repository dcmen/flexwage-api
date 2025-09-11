var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var CompanyBandSchema = new Schema({
    company_id: {
        type: Schema.Types.ObjectId,
        require: true
    },
    system_brand_id: {
        type: String
    },
    brand_name: {
        type: String
    },
    code: {
        type: String
    },
    address: {
        type: String
    },
    created_date: {
        type: Date,
        default: new Date()
    }
});

module.exports = mongoose.model('Company_Brand', CompanyBandSchema);
