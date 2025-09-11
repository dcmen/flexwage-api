var mongoose = require("mongoose");
var Schema = mongoose.Schema;

var BusinessUnitSchema = new Schema({
  name: {
    type: String
  },
  company_id: {
    type: Schema.Types.ObjectId
  },
  /*fee_type enum is used for Hudson company.
  * fee_type = COMPANY: The employee of business unit will use the company fee for their withdrawal
  * fee_type = FREE: The employee of business unit will make withdrawal in free fee
  */
  fee_type: {
    type: String,
    default: "COMPANY"
  },
  created_date: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model("Business_Unit", BusinessUnitSchema);
