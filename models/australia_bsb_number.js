var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var AustraliaBsbNumberSchema = new Schema({
  bsb: {
    type: String,
    require: true,
    unique: true
  },
  fi_code: {
    type: String,
    require: true
  },
  bsb_name: {
    type: String
  },
  bsb_address: {
    type: String
  },
  suburb_town_city: {
    type: String
  },
  state: {
    type: String
  },
  postcode: {
    type: String
  },
  payment_systems: {
    type: String
  }
});

module.exports = mongoose.model('Australia_Bsb_Number', AustraliaBsbNumberSchema);
