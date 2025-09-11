const emailToCashDReckonTrialTemplateBuilder = (companyName, contactName, contactEmail, contactPhone, isNominated, nominatedName, nominatedEmail, nominatedPhone) =>{
    let nominatedInfo = '';
    if (isNominated) {
        nominatedInfo = `
            <p style="margin-top: 20px;">Nominated Name: <strong>${nominatedName && nominatedName !== "" ? nominatedName : "N/A"}</strong></p>
            <p>Nominated Email: <strong>${nominatedEmail && nominatedEmail !== "" ? nominatedEmail : "N/A"}</strong></p>
            <p>Nominated Phone: <strong>${nominatedPhone && nominatedPhone !== "" ? nominatedPhone : "N/A"}</strong></p>
        `;
    }
    return  `<tr>
                    <td align="center" valign="top">
                        <table role="presentation" align="center" border="0" cellpadding="0" bgcolor="#FFF" cellspacing="0"
                            style="max-width: 600px; padding: 20px 50px 30px 50px;" width="100%">
                            <tbody>
                                <tr>
                                    <td>
                                        <p>Great news, a new company has registered through the Reckon Trial.</p>
                                        <p>Company Name: <strong>${companyName && companyName !== "" ? companyName : "N/A"}</strong></p>
                                        <p style="margin-top: 20px;">Contact Name: <strong>${contactName && contactName !== "" ? contactName : "N/A"}</strong></p>
                                        <p>Contact Email: <strong>${contactEmail && contactEmail !== "" ? contactEmail : "N/A"}</strong></p>
                                        <p>Contact Phone: <strong>${contactPhone && contactPhone !== "" ? contactPhone : "N/A"}</strong></p>
                                        ${nominatedInfo}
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
module.exports = {emailToCashDReckonTrialTemplateBuilder}

