const express = require('express');
const router = express.Router();

const loadFileController = require("../controllers/loadFilesController");
//Request private images
router.get('/images/:folder/:filename', loadFileController.loadPrivateFiles)
//Request private files(aba,csv...)
router.get('/files/:fileType/deductions/:companyId/:filename', loadFileController.loadPrivateFiles)

module.exports = router;