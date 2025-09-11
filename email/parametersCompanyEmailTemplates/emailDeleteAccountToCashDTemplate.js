const emailDeleteAccountToCashDTemplateBuilder = (userEmail, userName, userPhone, employerName) =>{ 
    return  `<tr>
                    <td align="center" valign="top">
                        <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
                            style="max-width: 600px; padding: 20px 50px 30px 50px;" width="100%">
                            <tbody>
                                <tr>
                                    <td>
                                        <p>The Account Information: </p>
                                        <p>User Email: <strong>${userEmail && userEmail !== "" ? userEmail : "N/A"}</strong></p>
                                        <p>User Name: <strong>${userName && userName !== "" ? userName : "N/A"}</strong></p>
                                        <p>User Phone: <strong>${userPhone && userPhone !== "" ? userPhone : "N/A"}</strong></p>
                                        <p>Employer Name: <strong>${employerName && employerName !== "" ? employerName : "N/A"}</strong></p>
                                        <hr>
                                        <p>Thank you,</p>
                                        <p><strong>The CashD Team.</strong></p>
                                    </td>
                            </tr>
                        </tbody>
                    </table>
                </td>
                </tr>`;

}
module.exports = { emailDeleteAccountToCashDTemplateBuilder }

