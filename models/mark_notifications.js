var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var MarkNotificationsSchema = new Schema({
    notification_id: {
      type: Schema.Types.ObjectId
    },
    user_id: {
        type: Schema.Types.ObjectId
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

module.exports = mongoose.model('Mark_Notifications', MarkNotificationsSchema);
