var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var XeroPayrollCalendarObject = new Schema({
    company_id: {
      type: Schema.Types.ObjectId,
      required: true
    },
    PayrollCalendarID: {
      type: String
    },  
    Name: {
      type: String
    },
    //WEEKLY, FORTNIGHTLY(2 weeks), FOURWEEKLY, MONTHLY, TWICEMONTHLY
    CalendarType: {
      type: String
    },
    StartDateTimestamp: {
      type: Number
    },
    //0 (END_PAYRUN), 1 (ONE_DAY_BEFORE_END_PAYRUN), 2(TWO_DAYS_BEFORE_END_PAYRUN), 3 (THREE_DAYS_BEFORE_END_PAYRUN)
    schedule_sub_date:{
      type: Number
    },
    schedule_minute_time:{
      type: Number
    },
    created_date: {
      type: Date,
      default: new Date()
    }
});

module.exports = mongoose.model('Xero_Pay_Calendar', XeroPayrollCalendarObject);
