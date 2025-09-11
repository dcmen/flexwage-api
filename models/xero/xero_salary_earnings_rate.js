var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var SchemaObject = new Schema({
    earnings_rate_id: {
      type: String
    },
    name: {
      type: String
    },
    //Xero
    earnings_type: {
      type: String
    },
    account_code: {
      type: Number
    },
    calculation_type: {
      type: String
    },
    //** calculation_type = ANNUALSALARY */
    annual_salary: {
      type: Number
    },
    number_of_units_per_week: {
      type: Number
    },
    //** calculation_type = ENTEREARNINGSRATE */
    rate_per_unit: {
      type: Number
    },
    normal_number_of_units: {
      type: Number
    },
    //Reckon
    payroll_payitem_id: {
      type: String
    },
    qty: {
      type: Number
    },
    rate: {
      type: Number
    },
    is_base_rate: {
      type: Boolean
    },
    rate_basis: {
      type: Number
    },
    system_user_id: {
      type: String
    }
});

module.exports = mongoose.model('Xero_Salary_Earnings_Rate', SchemaObject);
