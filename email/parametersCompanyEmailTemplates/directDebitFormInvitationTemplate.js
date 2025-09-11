const {API_URL} = require("../reckonTrialEmailTemplates/constants");
const header = `<!doctype html>
  <html>
    <head>	
      <meta charset="utf-8">	
      <meta http-equiv="content-type" content="text/html">	
      <title></title>	
      <meta name="description" content="">	
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>
      @media all {
        .ExternalClass {
          width: 100%;
        }
      
        .ExternalClass,
        .ExternalClass p,
        .ExternalClass span,
        .ExternalClass font,
        .ExternalClass td,
        .ExternalClass div {
          line-height: 100%;
        }

        a:hover {
          text-decoration: underline;
        }
      }
      </style>
    </head>
    <body>
  <div style="background-color:#eeeeee;margin:0!important;padding:0!important">
  <table align="center" border="0" cellpadding="0" cellspacing="0" width="600px"
      style="font-family: 'Lato',Helvetica,sans-serif; font-size: 15px;">
      <tbody>
          <tr>
              <td align="center" valign="top">
                  <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%"
                      style="max-width:600px">
                      <tbody>
                          <!-- header -->
                          <tr bgcolor="#fff">
                            <td align="center" valign="top" style="height: 107px;">
                              <img src="${API_URL}/images/header.png">
                            </td>
                          </tr>
                          <!-- end header -->`;

const nominatedEmailBodyBuilder = (fullName, url, code) => `<tr>
    <td align="center" valign="top">
      <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
        style="max-width: 600px; padding: 0px 20px 40px 20px;" width="100%">
        <tbody>
          <tr>
            <td>
              <!--TODO: replace hardcoded image to email-->
              <p><img width="250" src="https://i.ibb.co/CKsBLYJ/Recokn-One250.png" style="object-fit: contain; text-align: right;"
                  alt="image2"></p>
            </td>
          </tr>
          <tr>
            <td style="padding-left: 20px; padding-right: 20px;">
              <p>Dear <b>${fullName}</b></p>
              <p style="margin-top: 40px; text-align: justify;">In order to complete your registration with CashD, you will need to complete a direct debit authority to 
              ensure the funds that have been withdrawn during the pay cycle, are paid back to CashD.</p>
              <p style="margin-top: 20px;"><a href="${url}${code}" target="_blank" style="color: #006dca;"><u>Click on this link to complete this banking setup.</u></a></p>
              <p style="margin-top: 20px; text-align: justify;">Please note that your account will only be debited by the amount that has been drawn by your employees via the CashD application. 
              This is the amount that will be deducted from the employees pay slips in Reckon, and will be processed at the end of each pay cycle.</p>
              <p style="margin-top: 40px;">Thank you</p>
              <p>The CashD team</p>
            </td>
          </tr>
        </tbody>
      </table>
    </td>
  </tr>`;

const footer = `<!-- footer -->
  <!--[if mso]>
  <style type="text/css">
    #td-2 {
      padding-left: 100px;
      padding-right: 100px;
    }
  </style>          
<![endif]-->
  <tr>
  <td width="600px" bgcolor="#E4E4ED" style="padding: 30px 15px">
      <table align="center" border="0" cellpadding="0" bgcolor="#E4E4ED" cellspacing="0"
      style="max-width:570px" width="570px">
      <tr>
          <td style="padding-bottom: 30px;">
              <table align="center" width="570px">
                  <tr>
                      <td id="td-1" width="200px" align="center" valign="top"><a
                          href="mailto:support@CashD.com.au"
                          style="text-decoration:none"
                          target="_blank">
                          <img alt="Twitter"
                              border="0" height="45"
                              width="45"
                              src="${API_URL}/images/icon-mail-black.png"
                              style="font-family: 'Lato',Helvetica,sans-serif;display:block;font-size:9px;line-height:22px;color:#ffffff;"
                              class="CToWUd">
                      </a></td>
                      <td id="td-2" width="200px" align="center" valign="top"><a
                              href="https://cashd.com.au"
                              style="text-decoration:none"
                              target="_blank">
                              <img alt="Blog" border="0"
                                  height="45" width="45"
                                  src="${API_URL}/images/icon-web.png"
                                  style="font-family: 'Lato',Helvetica,sans-serif;display:block;font-size:9px;line-height:22px;color:#ffffff;"
                                  class="CToWUd">
                          </a></td>
                      <td id="td-3" width="200px" align="center" valign="top"><a
                              href="https://www.linkedin.com/company/cashd"
                              style="text-decoration:none"
                              target="_blank">
                              <img alt="LinkedIn"
                                  border="0" height="45"
                                  width="45"
                                  src="${API_URL}/images/linkedin-icon-for-website-7.png"
                                  style="font-family: 'Lato',Helvetica,sans-serif;display:block;font-size:9px;line-height:22px;color:#ffffff;"
                                  class="CToWUd">
                          </a></td>
                  </tr>
              </table>
          </td>
      </tr>
      <tr>
          <td align="center"
              style="font-family: 'Lato',Helvetica,sans-serif;font-size:13px;line-height:22px;color:#444444; padding-bottom: 10px;">
              Copyright © CashD 2021. All Rights Reserved</td>
      </tr>
      </table>
  </td>
</tr>
    <!-- end footer -->
    </tbody>
    </table>
    </td>
    </tr>
    </tbody>
    </table>
    </div>
    </body>
    </html>`;

const directDebitFormInvitationTemplate = (fullName, url, code)=>{
    return  header + nominatedEmailBodyBuilder(fullName, url, code) + footer;
}
module.exports = {directDebitFormInvitationTemplate}