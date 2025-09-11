var express = require('express');
var configModel = require('../config/config');
var Twilio = require('twilio')
var crypto = require('crypto');
const algorithm = 'aes-128-cbc';
const iv = "0000000000000000";
const clearEncoding = 'utf8';
const cipherEncoding = 'base64';
var XeroTaxModel = require('../models/xero/xero_tax_account');
var XeroAccountTypeModel = require('../models/xero/xero_account_type');
const CompanyModel = require('../models/company');
const astuteService = require('../service/astuteService')

async function sendSms(phone, message, senderName = null){
      const client = new Twilio(configModel.TWILIO_SID, configModel.TWILIO_AUTH_TOKEN);
      // var smsResult = await new Promise((resolve, reject) => {
                                                  
      //                 }).catch((error) => {
      //                     // smsResult = error
      //                 });
     
     smsResult = await client.messages.create({
                              to: phone,
                              from: senderName || configModel.TWILIO_PHONE_NUMBER,
                              body: message
                          }).then((message) => {
                              return message
                          })
                          .catch((error) => {
                              return error
                          });; 
      return smsResult
}
module.exports.sendSms = sendSms;

async function encryption(key, data) {
    var cipherChunks = [];
    var cipher = crypto.createCipheriv(algorithm, key, iv);
    cipher.setAutoPadding(true);
    cipherChunks.push(cipher.update(data, clearEncoding, cipherEncoding));
    cipherChunks.push(cipher.final(cipherEncoding));
    return cipherChunks.join('');
}
module.exports.encryption = encryption;

async function decryption(key, data) {
    var cipherChunks = [];
    var decipher = crypto.createDecipheriv(algorithm, key, iv);
    decipher.setAutoPadding(true);
    cipherChunks.push(decipher.update(data, cipherEncoding, clearEncoding));
    cipherChunks.push(decipher.final(clearEncoding));
    return cipherChunks.join('');
}
module.exports.decryption = decryption;

async function generateBankNumber(bankAccountNumber){
  if(bankAccountNumber.length > 3) {
      var asterisk = "" 
      for(var t = 0; t < bankAccountNumber.length - 3; t++) {
          asterisk += "*"
      }
      bankAccountNumber = bankAccountNumber.replace(bankAccountNumber.substring(0, bankAccountNumber.length - 3), asterisk)
  }
  return bankAccountNumber;
}
module.exports.generateBankNumber = generateBankNumber;


exports.addAccountTypeAndTaxOfXero = async function(req, res){
  var taxs = [
    {
      "name": "BAS Excluded",
      "type": "BASEXCLUDED"
    },
    {
      "name": "GST Free Expenses",
      "type": "EXEMPTEXPENSES"
    },
    {
      "name": "GST Free Income",
      "type": "EXEMPTOUTPUT"
    },
    {
      "name": "GST on Expenses",
      "type": "INPUT"
    },
    {
      "name": "GST on Imports",
      "type": "GSTONIMPORTS"
    },
    {
      "name": "GST on Income",
      "type": "OUTPUT"
    }
  ]

  var accountTypes = [
    {
      "name": "ASSETS",
      "accounts": [
        {
          "name": "Current Asset",
          "type": "CURRENT"
        },
        {
          "name": "Fixed Asset",
          "type": "FIXED"
        },
        {
          "name": "Inventory",
          "type": "INVENTORY"
        },
        {
          "name": "Non-current Asset",
          "type": "NONCURRENT"
        },
        {
          "name": "Prepayment",
          "type": "PREPAYMENT"
        }
      ]
    },
    {
      "name": "EQUITY",
      "accounts": [
        {
          "name": "Equity",
          "type": "EQUITY"
        }
      ]
    },
    {
      "name": "EXPENSES",
      "accounts": [
        {
          "name": "Depreciation",
          "type": "DEPRECIATN"
        },
        {
          "name": "Direct Costs",
          "type": "DIRECTCOSTS"
        },
        {
          "name": "Expense",
          "type": "EXPENSE"
        },
        {
          "name": "Overhead",
          "type": "OVERHEADS"
        }
      ]
    },
    {
      "name": "LIABILITIES",
      "accounts": [
        {
          "name": "Current Liability",
          "type": "CURRLIAB"
        },
        {
          "name": "Liability",
          "type": "LIABILITY"
        },
        {
          "name": "Non-current Liability",
          "type": "TERMLIAB"
        }
      ]
    },
    {
      "name": "REVENUE",
      "accounts": [
        {
          "name": "Other Income",
          "type": "OTHERINCOME"
        },
        {
          "name": "Revenue",
          "type": "REVENUE"
        },
        {
          "name": "Sale",
          "type": "SALES"
        }
      ]
    }
  ]

  for(var i = 0; i < taxs.length; i++){
      var tax = await XeroTaxModel.findOne({type: taxs[i].type})
      if(tax != null){
          await XeroTaxModel.findOneAndUpdate({"_id": tax._id}, 
          { $set: {
                  name: taxs[i].name
          }});
      } else {
          var xeroTaxModel = new XeroTaxModel();
          xeroTaxModel.name = taxs[i].name,
          xeroTaxModel.type = taxs[i].type
          await xeroTaxModel.save()
      }
  }
  for(var i = 0; i < accountTypes.length; i++){
      var accountType = await XeroAccountTypeModel.findOne({name: accountTypes[i].name})
      if(accountType != null){
          await XeroAccountTypeModel.findOneAndUpdate({"_id": accountType._id}, 
          { $set: {
              accounts: accountTypes[i].accounts
          }});
      } else {
          var xeroAccountTypeModel = new XeroAccountTypeModel();
          xeroAccountTypeModel.name = accountTypes[i].name,
          xeroAccountTypeModel.accounts = accountTypes[i].accounts
          await xeroAccountTypeModel.save()
      }
  }
  return res.json({success: true, result: []});
}

async function splitFeeFromAmountAvailable(amountAvailable, staff){
  let company = await CompanyModel.findOne({_id: staff.company_id})
  // Check Hudson company to get latest fee from business unit
  if(astuteService.isHudsonCompany(company._id)){
      company.transaction_fee_value = await astuteService.getLatestWithdrawalFeeOfHudson(company, staff.business_unit_id)
  }
  let currentFee = 0
  if(company.transaction_fee_type == null || company.transaction_fee_type == "PERCENT"){
      let newAmountAvailable = amountAvailable * 100/(100 + company.transaction_fee_value)
      currentFee = amountAvailable - newAmountAvailable
  } else if(company.transaction_fee_type == "DOLLAR"){
      if(amountAvailable > company.transaction_fee_value){
          currentFee = company.transaction_fee_value
      }
  } 
  return currentFee       
}
module.exports.splitFeeFromAmountAvailable = splitFeeFromAmountAvailable;