const {WEB_URL} = require("./constants");

const header = "<head>\n" +
    "    <meta charset=\"utf-8\">\n" +
    "    <meta http-equiv=\"content-type\" content=\"text/html\">\n" +
    "    <title></title>\n" +
    "    <meta name=\"description\" content=\"\">\n" +
    "    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n" +
    "    <style>\n" +
    "        @media all {\n" +
    "            .ExternalClass {\n" +
    "                width: 100%;\n" +
    "            }\n" +
    "\n" +
    "            .ExternalClass,\n" +
    "            .ExternalClass p,\n" +
    "            .ExternalClass span,\n" +
    "            .ExternalClass font,\n" +
    "            .ExternalClass td,\n" +
    "            .ExternalClass div {\n" +
    "                line-height: 100%;\n" +
    "            }\n" +
    "\n" +
    "            .btn-primary table td:hover {\n" +
    "                background-color: #2e92f7 !important;\n" +
    "            }\n" +
    "\n" +
    "            .btn-primary a:hover {\n" +
    "                background-color: #2e92f7 !important;\n" +
    "                border-color: #2e92f7 !important;\n" +
    "            }\n" +
    "\n" +
    "            .btn-danger table td:hover {\n" +
    "                background-color: #a80000 !important;\n" +
    "            }\n" +
    "\n" +
    "            .btn-danger a:hover {\n" +
    "                background-color: #a80000 !important;\n" +
    "                border-color: #a80000 !important;\n" +
    "            }\n" +
    "        }\n" +
    "    </style>\n" +
    "</head>\n";

const emailBodyBuilder = (fullName, companyName, isNominated)=> {


    return `<div style="background-color:#eeeeee;margin:0!important;padding:0!important">
    <table align="center" border="0" cellpadding="0" cellspacing="0" width="700px"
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
                    <!-- end header -->


                    <tr style="margin-top: 10px;">
                        <td align="center" valign="top">
                            <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF"
                                   cellspacing="0"
                                   style="max-width: 600px; padding: 0px 20px 40px 20px;" width="100%">
                                <tbody>
                                <tr>
                                    <td style="padding-left: 20px; padding-right: 20px; ">
                                        <br>
                                        <p style="color: #0f2551">Dear <strong
                                                style="color:#000; ">${fullName}</strong></p>
                                        <p style="line-height: 1.5;color: #0f2551;">
                                            Thank you for completing the registration process - we are excited to have
                                            you on board.
                                        </p>
                                        <p><strong style="color: #0f2551">Next steps:</strong></p>
                                        <p style="line-height: 1.5;color: #0f2551;">
                                            Through experience, we have come to learn that the take-up rate is higher
                                            when an introduction
                                            is made through you, their employer as this adds reassurance and validity to
                                            the trial.
                                        </p>
                                        <p style="line-height: 1.5;color: #0f2551;">
                                            We were hoping you could forward (or copy and paste) the below email to ${isNominated ? `<strong style="color:#000; ">${companyName}</strong>` : "your"}
                                            employees
                                            to provide context to the upcoming emails they will be receiving from us.
                                        </p>
                                        <p style="margin-top: 30px; line-height: 1;color: #0f2551;">
                                            Many thanks
                                        </p>
                                        <p style="line-height: 0.5; padding-bottom: 20px; border-bottom: 1px solid black">

                                            <strong style="color: #0f2551;">The Reckon and CashD Teams
                                            </strong>
                                        </p>

                                        <p style="line-height: 1.5; margin-top: 20px; margin-bottom: 20px; color: #2978d5">
                                            <strong> We are pleased to announce a new employee benefit and invite you to
                                                participate</strong>

                                        </p>

                                        <p style="line-height: 1.5; margin-bottom: 20px; color: #58595b;">
                                            Our company has agreed to trial a new benefit brought to you by Reckon and
                                            CashD, which offers you
                                            flexibility in accessing a portion of your pay each day, prior to pay day.
                                        </p>

                                        <p style="line-height: 1.5; margin-bottom: 20px; color: #58595b;">
                                            CashD is an on-demand pay solution that allows you to gain access to your
                                            accrued pay at any time
                                            during the pay cycle. CashD is not lending you money, it simply pays your
                                            your wage early.
                                            As this is not a loan, you will not have to pay it back and there is no
                                            interest. Money paid
                                            to you on-demand is simply deducted from your pay which will be reflected on
                                            your pay slip.

                                            <img style="float:right;" width="200px" height="325px"
                                                 src="${WEB_URL}/images/smaller-Email-Influencer.png" alt=""/>

                                        <p><strong style=" color: #2978d5">Key features and benefits include:</strong>
                                        </p>

                                        <p style="color: #58595b;"><strong style=" color: #2978d5">- 24/7 instant
                                            deposits.</strong> You can withdraw your pay
                                            instantly, at any time
                                            during the pay cycle, giving you flexibility and control over your money.
                                        </p>
                                        <p style="color: #58595b;"><strong style=" color: #2978d5">- No lock-in
                                            contracts, credit checks or hidden costs. </strong> You
                                            will be charged
                                            a nominal fee each time you withdraw money from your pay.</p>
                                        <p style="color: #58595b;"><strong style=" color: #2978d5">- Secure. </strong>
                                            All employer and employee data is encrypted and
                                            hosted in the
                                            cloud to provide the highest level of security.</p>

                                    </td>
                                </tr>
                                <tr>
                                    <td style=" padding-top:10px;padding-left: 20px; padding-right: 20px; ">
                                        <p style="line-height: 1.5; color: #58595b;">Over the next few days you will be
                                            receiving emails
                                            from CashD,
                                            to guide you through the onboarding process. </p>

                                        <p style="line-height: 1.5; color: #58595b;">Usage of the CashD App is optional
                                            and voluntary.
                                            We hope you enjoy this exciting benefit offering. </p>

                                        <p style="line-height: 1.5; color: #58595b;">Feel free to contact the CashD
                                            support Team at
                                            <span style="color: #4aa1fa;">support@cashd.com.au</span> if you need help.
                                        </p>


                                    </td>
                                </tr>
                                </tbody>
                            </table>
                        </td>
                    </tr>
`;
};

const footer = `
<!-- footer -->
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
                                                         style="font-family: 'Lato',Helvetica,sans-serif;display:block;font-size:9px;line-height:22px;color:#ffffff; margin-bottom: 10px"
                                                         class="CToWUd">
                                                    <strong style="color: #6b6b6b; font-size: 12px">support@CashD.com.au</strong>
                                                </a></td>
                                                <td id="td-2" width="200px" align="center" valign="top"><a
                                                        href="https://cashd.com.au"
                                                        style="text-decoration:none"
                                                        target="_blank">
                                                    <img alt="Blog" border="0"
                                                         height="45" width="45"
                                                         src="${WEB_URL}/images/icon-web.png"
                                                         style="font-family: 'Lato',Helvetica,sans-serif;display:block;font-size:9px;line-height:22px;color:#ffffff; margin-bottom: 10px"
                                                         class="CToWUd">
                                                    <strong style="color: #6b6b6b; font-size: 12px">CashD.com.au</strong>

                                                </a></td>
                                                <td id="td-3" width="200px" align="center" valign="top"><a
                                                        href="https://www.linkedin.com/company/cashd"
                                                        style="text-decoration:none"
                                                        target="_blank">
                                                    <img alt="LinkedIn"
                                                         border="0" height="45"
                                                         width="45"
                                                         src="${WEB_URL}/images/linkedin-icon-for-website-7.png"
                                                         style="font-family: 'Lato',Helvetica,sans-serif;display:block;font-size:9px;line-height:22px;color:#ffffff; margin-bottom: 10px"
                                                         class="CToWUd">
                                                    <strong style="color: #6b6b6b; font-size: 12px">LinkedIn</strong>

                                                </a></td>
                                            </tr>
                                        </table>
                                    </td>
                                </tr>
                                <tr>
                                    <td align="center"
                                        style="font-family: 'Lato',Helvetica,sans-serif;font-size:13px;line-height:22px;color:#444444; padding-bottom: 10px;">
                                        Copyright © CashD 2021. All Rights Reserved
                                    </td>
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

`;

const step8EmailTemplateBuilder = (fullName, companyName, isNominated)=>{
    return "<html>\n" + header + "<body>" + emailBodyBuilder(fullName, companyName, isNominated) + "</body>" +  footer + "</html>";
}

module.exports = {step8EmailTemplateBuilder};