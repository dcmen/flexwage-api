var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var CodeLoginSignUpSchema = new Schema({
  code: {
    type: Number
  },
  // user_id: {
  //   type: Schema.Types.ObjectId, ref: 'User'
  // },
  codeVerified: {
    type: Boolean,
    default: false
  },
  email: {
    type: String
  },
  created_date: {
    type: Date,
    default: new Date()
  },
  updated_date: {
    type: Date,
    default: new Date()
  }
});

module.exports = mongoose.model('Code_Login_Signup', CodeLoginSignUpSchema );
