var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var DirectDebitHistorySchema = new Schema({
  account_number: {
    type: String,
    required: true
  },
  direct_debit_form_id: {
    type: Schema.Types.ObjectId,
    required: true
  },
  user_id: {
    type: Schema.Types.ObjectId,
    required: true
  },
  //PENDING/APPROVED/CANCELLED
  status: {
    type: String
  },
  created_date: {
    type: Date,
    default: new Date()
  }
});

module.exports = mongoose.model('Direct_Debit_Form_History', DirectDebitHistorySchema);
