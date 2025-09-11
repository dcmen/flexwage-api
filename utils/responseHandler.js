
const sendSuccess = function (res, data, successMsg = 'Success') {
    if (
        typeof successMsg == "object" &&
        successMsg.hasOwnProperty("statusCode") &&
        successMsg.hasOwnProperty("message")
    ) {
        return {
            type: "Success",
            statusCode: successMsg.statusCode,
            message: successMsg.message[language || "en"],
            info: data || {},
        };
    } else {
        return res.status(200).json(data)
    }
};

const sendError = function (res, data) {
    if(data?.code){
        return res.status(data.code).json(data) 
    }else{
        return res.status(500).json({message: 'Internal Server Error'}) 
    }
};

module.exports = {
    sendSuccess,
    sendError
}