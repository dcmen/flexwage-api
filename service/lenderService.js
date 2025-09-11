const mongoose = require("mongoose");
const SettingModel = require("../models/setting");
const LenderModel = require("../models/lender");
const CommonController = require("../controllers/commonController");

/**
 * Get CashD bank from CashD lender.
 * @return {bank object}
 */
const getCashDBank = async (isLiveMode) => {
  let cashDLender = await LenderModel.findOne({is_cashd: true});
  let setting = await SettingModel.findOne({})
  let accountNumber = null, bsb = null, accountName = null
  if(cashDLender && setting){
    if(isLiveMode) {
      if(cashDLender.live_receivables_account_number != null){
        accountName = cashDLender.live_receivables_account_name
        bsb = await CommonController.decryption(setting.encryption_key, cashDLender.live_receivables_account_bsb)
        accountNumber = await CommonController.decryption(setting.encryption_key, cashDLender.live_receivables_account_number)
      }
    } else { 
      if(cashDLender.test_receivables_account_number != null){
        accountName = cashDLender.test_receivables_account_name
        bsb = await CommonController.decryption(setting.encryption_key, cashDLender.test_receivables_account_bsb)
        accountNumber = await CommonController.decryption(setting.encryption_key, cashDLender.test_receivables_account_number)
      }
    }
  }
  return accountNumber && bsb ? {accountName: accountName, accountNumber: accountNumber, bsb: bsb} : null;
}

module.exports = {
  getCashDBank
};