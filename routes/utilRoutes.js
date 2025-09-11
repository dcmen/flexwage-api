var express = require('express');
var router = express.Router();
var passport = require('passport');
require('../config/passport')(passport);

var userController = require("../controllers/userController");
let bsbController = require("../controllers/bsbController");

// Add Suburb, State, Country
router.post('/suburb', userController.addSuburb);
router.post('/state', userController.addState);
router.post('/country', userController.addCountry);
router.get('/countries', userController.getCountry);
router.get('/states', userController.getState);
router.get('/suburbs', userController.getSuburb);
router.delete('/states', userController.deleteState);
router.delete('/suburbs', userController.deleteSuburb);
router.post('/cities', userController.addCities);
router.get('/cities', userController.getCities);
router.delete('/cities', userController.deleteCities);

// Add Australian bsb
router.post("/bsb/australia", bsbController.addBSBInfo);
router.get("/bsb/australia", bsbController.getAustraliaBsb);

module.exports = router;