require('dotenv').config();
var mongoose = require('mongoose');
var passport = require('passport');
var config = require('../config/database');
require('../config/passport')(passport);
var express = require('express');
var jwt = require('jsonwebtoken');
var router = express.Router();
var BankInforModel = require("../models/bank_infor");
var CompanyModel = require("../models/company");
var StaffModel = require("../models/staff");
var LenderModel = require("../models/lender");
var LenderFinancialModel = require("../models/lender_financial");
var SettingsModel = require("../models/setting");
var configModel = require('../config/config');
var userController = require('../controllers/userController');
var CommonController = require('../controllers/commonController');
var MonoovaTransactionModel = require("../models/monoova_transaction");
var PayDeduction = require("../models/pay_deduction");
var LenderLinkCompanyDeduction = require("../models/lender_link_company");
var GlobalModel = require("../config/global");
var DeductionMappingModel = require("../models/deduction_mapping");
var DeductionModel = require("../models/deduction");
var PayPeriodModel = require("../models/pay_period");
const { ObjectId } = require('mongoose');
var { getDataMailNotificationOfPayment } = require("./deductionController");
const moment = require('moment')

exports.syncMonoovaTransactions = async function(req, res, next) {
    var lenders = new Array()
    //Only sync parent parent_id = null
    if(req.body.lender_id != null){
        //Sync one
        var lender = await LenderModel.findOne({_id: new mongoose.Types.ObjectId(req.body.lender_id), parent_id: null})
        if(lender != null){
            lenders.push(lender)
        }
    } else {
        //Sync all
        var lenders = await LenderModel.find({parent_id: null})
    }
    if(req.body.is_all == null){
        return res.status(400).json({success: false, result: null, message: 'The field "is_all" is required.', code: 400, errorCode: "REQUIRE_IS_ALL"});
    }

    await syncMonoovaTransactionsFuntion(lenders, req.body.is_all)
    return res.json({success: true, result: null, message: 'Synced Successfully.', code: 200}); 
}

exports.syncAutoMonoovaTransactions = async function(req, res, next){
    var lenders = await LenderModel.find({parent_id: null})
    await syncMonoovaTransactionsFuntion(lenders, false)
    return res.json({success: true, result: null, message: 'Sync Monoova Transactions successfully.', code: 200});
}

exports.syncMonoovaTransactionsByCompanyId = async function(req, res, next) {
    if(!req.body.company_id){
        return res.status(400).json({success: false, result: null, message: 'The field "company_id" is required.', code: 400, errorCode: "REQUIRE_COMPANY_ID"});
    }
    var lendersLinkCompanies = await LenderLinkCompanyDeduction.aggregate([
                {
                    $match: {
                        "company_id": new mongoose.Types.ObjectId(req.body.company_id),
                        "is_active": true
                    }
                },
                {
                    $lookup: {
                        from: "lenders",
                        localField: 'lender_id',
                        foreignField: '_id',
                        as: 'lender'
                    }
                },
                {
                    $unwind: "$lender"
                }
    ])

    if(lendersLinkCompanies.length > 0){
        var lenders = new Array()
        var lender = lendersLinkCompanies[0].lender
        if(lender.parent_id != null){
            lender = await LenderModel.findOne({_id: lender.parent_id})
        }
        if(lender != null){
            lenders.push(lender)
            await syncMonoovaTransactionsFuntion(lenders, false)
        }
    }
    return res.json({success: true, result: null, message: 'Synced Successfully.', code: 200}); 
}

exports.syncMonoovaTransactionBySchedule = async function(req, res, next) {
    //Only sync parent parent_id = null
    var lenders = await LenderModel.find({parent_id: null})
    await syncMonoovaTransactionsFuntion(lenders, false)
    return res.json({success: true, result: null, message: 'Synced Successfully.', code: 200});  
}

async function syncMonoovaTransactionsFuntion(lenders, isAll) {
  var setting = await SettingsModel.findOne({}) 
  var today = new Date()
  var nextday = today.addDays(1)
  var todayString = nextday.toISOString().substr(0,19)
  var last10days = today.addDays(-10)
  var last10daysString = last10days.toISOString().substr(0,19)
  var serverIdentify = process.env.PORT.toString().charAt(0)
  for(var i = 0; i < lenders.length; i++){
      var lender = lenders[i]
      if(setting != null){
        //Sync Live version 
        if(lender.live_api_key != null){
            var liveApiKey = await CommonController.decryption(setting.encryption_key, lender.live_api_key)
            var liveMonoovaApiDomain = configModel.MONOOVA_API_DOMAIN_LIVE
            var url = "https://" + liveMonoovaApiDomain + "/mAccount/v1/transactions"
            var headers = {
                "Content-Type": "application/json",
                "Authorization": liveApiKey
            }
            var params = {
                "accountNumber": lender.live_account_number
            }
            if(isAll){
                params = {
                  ...params,
                  "frequency": "All"
                }
            } else {
                params = {
                  ...params,
                  "frequency": "Custom",
                  "startDate": last10daysString,
                  "endDate": todayString,
                  "useTime": true
                } 
            }
            var response = await userController.requestMonoovaApi(url, headers, params)
            if(response != null && response.status == "Ok" && response.items.length > 0){

                for(var k = 0; k < response.items.length; k++){
                    var item =  response.items[k]
                    if(item.subTransactionType == "GatewayMAccountDebit"){
                        continue
                    }
                    var monoovaTransaction = await MonoovaTransactionModel.findOne({
                                                                                      monoovaAccountNumber: lender.live_account_number,
                                                                                      transactionId: item.transactionId
                                                                                    })
                    if(monoovaTransaction != null){
                        var params = {}
                        if(item.transactionType == "LoadFunds" || item.transactionType == "Payment"){
                            params = {
                                debit: item.debit,
                                credit: item.credit,
                                transactionType: item.transactionType
                            }

                            await MonoovaTransactionModel.findOneAndUpdate({"_id": monoovaTransaction._id}, 
                            { $set: {
                                    ...params,
                                    uniqueReference: item.uniqueReference,
                                    dateTime: item.dateTime,
                                    isWaitingForFundsToClear: item.isWaitingForFundsToClear,
                                    transactionDescription: item.transactionDescription,
                                    mWalletAccountNumber: item.mWalletAccountNumber
                            }});
                            if(item.subTransactionType == "GatewayBankAccountReceivables" || item.subTransactionType == "GatewayNppReceivePayment"){
                                var payDeduction = await PayDeduction.findOne({monoova_transaction_id: monoovaTransaction._id})
                                if(payDeduction == null && monoovaTransaction.receivables_account_number != null){
                                    //Check Lender and add funding
                                    ///Check parent lender
                                    var accountNumberEncrypt = await CommonController.encryption(setting.encryption_key, monoovaTransaction.receivables_account_number)
                                    var defineLender = await LenderModel.findOne({parent_id: null, live_account_number: lender.live_account_number, live_receivables_account_number: accountNumberEncrypt})
                                    if(defineLender == null){
                                        defineLender = await LenderModel.findOne({parent_id: lender._id, live_receivables_account_number: accountNumberEncrypt})
                                    }
                                    if(defineLender != null){
                                        var financial = await LenderFinancialModel.findOne({lender_id: defineLender._id, transaction_id: item.transactionId})
                                        if(financial == null){
                                            var lenderFinancial = new LenderFinancialModel();
                                            lenderFinancial.lender_id = defineLender._id;
                                            lenderFinancial.type = monoovaTransaction.receivables_type;
                                            lenderFinancial.transactionId = item.transactionId;
                                            lenderFinancial.amount = item.credit;
                                            lenderFinancial.monoovaAccountNumber = lender.live_account_number;
                                            lenderFinancial.monoova_transaction_id = monoovaTransaction._id;
                                            lenderFinancial.Date = monoovaTransaction.dateTime;
                                            await lenderFinancial.save()

                                            //Create pay_deduction for monoova_transaction
                                            var newPayMonoovaTransaction = new PayDeduction({
                                                lender_id: defineLender._id,
                                                transaction_id: monoovaTransaction.transactionId,
                                                monoova_transaction_id: monoovaTransaction._id,
                                                is_monoova_live_mode: true,
                                                date: monoovaTransaction.dateTime
                                            });
                                            await newPayMonoovaTransaction.save()
                                        }
                                    }
                                }
                            } else if(item.subTransactionType == "GatewayDirectDebit"){
                                await checkAndUpdateDirectDebit(item, lender, monoovaTransaction._id)
                            }
                        }
                    } else {
                        var newMonoovaTransaction = new MonoovaTransactionModel();
                        newMonoovaTransaction.is_monoova_live_mode = true;
                        newMonoovaTransaction.monoovaAccountNumber = lender.live_account_number;
                        newMonoovaTransaction.transactionId = item.transactionId;
                        newMonoovaTransaction.mPaymentsId = item.mPaymentsId;
                        newMonoovaTransaction.transactionType = item.transactionType;
                        newMonoovaTransaction.uniqueReference = item.uniqueReference;
                        newMonoovaTransaction.live_mode = true;
                        if(item.transactionType == "LoadFunds" || item.transactionType == "Payment"){
                            newMonoovaTransaction.debit = item.debit;
                            newMonoovaTransaction.credit = item.credit;
                            newMonoovaTransaction.transactionType = item.transactionType;
                            newMonoovaTransaction.subTransactionType = item.subTransactionType;

                            newMonoovaTransaction.dateTime = item.dateTime;
                            newMonoovaTransaction.isWaitingForFundsToClear = item.isWaitingForFundsToClear;
                            newMonoovaTransaction.transactionDescription = item.transactionDescription;
                            newMonoovaTransaction.description = item.description;
                            newMonoovaTransaction.mWalletAccountNumber = item.mWalletAccountNumber;   
                            if(item.subTransactionType == "GatewayBankAccountReceivables" || item.subTransactionType == "GatewayNppReceivePayment"){
                                var urlReport = "https://" + liveApiKey + ":@" + liveMonoovaApiDomain + "/receivables/v6/report/" + item.dateTime.substring(0, 10).replace(/-|T|:/g, "") + "000000"
                                var headers = {
                                    "Content-Type": "application/json"
                                }
                                var response = await userController.requestMonoovaApi(urlReport, headers, null)
                                var lines = response.split('\r\n')
                                if(lines.length > 1){
                                    for(var q = 0; q < lines.length; q++){
                                        var its = lines[q].split(',')
                                        if(its.length > 1){
                                            if(item.description.includes("Inbound Direct Credit for Batch " + its[1].replace(/^0+/, '')) || item.description.includes("Npp Transaction " + its[0])){
                                                newMonoovaTransaction.receivables_transaction_id = its[0];
                                                newMonoovaTransaction.receivables_batch_id = its[1];
                                                newMonoovaTransaction.receivables_account_bsb = its[3];
                                                newMonoovaTransaction.receivables_account_number = its[4];
                                                newMonoovaTransaction.receivables_account_name = its[5];
                                                newMonoovaTransaction.lodgementRef = its[11];
                                                if(its[11] == "CL004433"){
                                                    newMonoovaTransaction.receivables_type = "CAPITAL_LOAN";
                                                } else if(its[11] == "DCF004434"){
                                                    newMonoovaTransaction.receivables_type = "DEDUCTION_CAPITAL_FEE";
                                                } else if(its[11].includes("DC35" + "." + serverIdentify + ".")){
                                                    newMonoovaTransaction.receivables_type = "DEDUCTION_CAPITAL";
                                                    //Update is_deduction_capital_paid, is_deduction_fee_paid in pay_deduction.js
                                                    var mappingNo = Number(its[11].replace("DC35" + "." + serverIdentify + ".", ""))
                                                    var deductionMapping = await DeductionMappingModel.findOne({mapping_no: mappingNo, is_synced: false})
                                                    if(deductionMapping != null){
                                                        await PayDeduction.updateMany({
                                                                            "_id": {$in: deductionMapping.pay_deduction_ids},
                                                                            "staff_id": deductionMapping.staff_id
                                                                        }, {
                                                                            $set: {
                                                                                is_deduction_capital_paid: true
                                                                            }
                                                                })
                                                        await DeductionMappingModel.findOneAndUpdate({
                                                                            "_id": deductionMapping._id
                                                                        }, {
                                                                            $set: {
                                                                                is_synced: true
                                                                            }
                                                                })
                                                    }
                                                } else if(its[11].includes("DF36" + "." + serverIdentify + ".")){
                                                    newMonoovaTransaction.receivables_type = "DEDUCTION_FEE";
                                                    //Update is_deduction_capital_paid, is_deduction_fee_paid in pay_deduction.js
                                                    var mappingNo = Number(its[11].replace("DF36" + "." + serverIdentify + ".", ""))
                                                    var deductionMapping = await DeductionMappingModel.findOne({mapping_no: mappingNo, is_synced: false})
                                                    if(deductionMapping != null){
                                                        await PayDeduction.updateMany({
                                                                            "_id": {$in: deductionMapping.pay_deduction_ids},
                                                                            "staff_id": deductionMapping.staff_id
                                                                        }, {
                                                                            $set: {
                                                                                is_deduction_fee_paid: true
                                                                            }
                                                                })
                                                        await DeductionMappingModel.findOneAndUpdate({
                                                                            "_id": deductionMapping._id
                                                                        }, {
                                                                            $set: {
                                                                                is_synced: true
                                                                            }
                                                                })        
                                                    }
                                                } else {
                                                    newMonoovaTransaction.receivables_type = "CAPITAL_LOAN";
                                                }
                                            }
                                        }
                                    }
                                }
                                var mTransaction = await newMonoovaTransaction.save()

                                //Check Lender and add funding
                                ///Check parent lender
                                if(mTransaction.receivables_account_number != null){
                                    var accountNumberEncrypt = await CommonController.encryption(setting.encryption_key, mTransaction.receivables_account_number)
                                    var defineLender = await LenderModel.findOne({parent_id: null, live_account_number: lender.live_account_number, live_receivables_account_number: accountNumberEncrypt})
                                    if(defineLender == null){
                                        defineLender = await LenderModel.findOne({parent_id: lender._id, live_receivables_account_number: accountNumberEncrypt})
                                    }
                                    if(defineLender != null){
                                        var financial = await LenderFinancialModel.findOne({lender_id: defineLender._id, transaction_id: item.transactionId})
                                        if(financial == null){
                                            var lenderFinancial = new LenderFinancialModel();
                                            lenderFinancial.lender_id = defineLender._id;
                                            lenderFinancial.type = mTransaction.receivables_type;
                                            lenderFinancial.transactionId = item.transactionId;
                                            lenderFinancial.amount = item.credit;
                                            lenderFinancial.monoovaAccountNumber = lender.live_account_number;
                                            lenderFinancial.monoova_transaction_id = mTransaction._id;
                                            lenderFinancial.Date = mTransaction.dateTime;
                                            await lenderFinancial.save()

                                            //Create pay_deduction for monoova_transaction
                                            var newPayMonoovaTransaction = new PayDeduction({
                                                lender_id: defineLender._id,
                                                transaction_id: mTransaction.transactionId,
                                                monoova_transaction_id: mTransaction._id,
                                                is_monoova_live_mode: true,
                                                date: mTransaction.dateTime
                                            });
                                            await newPayMonoovaTransaction.save()
                                        }
                                    }
                                }
                            } else if(item.subTransactionType == "GatewayDirectDebit" || item.subTransactionType == "MoapiPaymentGatewayMerchantFee"){
                                newMonoovaTransaction.receivables_type = "CAPITAL_DIRECT_DEBIT_REPAYMENT";
                                var mTransaction = await newMonoovaTransaction.save()
                                await checkAndUpdateDirectDebit(item, lender, mTransaction._id)
                            } else {
                                await newMonoovaTransaction.save()
                            }
                        }
                    }
                }
            }

            //Update Fees
            var params = {
                "accountNumber": lender.live_fee_account_number
            }
            if(isAll){
                params = {
                    ...params,
                    "frequency": "All"
                }
            } else {
                params = {
                    ...params,
                    "frequency": "Custom",
                    "startDate": last10daysString,
                    "endDate": todayString,
                    "useTime": true
                } 
            }
            var response = await userController.requestMonoovaApi(url, headers, params)
            if(response != null && response.status == "Ok" && response.items.length > 0){
                for(var k = 0; k < response.items.length; k++){
                    var item =  response.items[k]
                    var monoovaTransaction = await MonoovaTransactionModel.findOne({
                                                                                      monoovaAccountNumber: lender.live_account_number,
                                                                                      transactionId: item.transactionId
                                                                                    })
                    if(monoovaTransaction != null){
                        var params = {}
                        if(item.transactionType == "MOAPI_Processing_F"){
                            params = {
                                  fee_debit: item.debit,
                                  fee_credit: item.credit
                            }

                            await MonoovaTransactionModel.findOneAndUpdate({"_id": monoovaTransaction._id}, 
                            { $set: {
                                    ...params,
                                    uniqueReference: item.uniqueReference,
                                    dateTime: item.dateTime,
                                    isWaitingForFundsToClear: item.isWaitingForFundsToClear,
                                    transactionDescription: item.transactionDescription,
                                    mWalletAccountNumber: item.mWalletAccountNumber
                            }});

                            if(item.subTransactionType == "MoapiPaymentGatewayMerchantFee"){
                                await checkAndUpdateDirectDebit(item, lender, monoovaTransaction._id)
                            }
                        }
                    }
                }
            }
        }

        //Sync Test version 
        if(lender.test_api_key != null){
          var testApiKey = await CommonController.decryption(setting.encryption_key, lender.test_api_key)
          var testMonoovaApiDomain = configModel.MONOOVA_API_DOMAIN_TEST
          var url = "https://" + testMonoovaApiDomain + "/mAccount/v1/transactions"
          var headers = {
              "Content-Type": "application/json",
              "Authorization": testApiKey
          }
          var params = {
              "accountNumber": lender.test_account_number
          }
          if(isAll){
              params = {
                  ...params,
                  "frequency": "All"
              }
          } else {
              params = {
                  ...params,
                  "frequency": "Custom",
                  "startDate": last10daysString,
                  "endDate": todayString,
                  "useTime": true
              } 
          }
          var response = await userController.requestMonoovaApi(url, headers, params)
          if(response.status == "Ok" && response.items.length > 0){
              for(var k = 0; k < response.items.length; k++){
                var item =  response.items[k]
                if(item.subTransactionType == "GatewayMAccountDebit"){
                    continue
                }
                var monoovaTransaction = await MonoovaTransactionModel.findOne({
                                                                                  monoovaAccountNumber: lender.test_account_number,
                                                                                  transactionId: item.transactionId
                                                                                })
                if(monoovaTransaction != null){
                    var params = {}
                    if(item.transactionType == "LoadFunds" || item.transactionType == "Payment"){
                        params = {
                            debit: item.debit,
                            credit: item.credit,
                            transactionType: item.transactionType 
                        }
                        if(item.subTransactionType == "GatewayBankAccountReceivables" || item.subTransactionType == "GatewayNppReceivePayment"){
                            var payDeduction = await PayDeduction.findOne({monoova_transaction_id: monoovaTransaction._id})
                            if(payDeduction == null && monoovaTransaction.receivables_account_number != null){    
                                //Check Lender and add funding
                                ///Check parent lender
                                var accountNumberEncrypt = await CommonController.encryption(setting.encryption_key, monoovaTransaction.receivables_account_number)
                                var defineLender = await LenderModel.findOne({parent_id: null, test_account_number: lender.test_account_number, test_receivables_account_number: accountNumberEncrypt})
                                if(defineLender == null){
                                    //Check child lender
                                    defineLender = await LenderModel.findOne({parent_id: lender._id, test_receivables_account_number: accountNumberEncrypt})
                                }
                                if(defineLender != null){
                                    var financial = await LenderFinancialModel.findOne({lender_id: defineLender._id, transaction_id: item.transactionId})
                                    if(financial == null){
                                        var lenderFinancial = new LenderFinancialModel();
                                        lenderFinancial.lender_id = defineLender._id;
                                        lenderFinancial.type = monoovaTransaction.receivables_type;
                                        lenderFinancial.transactionId = item.transactionId;
                                        lenderFinancial.amount = item.credit;
                                        lenderFinancial.monoovaAccountNumber = lender.test_account_number;
                                        lenderFinancial.monoova_transaction_id = monoovaTransaction._id;
                                        lenderFinancial.Date = monoovaTransaction.dateTime;
                                        await lenderFinancial.save()

                                        //Create pay_deduction for monoova_transaction
                                        var newPayMonoovaTransaction = new PayDeduction({
                                            lender_id: defineLender._id,
                                            transaction_id: monoovaTransaction.transactionId,
                                            monoova_transaction_id: monoovaTransaction._id,
                                            is_monoova_live_mode: false,
                                            date: monoovaTransaction.dateTime
                                        });
                                        await newPayMonoovaTransaction.save()
                                    }
                                }  
                            }  
                        } else if(item.subTransactionType == "GatewayDirectDebit"){
                            await checkAndUpdateDirectDebit(item, lender, monoovaTransaction._id)
                        }
                    } else if(item.transactionType == "MOAPI_Processing_F"){
                        params = {
                              fee_debit: item.debit,
                              fee_credit: item.credit
                        }
                        if(item.subTransactionType == "MoapiPaymentGatewayMerchantFee"){
                            await checkAndUpdateDirectDebit(item, lender, monoovaTransaction._id)
                        }
                    }
                    if(Object.keys(params).length > 0){
                        await MonoovaTransactionModel.findOneAndUpdate({"_id": monoovaTransaction._id}, 
                        { $set: {
                                ...params,
                                uniqueReference: item.uniqueReference,
                                dateTime: item.dateTime,
                                isWaitingForFundsToClear: item.isWaitingForFundsToClear,
                                transactionDescription: item.transactionDescription,
                                mWalletAccountNumber: item.mWalletAccountNumber
                        }});
                    }
                } else {
                    if(item.transactionType != "MOAPI_Processing_F"){
                        var newMonoovaTransaction = new MonoovaTransactionModel();
                        newMonoovaTransaction.is_monoova_live_mode = false;
                        newMonoovaTransaction.monoovaAccountNumber = lender.test_account_number;
                        newMonoovaTransaction.transactionId = item.transactionId;
                        newMonoovaTransaction.mPaymentsId = item.mPaymentsId;
                        newMonoovaTransaction.uniqueReference = item.uniqueReference;
                        if(item.transactionType == "LoadFunds" || item.transactionType == "Payment"){
                            newMonoovaTransaction.debit = item.debit;
                            newMonoovaTransaction.credit = item.credit;
                            newMonoovaTransaction.transactionType = item.transactionType;
                            newMonoovaTransaction.subTransactionType = item.subTransactionType;

                            newMonoovaTransaction.dateTime = item.dateTime;
                            newMonoovaTransaction.isWaitingForFundsToClear = item.isWaitingForFundsToClear;
                            newMonoovaTransaction.transactionDescription = item.transactionDescription;
                            newMonoovaTransaction.description = item.description;
                            newMonoovaTransaction.mWalletAccountNumber = item.mWalletAccountNumber;       
                            if(item.subTransactionType == "GatewayBankAccountReceivables" || item.subTransactionType == "GatewayNppReceivePayment"){
                                var urlReport = "https://" + testApiKey + ":@" + testMonoovaApiDomain + "/receivables/v6/report/" + item.dateTime.substring(0, 10).replace(/-|T|:/g, "") + "000000";
                                var headers = {
                                    "Content-Type": "application/json"
                                }
                                var reportResponse = await userController.requestMonoovaApi(urlReport, headers, null)
                                var lines = reportResponse.split('\r\n')
                                if(lines.length > 1){
                                    for(var q = 0; q < lines.length; q++){
                                        var its = lines[q].split(',')
                                        if(its.length > 1){
                                            if(item.description.includes("Inbound Direct Credit for Batch " + its[1].replace(/^0+/, '')) || item.description.includes("Npp Transaction " + its[0])){
                                                newMonoovaTransaction.receivables_transaction_id = its[0];
                                                newMonoovaTransaction.receivables_batch_id = its[1];
                                                newMonoovaTransaction.receivables_account_bsb = its[3];
                                                newMonoovaTransaction.receivables_account_number = its[4];
                                                newMonoovaTransaction.receivables_account_name = its[5];
                                                newMonoovaTransaction.lodgementRef = its[11];
                                                if(its[11] == "CL004433"){
                                                    newMonoovaTransaction.receivables_type = "CAPITAL_LOAN";
                                                } else if(its[11] == "DCF004434"){
                                                    newMonoovaTransaction.receivables_type = "DEDUCTION_CAPITAL_FEE";
                                                } else if(its[11].includes("DC35" + "." + serverIdentify + ".")){
                                                    newMonoovaTransaction.receivables_type = "DEDUCTION_CAPITAL";
                                                    //Update is_deduction_capital_paid, is_deduction_fee_paid in pay_deduction.js
                                                    var mappingNo = Number(its[11].replace("DC35" + "." + serverIdentify + ".", ""))
                                                    var deductionMapping = await DeductionMappingModel.findOne({mapping_no: mappingNo, is_synced: false})
                                                    if(deductionMapping != null){
                                                        await PayDeduction.updateMany({
                                                                            "_id": {$in: deductionMapping.pay_deduction_ids},
                                                                            "staff_id": deductionMapping.staff_id
                                                                        }, {
                                                                            $set: {
                                                                                is_deduction_capital_paid: true
                                                                            }
                                                                })
                                                        await DeductionMappingModel.findOneAndUpdate({
                                                                            "_id": deductionMapping._id
                                                                        }, {
                                                                            $set: {
                                                                                is_synced: true
                                                                            }
                                                                })
                                                    }
                                                } else if(its[11].includes("DF36" + "." + serverIdentify + ".")){
                                                    newMonoovaTransaction.receivables_type = "DEDUCTION_FEE";
                                                    //Update is_deduction_capital_paid, is_deduction_fee_paid in pay_deduction.js
                                                    var mappingNo = Number(its[11].replace("DF36" + "." + serverIdentify + ".", ""))
                                                    var deductionMapping = await DeductionMappingModel.findOne({mapping_no: mappingNo, is_synced: false})
                                                    if(deductionMapping != null){
                                                        await PayDeduction.updateMany({
                                                                            "_id": {$in: deductionMapping.pay_deduction_ids},
                                                                            "staff_id": deductionMapping.staff_id
                                                                        }, {
                                                                            $set: {
                                                                                is_deduction_fee_paid: true
                                                                            }
                                                                })
                                                        await DeductionMappingModel.findOneAndUpdate({
                                                                            "_id": deductionMapping._id
                                                                        }, {
                                                                            $set: {
                                                                                is_synced: true
                                                                            }
                                                                })        
                                                    }
                                                } else {
                                                    newMonoovaTransaction.receivables_type = "CAPITAL_LOAN";
                                                }
                                            }
                                        }
                                    }
                                }

                                var mTransaction = await newMonoovaTransaction.save()

                                //Check Lender and add funding
                                ///Check parent lender
                                if(mTransaction.receivables_account_number != null){
                                    var accountNumberEncrypt = await CommonController.encryption(setting.encryption_key, mTransaction.receivables_account_number)
                                    var defineLender = await LenderModel.findOne({parent_id: null, test_account_number: lender.test_account_number, test_receivables_account_number: accountNumberEncrypt})
                                    if(defineLender == null){
                                        //Check child lender
                                        defineLender = await LenderModel.findOne({parent_id: lender._id, test_receivables_account_number: accountNumberEncrypt})
                                    }
                                    if(defineLender != null){
                                        var financial = await LenderFinancialModel.findOne({lender_id: defineLender._id, transaction_id: item.transactionId})
                                        if(financial == null){
                                            var lenderFinancial = new LenderFinancialModel();
                                            lenderFinancial.lender_id = defineLender._id;
                                            lenderFinancial.type = mTransaction.receivables_type;
                                            lenderFinancial.transactionId = item.transactionId;
                                            lenderFinancial.amount = item.credit;
                                            lenderFinancial.monoovaAccountNumber = lender.test_account_number;
                                            lenderFinancial.monoova_transaction_id = mTransaction._id;
                                            lenderFinancial.Date = mTransaction.dateTime;
                                            await lenderFinancial.save()

                                            //Create pay_deduction for monoova_transaction
                                            var newPayMonoovaTransaction = new PayDeduction({
                                                lender_id: defineLender._id,
                                                transaction_id: mTransaction.transactionId,
                                                monoova_transaction_id: mTransaction._id,
                                                is_monoova_live_mode: false,
                                                date: mTransaction.dateTime
                                            });
                                            await newPayMonoovaTransaction.save()
                                        }
                                    }
                                }
                            } else if(item.subTransactionType == "GatewayDirectDebit" || item.subTransactionType == "MoapiPaymentGatewayMerchantFee"){
                                newMonoovaTransaction.receivables_type = "CAPITAL_DIRECT_DEBIT_REPAYMENT";
                                var mTransaction = await newMonoovaTransaction.save()
                                await checkAndUpdateDirectDebit(item, lender, mTransaction._id)
                            } else {
                                await newMonoovaTransaction.save()
                            }
                        }
                    }
                }
              }
          }
        }
      }
  }
}
module.exports.syncMonoovaTransactionsFuntion = syncMonoovaTransactionsFuntion;

async function checkAndUpdateDirectDebit(item, lender, monoovaTransactionId){
    var companySplits = item.uniqueReference.split("@@@")
    if(companySplits.length == 2 && mongoose.Types.ObjectId.isValid(companySplits[0])){
        var payPeriodSplits = companySplits[1].split("***")
        if(payPeriodSplits.length == 2 && mongoose.Types.ObjectId.isValid(payPeriodSplits[0]) && mongoose.Types.ObjectId.isValid(payPeriodSplits[1])){
            var payDeductions = await PayDeduction.aggregate([
                                                        {
                                                            $match: { 
                                                                        _id: new mongoose.Types.ObjectId(payPeriodSplits[1]),
                                                                        pay_period_id: new mongoose.Types.ObjectId(payPeriodSplits[0]),
                                                                        company_id: new mongoose.Types.ObjectId(companySplits[0]),
                                                                    }
                                                        },
                                                        {
                                                            $lookup: {
                                                                from: "monoova_transactions",
                                                                localField: 'monoova_transaction_id',
                                                                foreignField: '_id',
                                                                as: 'monoova_transaction'
                                                            }
                                                        },
                                                        {
                                                            $unwind: "$monoova_transaction"
                                                        },
                                                        { 
                                                            $match: { 
                                                                        "monoova_transaction.receivables_type": "CAPITAL_DIRECT_DEBIT_REPAYMENT",
                                                                        "monoova_transaction.repayment_status": "WAITING"
                                                                    }
                                                        }
                                                    ])
            if(payDeductions.length > 0){
                if(item.subTransactionType == "GatewayDirectDebit"){
                    if(!item.isWaitingForFundsToClear){
                        var financial = await LenderFinancialModel.findOne({lender_id: payDeductions[0].lender_id, pay_period_id: payDeductions[0].pay_period_id, type: "CAPITAL_DIRECT_DEBIT_REPAYMENT"})
                        if(financial == null){
                            var lenderFinancial = new LenderFinancialModel();
                            lenderFinancial.lender_id = payDeductions[0].lender_id;
                            lenderFinancial.type = "CAPITAL_DIRECT_DEBIT_REPAYMENT";
                            lenderFinancial.transactionId = item.transactionId;
                            lenderFinancial.amount = item.credit;
                            lenderFinancial.monoovaAccountNumber = lender.test_account_number;
                            lenderFinancial.monoova_transaction_id = monoovaTransactionId;
                            lenderFinancial.Date = item.dateTime;
                            await lenderFinancial.save()

                            await MonoovaTransactionModel.findOneAndUpdate({
                                                                    "_id": payDeductions[0].monoova_transaction._id
                                                                }, {
                                                                    $set: {
                                                                        repayment_status: "PAID"
                                                                    }
                                                                })
                            await PayPeriodModel.findOneAndUpdate({
                                                                    "_id": payDeductions[0].pay_period_id
                                                                }, {
                                                                    $set: {
                                                                        repayment_status: "PAID"
                                                                    }
                                                                })
                            getDataMailNotificationOfPayment(payDeductions[0].pay_period_id, true);
                        }     
                    }
                }
            }                                            
        }
    }    
}

Date.prototype.addDays = function (num) {
  var value = this.valueOf();
  value += 86400000 * num;
  return new Date(value);
}

exports.getBankInforCashDAdmin = async function(req, res, next) {
    var conditionBank = {
        is_cashd_admin: 1
    }
    var bankInfor = await BankInforModel.findOne(conditionBank);
    return res.json({success: true, result: bankInfor, message: 'Get Bank Information successfully.', code: 200, errorCode: "GET_BANK_INFORMATION_SUCCESFULLY"});  
}
exports.saveBankInforCashDAdmin = async function(req, res, next) {
    if(!req.body.bank_name){
      return res.status(400).json({success: false, result: null, message: 'The field "bank_name" is required.', code: 400, errorCode: "REQUIRE_BANK_NAME"});
    }
    if(!req.body.bank_account_name){
      return res.status(400).json({success: false, result: null, message: 'The field "bank_account_name" is required.', code: 400, errorCode: "REQUIRE_ACCOUNT_NAME"});
    }
    if(!req.body.bank_account_number_encryption){
      return res.status(400).json({success: false, result: null, message: 'The field "bank_account_number" is required.', code: 400, errorCode: "REQUIRE_BANK_ACCOUNT_NUMBER"});
    }
    if(!req.body.bank_bsb_number_encryption){
      return res.status(400).json({success: false, result: null, message: 'The field "bank_bsb_number" is required.', code: 400, errorCode: "REQUIRE_BSB_NUMBER"});
    }
    if(!req.body.bank_user_id){
      return res.status(400).json({success: false, result: null, message: 'The field "bank_user_id" is required.', code: 400, errorCode: "REQUIRE_USER_ID"});
    }
    if(!req.body.bank_apca_id){
      return res.status(400).json({success: false, result: null, message: 'The field "bank_apca_id" is required.', code: 400, errorCode: "REQUIRE_BANK_APCA_ID"});
    }
    if(!req.body.bank_description){
      return res.status(400).json({success: false, result: null, message: 'The field "bank_description" is required.', code: 400, errorCode: "REQUIRE_DESCRIPTION"});
    }
    if(!req.body.bank_company_name){
      return res.status(400).json({success: false, result: null, message: 'The field "bank_company_name" is required.', code: 400, errorCode: "REQUIRE_COMPANY_NAME"});
    }

      var conditionBank = {
            is_cashd_admin: 1
      }
      var bankInfor = await BankInforModel.findOne(conditionBank);
      if(bankInfor === null){
          var newBankInfor= new BankInforModel({
            bank_name: req.body.bank_name,
            bank_account_name: req.body.bank_account_name,
            bank_account_number_encryption: req.body.bank_account_number_encryption,
            bank_bsb_number_encryption: req.body.bank_bsb_number_encryption,
            bank_user_id: req.body.bank_user_id,
            bank_apca_id: req.body.bank_apca_id,
            bank_description: req.body.bank_description,
            bank_company_name: req.body.bank_company_name,
            is_cashd_admin: 1
          });
          bankInfor = await newBankInfor.save();        
      } else {
          bankInfor = await BankInforModel.findOneAndUpdate({"_id": bankInfor._id}, 
              { $set: {
                    bank_name: req.body.bank_name,
                    bank_account_name: req.body.bank_account_name,
                    bank_account_number_encryption: req.body.bank_account_number_encryption,
                    bank_bsb_number_encryption: req.body.bank_bsb_number_encryption,
                    bank_user_id: req.body.bank_user_id,
                    bank_apca_id: req.body.bank_apca_id,
                    bank_description: req.body.bank_description,
                    bank_company_name: req.body.bank_company_name
                }}); 
          bankInfor = await BankInforModel.findOne(conditionBank);
      }
      
      return res.json({success: true, result: bankInfor, message: 'Save Bank Information successfully.', code: 200, errorCode: "SAVE_BANK_INFORMATION_SUCCESFULLY"});  
  };

  exports.getBankAccounts = async function(req, res, next) {
      if(!req.query.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
      }
      var staff = await StaffModel.findOne({_id: new mongoose.Types.ObjectId(req.query.staff_id)})
      var bankInfors = new Array()
      if(staff != null){
          var cashDBankIds = new Array()
          if(staff.cashd_bank_account_id != null){
              cashDBankIds.push(staff.cashd_bank_account_id)
          }
          if(staff.cashd_bank_account_test_id != null){
            cashDBankIds.push(staff.cashd_bank_account_test_id)
          }
          bankInfors = await BankInforModel.find({_id: {$nin: cashDBankIds}, staff_id: new mongoose.Types.ObjectId(req.query.staff_id)});
      }
      return res.json({success: true, result: bankInfors, message: 'Get Bank Accounts successfully.', code: 200, errorCode: "GET_BANK_ACCOUNTS_SUCCESFULLY"});  
  }

  exports.changeBankAccount = async function(req, res, next) {
      if(!req.body.bank_id){
        return res.status(400).json({success: false, result: null, message: 'The field "bank_id" is required.', code: 400, errorCode: "REQUIRE_BANK_ID"});
      }
      if(!req.body.staff_id){
        return res.status(400).json({success: false, result: null, message: 'The field "staff_id" is required.', code: 400, errorCode: "REQUIRE_STAFF_ID"});
      }
      var bankInfor = await BankInforModel.findOne({_id: new mongoose.Types.ObjectId(req.body.bank_id)});
      if(bankInfor != null){
          await StaffModel.findOneAndUpdate({"_id": new mongoose.Types.ObjectId(req.body.staff_id)}, 
          { $set: {
              bank_account_id: bankInfor._id
          }}); 
      }
      return res.json({success: true, result: bankInfor, message: 'Change Bank Account successfully.', code: 200, errorCode: "CHANGE_BANK_ACCOUNT_SUCCESFULLY"});  
  }



