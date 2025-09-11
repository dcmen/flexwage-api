var mongoose = require("mongoose");
var Schema = mongoose.Schema;

var CitySchema = new Schema({
  name: {
    type: String,
    default: null,
  },
  state_id: {
    type: Number,
    default: 0,
  },
  state_code: {
    type: String,
    default: null,
  },
  country_id: {
    type: Number,
    default: 0,
  },
  country_code: {
    type: String,
    default: null,
  },
  latitude: {
    type: String,
    default: null,
  },
  longitude: {
    type: String,
    default: null,
  }
});

module.exports = mongoose.model("City", CitySchema);
