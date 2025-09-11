var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var DirectDebitSchema = new Schema({
  company_name: {
    type: String,
    required: true
  },
  bank_account_name: {
    type: String,
    required: true
  },
  bsb: {
    type: String,
    required: true
  },
  account_number: {
    type: String,
    required: true
  },
  authorized: {
    type: Boolean
  },
  created_date: {
    type: Date,
    default: new Date()
  },
  update_date: {
    type: Date,
    default: new Date()
  },
  // APPROVED/ PENDING / CANCELLED
  status: {
    type: String,
    default: "PENDING"
  },
  is_cashD_cancel: {
    type: Boolean,
    default: false
  },
  bank_id:{
    type: Schema.Types.ObjectId
  },
  bank_name: {
    type: String
  }
});

module.exports = mongoose.model('Direct_Debit_Form', DirectDebitSchema);
