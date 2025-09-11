let australiaBsbNumberModel = require('../models/australia_bsb_number'); 

exports.addBSBInfo = async (req, res) => {
  if (!req.body.australia_bsb) {
    return res.status(412).json({success: false, result: null, message: 'The field "australia_bsb" is required.', code: 400, errorCode: "REQUIRE_AUSTRALIA_BSB"});
  }
  const bsbArray = [];
  const {australia_bsb} = req.body; 
  for (let index = 0; index < australia_bsb.length; index++) {
    const element = australia_bsb[index];
    const bsb = await australiaBsbNumberModel.findOne({bsb: element.bsb});
    if (!bsb) {
      const bsbEntity = {
        bsb: element.bsb,
        fi_code: element.fi_code,
        bsb_name: element.bsb_name,
        bsb_address: element.bsb_address,
        suburb_town_city: element.suburb_town_city,
        state: element.state,
        postcode: element.postcode,
        payment_systems: element.payment_systems
      };
      bsbArray.push(bsbEntity);
    }
  }
  australiaBsbNumberModel.collection.insert(bsbArray, function (err, docs) {
    if (err){ 
      console.error(err);
    } else {
      console.log("Multiple documents inserted to Collection");
    }
  });
  return res.json({success: true, result: null, message: "Add Australia BSB number successfully."});
}

exports.getAustraliaBsb = async (req, res) => {
  let listBsb;
  if (!req.query.bsb) {
    listBsb = await australiaBsbNumberModel.find();
  } else {
    listBsb = await australiaBsbNumberModel.find({bsb: req.query.bsb});
  }
  return res.json({success: true, result: listBsb, message: "Get Australia BSB number successfully."});
}