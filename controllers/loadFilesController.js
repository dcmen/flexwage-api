const path = require('path');
const config = require('../config/config');

exports.loadPrivateFiles = async (req, res, next) => {
    await sendPrivateFiles(req.url, res, next)
}

async function sendPrivateFiles(filePath, res, next){
    var options = {
        root: path.resolve("./", config.PRIVATE_SHARED_FILES_URL)
    };
    await res.sendFile(filePath, options, function (err) {
        if (err) {
            next(err);
        }
    });
}
