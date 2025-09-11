let { update, findOneData, findAndUpdate } = require('../utils/queriesHandler')
let CodeLoginSignUp = require('../models/code_login_signup')
const { sendSmtpEmail } = require('../controllers/userController')

let getCodeLoginSignupFunc = async (criteria, project, options) => {
  return findOneData(CodeLoginSignUp, criteria, project, options)
}

let updateCodeLoginSigupFunc = async (criteria, dataToUpdate) =>{
  let options = {new: true}
  return findAndUpdate(CodeLoginSignUp, criteria, {$set: dataToUpdate}, options)
}

let upsertCodeLoginSignupFunc = async (data) => {

  let forFreshSave = {
    // ...categoryObject,
    created_date: Date.now()
  };

  let forSearchAndSave = {
    ...data,
    updated_date: Date.now(),
  };

  let criteria = {
    email: data.email,
  };

  let setQuery = {
    $set: forSearchAndSave,
    $setOnInsert: forFreshSave
  };

  let options = {
    runValidators: true,
    lean: true,
    upsert: true
  };
  // console.log('+++++++', criteria, setQuery)

  let result = await update(CodeLoginSignUp, criteria, setQuery, options);
  return result
}

let sendMailOTPLoginFunc = async ({ toMail, name, subject, code }) => {
  console.log('+++++aa')
  var subject = "CashD OTP to Login";
  var body = `<tr>
  <td align="center" valign="top">
      <table align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
          style="max-width:600px; padding: 30px 50px 30px 50px;" width="100%">
          <tbody>
              <tr>
                  <td>
                    <p><strong>Dear ${name},</strong></p>
                    <p>Your CashD OTP Login code is:</p>
                    <p><strong>${code}</strong></p>
                    <p>If you did not request this code, it is possible that someone else is trying to access your CashD Account.
                      <strong>Please do not forward or give this code to anyone.</strong></p>
                    <p><strong>Regards.</strong></p>
                  </td>
                </tr>
            </tbody>
        </table>
    </td>
</tr>`;

  await sendSmtpEmail(toMail, subject, body);
}

module.exports = {
  getCodeLoginSignupFunc,
  upsertCodeLoginSignupFunc,
  updateCodeLoginSigupFunc,
  sendMailOTPLoginFunc
}