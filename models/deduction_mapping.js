var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var DeductionMappingSchema = new Schema({

    mapping_no: {
      type: Number
    },
    reference_code: {
      type: String
    },
    staff_id: {
      type: Schema.Types.ObjectId
    },
    pay_period_id: {
      type: Schema.Types.ObjectId
    },
    pay_deduction_ids: {
      type : [Schema.Types.ObjectId],
      default: []
    },
    is_synced: {
      type: Boolean,
      default: false
    },
    created_date: {
      type: Date,
      default: new Date()
    }

});

module.exports = mongoose.model('Deduction_Mapping', DeductionMappingSchema);
