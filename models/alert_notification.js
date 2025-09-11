var mongoose = require('mongoose');
var Schema = mongoose.Schema;

/*
Receiver objects: 
- Employer / employee : from = "COMPANY", sender_staff_id / receiver_staff_id, entity_name
- Admin / Employer : from = "SYSTEM", company_id, entity_name
- All users: from = "ADMIN"
*/ 

var AlertNotificationSchema = new Schema({
    sender_staff_id: {
      type: Schema.Types.ObjectId
    },
    receiver_staff_id : {
      type: Schema.Types.ObjectId
    },
    company_id : {
      type: Schema.Types.ObjectId
    },
    content : {
      type: String
    },
    entity_name : {
      type: String
    },
    //COMPANY / SYSTEM /  ADMIN
    from : {
      type: String
    },
    //XERO, DEPUTY, KEYPAY, ASTUTE
    system_code : {
      type: String
    },
    type: {
      type: String
    },
    type_name: {
      type: String
    },
    request_date:{
        type: String
    },
    reference_timsheet_id: {
      type: Schema.Types.ObjectId
    },
    reference_request_id: {
      type: Schema.Types.ObjectId
    },
    position_in_timesheetline: {
      type: Number
    },
    created_date: {
      type: Date,
      default: new Date()
    },
    is_marked: {
      type: Boolean,
      default: 0
    },
    is_deleted: {
      type: Boolean,
      default: 0
    }
});

module.exports = mongoose.model('Alert_Notification', AlertNotificationSchema);
