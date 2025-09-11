const {WEB_URL} = require("./constants");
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
      
        .btn-primary table td:hover {
          background-color: #2e92f7 !important;
        }
      
        .btn-primary a:hover {
          background-color: #2e92f7 !important;
          border-color: #2e92f7 !important;
        }

        .btn-danger table td:hover {
          background-color: #a80000 !important;
        }
  
        .btn-danger a:hover {
          background-color: #a80000 !important;
          border-color: #a80000 !important;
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
                              <img src="${WEB_URL}/images/header.png">
                            </td>
                          </tr>
                          <!-- end header -->`;

const nominatedEmailBodyBuilder = (id, fullName, fullNameOwner, Company, url, feeModal) => `<tr>
    <td align="center" valign="top">
      <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
        style="max-width: 600px; padding: 0px 20px 40px 20px;" width="100%">
        <tbody>
          <tr>
            <td>
<!--            TODO: replace hardcoded image to email-->
              <p><img width="250" src="https://i.ibb.co/CKsBLYJ/Recokn-One250.png" style="object-fit: contain; text-align: right;"
                  alt="image2"></p>
            </td>
          </tr>
          <tr>
            <td style="padding-left: 20px; padding-right: 20px;">
              <p>Dear <strong style="color:#000000;">${fullName}</strong></p>
              <p style="line-height: 1.5;">You have been requested by <strong style="color:#000000;">${fullNameOwner}</strong> of <strong style="color:#000000;">${Company}</strong> to continue the
                onboarding process of the CashD/Reckon trial on their behalf.</p>
              <p style="line-height: 1.5;">
                Reckon has partnered with CashD to provide an on-demand pay solution that allows
                employees to gain access to their accrued pay at any time during the pay cycle - at no
                cost to the business! Employees are empowered to choose how and when they get paid, giving
                them more flexibility and control over their wages.
              </p>
              <p><strong>Key features and benefits include:</strong></p>
              <p style="line-height: 1.5;">
                <strong>- 24/7 instant deposits.</strong> Allow employees to withdraw their pay instantly,
                at any time during the pay cycle.
              </p>
              <p style="line-height: 1.5;">
                <strong>- No lock-in contracts, credit checks or hidden costs.</strong> There are no
                lock-in contracts, credit checks or hidden costs for the business or their employees. Employees will simply be charged a ${feeModal} fixed fee each time they withdraw money from their pay.
              </p>
              <p style="line-height: 1.5;">
                <strong>- Secure</strong>. All employer and employee data is encrypted and hosted in the
                cloud to provide the highest level of security, just like your own bank would use.
              </p>
              <p style="margin-top: 30px; line-height: 1.5;">
                Please login to Reckon within the CashD platform and select the
                <strong style="color:#000000;">${Company}</strong> Reckon book to complete the process.
              </p>
              <table role="presentation" border="0" cellpadding="0" cellspacing="0"
                class="btn btn-danger" style="box-sizing: border-box; min-width: 100%; width: 100%; margin-top: 70px; margin-bottom: 70px;"
                width="100%">
                <tbody>
                  <tr>
                    <td align="center">
                      <table role="presentation" border="0" cellpadding="0" cellspacing="0"
                        style="min-width: auto; width: auto;">
                        <tbody>
                          <tr>
                            <td bgcolor="#ff0505"
                              style="text-align: center; background-color: #ff0505; border-radius: 25px;"
                              align="center"> <a href="${url}/reckon/cashd-onboarding/${id}"
                                style="border: solid 1px #ff0505; border-radius: 25px; box-sizing: border-box; cursor: pointer; font-size: 14px; font-weight: bold; margin: 0; padding: 12px 30px; text-transform: capitalize; background-color: #ff0505; border-color: #ff0505; display: inline-block; text-decoration: none; color: #ffffff;"
                                target="_blank">Login to Reckon</a> </td>
                          </tr>
                        </tbody>
                      </table>
                    </td>
                  </tr>
                </tbody>
              </table>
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
                              src="${WEB_URL}/images/icon-mail-black.png"
                              style="font-family: 'Lato',Helvetica,sans-serif;display:block;font-size:9px;line-height:22px;color:#ffffff;"
                              class="CToWUd">
                      </a></td>
                      <td id="td-2" width="200px" align="center" valign="top"><a
                              href="https://cashd.com.au"
                              style="text-decoration:none"
                              target="_blank">
                              <img alt="Blog" border="0"
                                  height="45" width="45"
                                  src="${WEB_URL}/images/icon-web.png"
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
                                  src="${WEB_URL}/images/linkedin-icon-for-website-7.png"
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

const nominatedEmailTemplate = (id, fullName, fullNameOwner, Company, url, feeModal)=>{
    return  header + nominatedEmailBodyBuilder(id, fullName, fullNameOwner, Company, url, feeModal) + footer;
}
module.exports = {nominatedEmailTemplate}