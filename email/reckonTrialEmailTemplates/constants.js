require('dotenv').config();
const STEP8_RECKON_TRIAL_EMAIL_SUBJECT = "Information about CashD for your employees";
const EMAIL_SUBJECT_SENT_TO_NOTIFY_CASHD_ABOUT_NEW_REGISTRATION = "A New Reckon Employer Has Registered";
const NOMINATED_EMAIL_SUBJECT = "CashD Reckon Trial";
const CURRENT_ENV = process.env.TYPE.toLowerCase();
const API_URL = `https://${CURRENT_ENV === "prod" ? '' : CURRENT_ENV + '.'}api.cashd.com.au`;
const WEB_URL = `https://${CURRENT_ENV === "prod" ? '' : CURRENT_ENV + '.'}web.cashd.com.au`;
module.exports = {NOMINATED_EMAIL_SUBJECT, STEP8_RECKON_TRIAL_EMAIL_SUBJECT, EMAIL_SUBJECT_SENT_TO_NOTIFY_CASHD_ABOUT_NEW_REGISTRATION, API_URL, WEB_URL};