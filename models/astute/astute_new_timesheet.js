var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var SchemaObject = new Schema({
  company_id:{
    type: Schema.Types.ObjectId,
    required: true
  },
  timesheetId: {
      type: String
  },
  employeeId:{
    type: String
  },
  date: {
    type: Date
  },
  startTime: {
      type: Date
  },
  endTime: {
      type: Date
  },
  workedHours: {
    type: Number
  },
  breakHours: {
    type: Number
  },
  status: {
    type: String
  },
  CashDStatus: {
    type: Number,
    default: 0
  },
  parentTimesheetId: {
      type: String
  },
  parentStartDate: {
      type: String
  },
  parentEndDate: {
      type: String
  }
});

module.exports = mongoose.model('Astute_New_Timesheet', SchemaObject);

