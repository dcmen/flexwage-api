const MONOOVA_BALANCE_PATH = "/mAccount/v1/get/"
const MONOOVA_TRANSACTION = "/financial/v2/transaction/execute"

const SettingsModel = require('../models/setting');
const configModel = require('../config/config');
const CommonController = require('../controllers/commonController.js');
const ApiError = require('../utilities/ApiError.js');
const RequestExternalApiService = require('./requestExternalApiService.js');

/**
 * Methods this class provides:
 *      - getBalanceMAccount
 * */
class MonoovaService {
  #domain;
  #header;
  #apiKey;
  #isLiveMode = false;

  /**
   * Initialize properties variable to an enum
   * @return {void}
   */
   async initializeProperties(isLiveMode, liveApiKey, testApiKey) {
      let setting = await SettingsModel.findOne({})
      this.#isLiveMode = isLiveMode
      if (isLiveMode) {
          if(liveApiKey){
              //Monoova Live mode
              this.#domain = "https://" + configModel.MONOOVA_API_DOMAIN_LIVE
              this.#apiKey =  await CommonController.decryption(setting.encryption_key, liveApiKey)
          } else {
            console.log(`[Monoova][Deduction Lender Miss API key] - Message: Lender is missing API key.`);
            throw new ApiError("Lender is missing API key.", 114,  "DEDUCTION_LENDER_MISS_API_KEY")
          }
      } else {
          //Monoova Sanbox mode
          if(testApiKey){
              this.#domain = "https://" + configModel.MONOOVA_API_DOMAIN_TEST
              this.#apiKey = await CommonController.decryption(setting.encryption_key, testApiKey)
          } else {
            console.log(`[Monoova][Deduction Lender Miss API key] - Message: Lender is missing API key.`);
            throw new ApiError("Lender is missing API key.", 114,  "DEDUCTION_LENDER_MISS_API_KEY")
          }
      }
      
      this.#header = {
                        "Content-Type": "application/json",
                        "Authorization": this.#apiKey
                    }
  }

  async getBalanceMAccount(monoovaNumber) {
    try {
      let data = await RequestExternalApiService.getInstance().get(this.#domain + MONOOVA_BALANCE_PATH + monoovaNumber, this.#header)
      if(data?.status == "Ok" && data.details){
        return data.details.financials.actualBalance
      }
    } catch(error){
      console.log(`[Monoova][Get Balance MAccount API] - Request failed. Message: Cannot get the balance.`);
    }
    throw new ApiError("Cannot get the balance.", 133,  "CANNOT_GET_BALANCE") 
  }

  async makeMonoovaTransaction(companyName, amount, bankDetails, uniqueReference, description){
    let params = null
    if(this.#isLiveMode){
        params = {
                    "totalAmount": amount,
                    "uniqueReference": uniqueReference,
                    "disbursements": [{
                        "disbursementMethod": "NppCreditBankAccount",
                        "description": description,
                        "toNppCreditBankAccountDetails": {
                            "bsbNumber": bankDetails.bsb,
                            "accountNumber": bankDetails.accountNumber,
                            "accountName": bankDetails.accountName,
                            "remitterName" : companyName
                        },
                        "amount": amount
                    }]
                }
    } else {
        params = {
                    "totalAmount": amount,
                    "uniqueReference": uniqueReference,
                    "disbursements": [{
                        "disbursementMethod": "directCredit",
                        "description": description,
                        "toDirectCreditDetails": {
                            "bsbNumber": bankDetails.bsb,
                            "accountNumber": bankDetails.accountNumber,
                            "accountName": bankDetails.accountName,
                            "remitterName": companyName
                        },
                        "amount": amount
                    }]
                }
    }

    var errorCodeNumber = 118
    try {
      let data = await RequestExternalApiService.getInstance().post(this.#domain + MONOOVA_TRANSACTION, this.#header, params)
      if(data?.status == "Ok" && data.transactionId){
        return { "transactionId" : data.transactionId, "monoovaFee": data.feeAmountIncludingGst}
      }
    } catch(error){
      if(error?.message != null){
          if(error.message.includes("toNppCreditBankAccountDetails is missing")){
              errorCodeNumber = 124;
            } else if(error.message.includes("toNppCreditPayIdDetails is missing")){
              errorCodeNumber = 125
            } else if(error.message.includes("ToNppCreditBankAccountDetails details have been Black Listed")){
              errorCodeNumber = 126
            } else if(error.message.includes("ToNppCreditBankAccountDetails details have been blocked from transacting")){
              errorCodeNumber = 127
            } else if(error.message.includes("ToNppCreditBankAccountDetails details have not been White Listed")){
              errorCodeNumber = 129
            } else if(error.message.includes("ToNppCreditPayIdDetails are invalid")){
              errorCodeNumber = 130
            } else if(error.message.includes("You do not have the permission to perform NPP Payments")){
              errorCodeNumber = 131
            } else if(error.message.includes("Transaction amount exceeds Npp Limit")){
              errorCodeNumber = 132
            } else if(error.message.includes("Insufficient Cleared Funds available")){
              errorCodeNumber = 113
            }  else if(error.message.indexOf("Field Name:'bsb'  Error Description") > -1){
              errorCodeNumber = 116
            }  else if(error.message.indexOf("Field Name:'accountNumber'  Error Description") > -1){
              errorCodeNumber = 117
            } else if(error.message.includes("ToNppCreditBankAccountDetails are invalid") || error.message.includes("toDirectCreditDetails The toDirectCredit details are invalid")){
              errorCodeNumber = 128
            }
            console.log(`[Monoova][Company: ${companyName}][Make Monoova Transaction] - Request failed. Message: ${error.message}. Params: ${params}`); 
      }
    }
    throw new ApiError("Cannot execute transaction at this moment. Please try later.", errorCodeNumber,  "REQUIRE_CANNOT_TRANSACTION")
  }

}

module.exports = MonoovaService;
