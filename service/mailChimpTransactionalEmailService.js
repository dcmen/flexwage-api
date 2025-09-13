require('dotenv').config();
const mailchimp = require("@mailchimp/mailchimp_transactional")(process.env.MAILCHIMP_TRANSACTIONAL_API_KEY);

/**
 * Send email using MailChimp Transactional Email service.
 * @param {string} subject  - Subject of the email
 * @param {string} from_name - Name of the sender
 * @param from_email {string} - Email of the sender
 * @param {array} receivers - Array of receivers, each element of the array should follow this object blueprint {email: string, type: "to"}
 * @param {string} htmlContent - Content of the email
 * @return {void}
 */
const sendMailchimpTransactionalEmail = async (subject, from_name, from_email, receivers, htmlContent) => {
    const message = {
        from_name,
        from_email,
        subject,
        html: htmlContent,
        to: [
            ...receivers
        ]
    };
    try {
        const res = await mailchimp.messages.send({
            message
        });
        console.log(res);
    } catch (e) {
        console.log(e);
    }
}

module.exports = {sendMailchimpTransactionalEmail};