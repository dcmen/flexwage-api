var mongoose = require("mongoose");
var Schema = mongoose.Schema;

var PayslipSchema = new Schema({
  payslip_id: {
    type: String,
    required: true
  },
  company_id: {
    type: Schema.Types.ObjectId,
    required: true
  },
  system_employee_id: {
    type: String
  },
  total_hours: {
    type: Number,
    default: 0,
  },
  net_earning: {
    type: Number,
    default: 0,
  },
  gross_earnings: {
    type: Number,
    default: 0,
  },
  system_pay_run_id: {
    type: String
  },
  system_pay_schedule_id: {
    type: String
  },
  created_date: {
    type: Date,
    default: new Date(),
  },
  modified_at: {
    type: Date,
    default: new Date(),
  }
});

module.exports = mongoose.model("Payslip", PayslipSchema);
