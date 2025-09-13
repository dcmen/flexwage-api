require('dotenv').config();
const getConnectionString = (dbURL) => {
  // return 'mongodb://localhost:27017/cashd'
    return "mongodb+srv://" + process.env.EC2_DB_USER_NAME + ":" + process.env.EC2_DB_PASSWORD + "@" + dbURL + "?retryWrites=true&w=majority";
}
module.exports = {
    'DB_URL': process.env.DB_URL,
    'SENDGRID_APIKEY': process.env.SENDGRID_APIKEY,
    'MAILCHIMP_FROM_EMAIL': process.env.MAILCHIMP_FROM_EMAIL,
    'MONOOVA_API_KEY_TEST': process.env.MONOOVA_API_KEY_TEST,
    'MONOOVA_API_DOMAIN_TEST': process.env.MONOOVA_API_DOMAIN_TEST,
    'MONOOVA_API_KEY_LIVE': process.env.MONOOVA_API_KEY_LIVE,
    'MONOOVA_API_DOMAIN_LIVE': process.env.MONOOVA_API_DOMAIN_LIVE,
    'SMTP_CLIENT_ID': process.env.SMTP_CLIENT_ID,
    'SMTP_CLIENT_SECRET': process.env.SMTP_CLIENT_SECRET,
    'SMTP_EMAIL_SENDER': process.env.SMTP_EMAIL_SENDER,
    'SMTP_EMAIL_SENDER_ALIAS': process.env.SMTP_EMAIL_SENDER_ALIAS,
    'SMTP_REFRESH_TOKEN': process.env.SMTP_REFRESH_TOKEN,
    'SMTP_REDIRECT_URL': process.env.SMTP_REDIRECT_URL,
    'TWILIO_SID': process.env.TWILIO_SID,
    'TWILIO_AUTH_TOKEN': process.env.TWILIO_AUTH_TOKEN,
    'TWILIO_PHONE_NUMBER': process.env.TWILIO_PHONE_NUMBER,
    'CRYPTO_SECRET_KEY': process.env.CRYPTO_SECRET_KEY,
    "JWT_SECRET_KEY": process.env.JWT_SECRET_KEY,
    "JWT_REFRESH_SECRET_KEY": process.env.JWT_REFRESH_SECRET_KEY,
    "PORT": process.env.PORT,
    "PRIVATE_SHARED_FILES_URL" : '../private_shared_files',
    "PUBLIC_SHARED_FILES_URL" : '../public_shared_files',
    "CONFIG_FILE_NAME" : '/config.json'
};
