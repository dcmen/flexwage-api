var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var BillerSchema = new Schema({
  id: {
    type: Schema.Types.ObjectId
  },
  staff_id: {
    type: Schema.Types.ObjectId,
    require: true
  },
  biller_name: {
    type: String,
    required: true
  },
  biller_code: {
    type: String,
    required: true
  },
  biller_reference_code: {
    type: String,
    required: true
  },
  is_variable_crn: {
    type: Boolean
  },
  created_date: {
    type: Date,
    default:  Date.now
  }
});

module.exports = mongoose.model('Biller', BillerSchema);
