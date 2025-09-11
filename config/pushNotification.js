var User = require('../models/user');

var admin = require("firebase-admin");
const JSON = require('circular-json');

var serviceAccount = require("../cashd-324d3-firebase-adminsdk-8yrv5-360490b749.json");

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  databaseURL: "<your database URL here>"
});
async function sendNotifications(arrayAndroidTokens = new Array(), arrayIOSTokens = new Array(), title, body, systemCode, senderName, type, requestDate, referenceTimsheetId, referenceRequestId, employeeList = []){
        var options = {
                priority: "high",
                timeToLive: 60 * 60 *24
        };        
        if(arrayAndroidTokens.length > 0){
                var payload = {
                        data: {
                            systemCode: systemCode,
                            senderName: senderName,
                            type: type,
                            content: body,
                            requestDate: requestDate,
                            timsheetReferenceId : referenceTimsheetId,
                            requestReferenceId: referenceRequestId,
                            employeeList: JSON.stringify(employeeList)
                        }
                };
                await admin.messaging().sendToDevice(arrayAndroidTokens, payload, options)
                .then(function(response) {
                        console.log("Successfully sent message:", response);
                })
                .catch(function(error) {
                        console.log("Error sending message:", error);
                });
        }
        if(arrayIOSTokens.length > 0){
                var payload = {
                        notification: {
                            title: title,
                            body: body
                        },
                        data: {
                            systemCode: systemCode,
                            senderName: senderName,
                            type: type,
                            content: body,
                            requestDate: requestDate,
                            timsheetReferenceId : referenceTimsheetId,
                            requestReferenceId: referenceRequestId,
                            employeeList: JSON.stringify(employeeList)
                        }
                };
                await admin.messaging().sendToDevice(arrayIOSTokens, payload, options)
                .then(function(response) {
                        console.log("Successfully sent message:", response);
                })
                .catch(function(error) {
                        console.log("Error sending message:", error);
                });
        }
        
}

module.exports.sendNotifications = sendNotifications;
