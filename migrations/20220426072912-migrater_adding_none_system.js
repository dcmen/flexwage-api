
const SystemModel = require("../models/system");

module.exports = {
  async up(db, client) {
    // TODO write your migration here.
    await db.collection('systems').insert({ system_name: "None", code: "NONE", code_number: "07"})
  },

  async down(db, client) {
    
  }
};
