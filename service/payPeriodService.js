const { func } = require("joi");
const mongoose = require("mongoose");

const PayPeriod = require("../models/pay_period");
const PayCalculate = require("../models/pay_calculate");
const PayDeduction = require("../models/pay_deduction");
const dateFormat = require('dateformat');

/**
 * Get pay period list
 * @param {objectId} companyID - ID of company
 * @param {objectId} staffId - ID of staff
 * @param {Number} timeOffset - time offset of user
 * @param {Number} prPage - page number of paging
 * @param {Number} prPageSize - size item of page
 * @param {String} searchKey - keyword to filter
 * @return {object} - pay period list
 */
 const getPayPeriods = async (companyId, staffId, timeOffset, prPage, prPageSize, searchKey = "", startDateOfCurrentPayPeriod = null) => {
  let nowUtc = new Date();
  if(startDateOfCurrentPayPeriod != null){
    //Need to get last pay periods
    nowUtc = new Date(startDateOfCurrentPayPeriod)
    nowUtc = nowUtc.addDays(-2)
  }
  const today = new Date(nowUtc.getTime() + parseInt(timeOffset));
  today.setUTCHours(0, 0, 0, 0)

  let page = 0, pageSize = 1000;
  if(prPage != null && prPageSize != null){
      page = parseInt(prPage);
      pageSize = parseInt(prPageSize);
  }

  let payPeriodConditions = {
                              "company_id": companyId,
                              start_date: { $lte: today},
                              end_date: { $gte: today}
                          }
  let conditions = await queryPayPeriod(payPeriodConditions, searchKey)
  
  if(staffId != null){
      conditions.push({$match: { "pay_calculates.staff_id": staffId }})
  }

  conditions.push({$skip: page * pageSize})    
  conditions.push({$limit: pageSize})

  const payPeriods = await PayPeriod.aggregate(conditions);

  return payPeriods;
}

const getPayPeriodsById = async (payPeriodId, companyId, staffId, searchKey = "") => {
  let payPeriodConditions = {
                              "_id": payPeriodId,
                              "company_id": companyId
                          }
  let conditions = await queryPayPeriod(payPeriodConditions, searchKey)
  
  if(staffId != null){
      conditions.push({$match: { "pay_calculates.staff_id": staffId }})
  }

  const payPeriods = await PayPeriod.aggregate(conditions);

  return payPeriods;
}

/**
 * Count pay period
 * @param {objectId} companyID - ID of company
 * @param {objectId} staffId - ID of staff
 * @param {Number} timeOffset - time offset of user
 * @param {String} searchKey - keyword to filter
 * @return {object} - total of item
 */
const countPayPeriod = async (companyId, staffId, timeOffset, searchKey = "") => {
  const nowUtc = new Date();
  const today = new Date(nowUtc.getTime() + parseInt(timeOffset));
  today.setUTCHours(0, 0, 0, 0)

  let payPeriodConditions = {
                              "company_id": companyId,
                              start_date: { $lte: today},
                              end_date: { $gte: today}
                          }
  let conditions = await queryPayPeriod(payPeriodConditions, searchKey)
  
  if(staffId != null){
      conditions.push({$match: { "pay_calculates.staff_id": staffId }})
  }
  
  conditions.push({ $group: { _id: null, count: { $sum: 1 } } })

  let totalCount = 0
  const count = await PayPeriod.aggregate(conditions);
  if(count != null && count.length > 0){
      totalCount = count[0].count; 
  }
  return totalCount
}

async function queryPayPeriod(payPeriodConditions, searchKey){
  const conditions = [
    {$match: payPeriodConditions
    },
    {$lookup:
        {
          from: "pay_calculates",
          let : {"pay_period_id": "$_id"},
          pipeline: [
                          {
                            "$match": {
                              "$expr": {
                                "$and": [
                                  {
                                    "$eq": ["$pay_period_id", "$$pay_period_id"]
                                  }
                                ]
                              }
                            }
                          },
                          {$lookup:
                                {
                                    from: "staffs",
                                    "let": { "staff_id": "$staff_id"},
                                    "pipeline": [
                                        { "$match": { 
                                            "$and": [
                                                {  "$expr": { 
                                                    "$and": [
                                                        {
                                                            "$eq": [ "$_id", "$$staff_id" ]
                                                        }
                                                    ]
                                                }},
                                                {"fullname": new RegExp(searchKey, 'i')}
                                            ]
                                    }}
                                        ],
                                    as: 'staff'
                                }														
                            },
                            {$unwind : "$staff"},
                            {$lookup:
                                        {
                                          from: "pay_deductions",
                                          let : {
                                              "pay_period_id": "$pay_period_id",
                                              "staff_id": "$staff_id"
                                            },
                                          pipeline: [
                                                          {
                                                            "$match": {
                                                              "$expr": {
                                                                "$and": [
                                                                  {
                                                                    "$eq": ["$pay_period_id", "$$pay_period_id"]
                                                                  },
                                                                  {
                                                                    "$eq": ["$staff_id", "$$staff_id"]
                                                                  }
                                                                ]
                                                              }
                                                            }
                                                          },
                                                        {$lookup:
                                                            {
                                                                from: "deductions",
                                                                "let": { "deduction_id": "$deduction_id"},
                                                                "pipeline": [
                                                                        { "$match": { "$expr": { 
                                                                            "$and": [
                                                                                {
                                                                                    "$eq": [ "$_id", "$$deduction_id" ]
                                                                                }
                                                                            ]
                                                                        } } }
                                                                    ],
                                                                as: 'deduction'
                                                            }														
                                                        },
                                                        {$unwind : "$deduction"}																	
                                                    ],
                                          as: 'pay_deductions'
                                        }
                                    }
                    ],
          as: 'pay_calculates'
        }
    },
    {$unwind : "$pay_calculates"}
    ]

    return conditions
}

/**
 * Generate pay period for company from pay cycle
 * @param {objectId} companyId - ID of company
 * @param {objectId} payCalendarId - ID of payroll calendar
 * @param {objectId} payCycleStartDate - start date of pay cycle
 * @param {String} cycleType - cycle type
 * @param {Number} payFrequency - pay frequency
 * @return {object} - pay period object
 */
 const generatePayPeriodByCycle = async (companyId, payCalendarId, payCycleStartDate, payCycleType, payFrequency) => {
  const startDate = new Date(payCycleStartDate)
  const today = new Date()

  const diffTime = today.getTime() - startDate.getTime();
  let diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  if(diffTime > 0){
      diffDays = diffDays - 1
  }

  let startNewPeriod = null
  let endNewPeriod = null
  if(payCycleType.localeCompare('day', undefined, { sensitivity: 'base' }) === 0){
    const totalDaysOfPeriod = Number(payFrequency)
    let divDays = parseInt(diffDays/totalDaysOfPeriod)
    if(diffTime < 0){
      divDays = divDays - 1
    }
    startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
    endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
  } else if(payCycleType.localeCompare('week', undefined, { sensitivity: 'base' }) === 0){
    const totalDaysOfPeriod = 7 * Number(payFrequency)
    let divDays = parseInt(diffDays/totalDaysOfPeriod)
    if(diffTime < 0){
      divDays = divDays - 1
    }
    startNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod).getTime()
    endNewPeriod = startDate.addDays(divDays*totalDaysOfPeriod + totalDaysOfPeriod - 1).getTime()
  } else if(payCycleType.localeCompare('month', undefined, { sensitivity: 'base' }) === 0){
    const divMonths = monthDiff(today, startDate)
    startNewPeriod = startDate.addMonths(divMonths).getTime()
    startDate.addMonths(Number(payFrequency))
    endNewPeriod = startDate.addDays(-1)
  }
  let payPeriod = null
  if(startNewPeriod != null && endNewPeriod != null){
    const firstDayString = dateFormat(startNewPeriod, "yyyy-mm-dd")
    const lastDayString = dateFormat(endNewPeriod, "yyyy-mm-dd")
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0)
    const conditionPeriod = {
        "company_id": companyId,
        "start_date":  firstDayString,
        "end_date":  lastDayString,
        "xero_pay_calendar_id": payCalendarId
    }
    payPeriod = await PayPeriod.findOne(conditionPeriod)
    if(payPeriod == null){
        const newPayPeriod = new PayPeriod({
            company_id: companyId,
            start_date: firstDayString,
            end_date: lastDayString,
            xero_pay_calendar_id: payCalendarId,
            pay_calendar_type: payCycleType,
            type_period: 1,
            created_date: new Date()
        });
        payPeriod = await newPayPeriod.save(); 
    }
  }  
  return  payPeriod
}

/**
 * Assign pay period to employee
 * @param {objectId} companyId - ID of company
 * @param {objectId} staffId - ID of employee
 * @param {objectId} payCalendarId - ID of pay calendar
 * @return {void}
 */
 async function assignPayPeriodToEmployee(companyId, staffId, payCalendarId){
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0)
  const conditionPeriod = {
      "company_id": companyId,
      "start_date":  {$lte: today},
      "end_date":  {$gte: today},
      "xero_pay_calendar_id": payCalendarId
  }
  //Get latest pay period
  const payPeriods = await PayPeriod.find(conditionPeriod).sort({_id:-1}).limit(1)
  if(payPeriods.length > 0){
    let payPeriod = payPeriods[0]
    const conditionPayCalculate = {
        "pay_period_id": payPeriod._id,
        "staff_id": staffId
    }
    //Get pay calculate of employee
    const payCalculatePromise = PayCalculate.findOne(conditionPayCalculate)
    
    const conditionPeriod = {
        "_id": {$ne: payPeriod._id},
        "company_id": companyId,
        "start_date":  {$lte: today},
        "end_date":  {$gte: today}
    }
    //Get all pay periods of employee without period above
    const currentPeriodsPromise = PayPeriod.aggregate([
        {$match : conditionPeriod },
        {$lookup:
        {
            from: "pay_calculates",
            localField: '_id',
            foreignField: 'pay_period_id',
            as: 'pay_calculate'
        }
        },
        {$unwind : "$pay_calculate"},
        {$match : {"pay_calculate.staff_id": staffId}}
    ]);
    
    const [payCalculate, currentPeriods] = await Promise.all([payCalculatePromise, currentPeriodsPromise]);
    //Assign pay period to employee
    if(payCalculate == null){
        const newPayCalculate = new PayCalculate({
            pay_period_id: payPeriod._id,
            staff_id: staffId
        });
        await newPayCalculate.save();
    } 
    let isNewCurrentPayPeriod = new Date(payPeriod.start_date) <= today && today <= new Date(payPeriod.end_date)
    if(currentPeriods.length > 0 && isNewCurrentPayPeriod){
        for(let v = 0; v < currentPeriods.length; v++){
            const p = currentPeriods[v]
            if(p.pay_calculate != null && payPeriod != null){
                //Update deduction to new pay period, only deductions that are not sent back to the payroll system
                await PayDeduction.updateMany({"pay_period_id": p._id, "staff_id": staffId, is_write_back_system: 0}, 
                        { $set: {
                                "pay_period_id": payPeriod._id
                            }
                        });
                const sentDeductionsCountRes = await PayDeduction.countDocuments({"pay_period_id": p._id, "staff_id": staffId, is_write_back_system: 1})
                
                if(sentDeductionsCountRes == 0){
                    //Delete Pay Calculate of that employee when no deductions are sent back to the payroll system
                    await PayCalculate.deleteMany({_id: p.pay_calculate._id});
                }
            }
        }
    }      
  }
}

/**
 * Get pay period which joins with pay calculate by ID
 * @param {objectId} payPeriodId - ID of pay period
 * @return {object} 
 */
 async function getPayPeriodJoinCalculateById(payPeriodId){
  const payPeriods = await PayPeriod.aggregate([
      {$match : { "_id": payPeriodId}},
      {$lookup:
        {
            from: "xero_pay_calendars",
            localField: 'xero_pay_calendar_id',
            foreignField: '_id',
            as: 'pay_cycle'
        }
      },
      {$unwind: "$pay_cycle"},
      {$lookup:
          {
              from: "pay_calculates",
              localField: '_id',
              foreignField: 'pay_period_id',
              as: 'pay_calculates'
          }
      }
    ])
  return payPeriods ? payPeriods[0] : null
}

/**
 * Update pay period with payload
 * @param {objectId} payPeriodId - ID of pay period
 * @param {objectId} payload - data
 * @return {void} 
 */
 async function updatePayPeriod(payPeriodId, payload){
  await PayPeriod.findOneAndUpdate({"_id": payPeriodId}, {$set: payload});
}

/**
 * Get Data to create deduction file
 * @param {objectId} payPeriodId - ID of pay period
 * @return {void} 
 */
 async function getDataToCreateDeductionFile(payPeriodId){
  return await PayCalculate.aggregate([
    {$match: { "pay_period_id" : payPeriodId }},
    {$lookup:
      {
        from: "staffs",
        let : {
                "staff_id": "$staff_id"
                },
        pipeline: [
                        {
                            "$match": {
                              "$expr": {
                                  "$and": [
                                    {
                                        "$eq": ["$_id", "$$staff_id"]
                                    }
                                  ]
                              }
                            }
                        }
                    ],
        as: 'staff'
      },
    },
    {$unwind: "$staff"},
    {$lookup:
            {
            from: "deduction_file_periods",
            let : {
                    "pay_period_id": "$pay_period_id",
                    "staff_id": "$staff_id"
                    },
            pipeline: [
                            {
                                "$match": {
                                "$expr": {
                                    "$and": [
                                    {
                                        "$eq": ["$pay_period_id", "$$pay_period_id"]
                                    }
                                    ]
                                }
                                }
                            },
                            {$lookup:
                                {
                                    from: "deduction_file_staffs",
                                    "let": { 
                                    "staff_id": "$$staff_id",
                                    "deduction_period_id" : "$_id"
                                    },
                                    "pipeline": [
                                            { "$match": { "$expr": { 
                                                "$and": [
                                                    {
                                                        "$eq": [ "$deduction_period_id", "$$deduction_period_id" ]
                                                    },
                                                    {
                                                        "$eq": [ "$staff_id", "$$staff_id" ]
                                                    }
                                                ]
                                            } } }
                                        ],
                                    as: 'deduction_file_staff'
                                }														
                            },
                            {$unwind : "$deduction_file_staff"}
                        ],
            as: 'deduction_file_periods'
            },
        },
    {$addFields: {
                    "amount_deductions_sent": {
                        "$sum": "$deduction_file_periods.deduction_file_staff.deduction_amount"
                    },
                    "fee_deductions_sent": {
                        "$sum": "$deduction_file_periods.deduction_file_staff.deduction_fee"
                    }
                }
    },
    {$match: { "amount_deductions_sent" : {$gt: 0}}},
    {$project : {deduction_file_periods: 0, pay_deductions: 0, astute_rate: 0, xero_salary_earnings_rates:0, working_days_of_week:0} },
    {$sort: { 'staff.fullname' : -1 }}
    ]) 
}

async function getCurrentPayPeriodsByCompanyId(companyId){
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0)

  const conditions = [
    {$match: {
        "company_id": companyId,
        start_date: { $lte: today},
        end_date: { $gte: today}
        }
    },
    {$lookup:
        {
          from: "pay_calculates",
          let : {"pay_period_id": "$_id"},
          pipeline: [
                          {
                            "$match": {
                              "$expr": {
                                "$and": [
                                  {
                                    "$eq": ["$pay_period_id", "$$pay_period_id"]
                                  }
                                ]
                              }
                            }
                          },
                          {$lookup:
                                {
                                    from: "staffs",
                                    "let": { "staff_id": "$staff_id"},
                                    "pipeline": [
                                        { "$match": { 
                                            "$and": [
                                                {  "$expr": { 
                                                    "$and": [
                                                        {
                                                            "$eq": [ "$_id", "$$staff_id" ]
                                                        }
                                                    ]
                                                }}
                                            ]
                                    }}
                                        ],
                                    as: 'staff'
                                }														
                            },
                            {$unwind : "$staff"}
                    ],
          as: 'pay_calculates'
        }
    }
  ]
  const currentPeriods = await PayPeriod.aggregate(conditions);
  return currentPeriods
}

async function getLastPayPeriodsByCurrentPeriods(currentPeriods){
  let lastPeriodIds = Array();
  for (let i = 0; i < currentPeriods.length; i++) {
    let item = currentPeriods[i];
    let startDate = new Date(item.start_date)
    startDate = startDate.addDays(-2)
    let lastPeriod = await PayPeriod.findOne({
        company_id: item.company_id,
        start_date: { $lte: startDate},
        end_date: { $gte: startDate},
        xero_pay_calendar_id: item.xero_pay_calendar_id 
    })
    if(lastPeriod != null){
      lastPeriodIds.push(lastPeriod._id)
    }
  }

  let lastPeriods = Array()
  if(lastPeriodIds.length > 0){
      const conditions = [
        {$match: {
            "_id": { $in: lastPeriodIds }
            }
        },
        {$lookup:
            {
              from: "pay_calculates",
              let : {"pay_period_id": "$_id"},
              pipeline: [
                              {
                                "$match": {
                                  "$expr": {
                                    "$and": [
                                      {
                                        "$eq": ["$pay_period_id", "$$pay_period_id"]
                                      }
                                    ]
                                  }
                                }
                              },
                              {$lookup:
                                    {
                                        from: "staffs",
                                        "let": { "staff_id": "$staff_id"},
                                        "pipeline": [
                                            { "$match": { 
                                                "$and": [
                                                    {  "$expr": { 
                                                        "$and": [
                                                            {
                                                                "$eq": [ "$_id", "$$staff_id" ]
                                                            }
                                                        ]
                                                    }}
                                                ]
                                        }}
                                            ],
                                        as: 'staff'
                                    }														
                                },
                                {$unwind : "$staff"}
                        ],
              as: 'pay_calculates'
            }
        }
      ]
      lastPeriods = await PayPeriod.aggregate(conditions);
  }
  return lastPeriods
}

function monthDiff(d1, d2) {
  var months = d1.getMonth() - d2.getMonth() 
  + (12 * (d1.getFullYear() - d2.getFullYear()));

  if(d1.getDate() < d2.getDate()){
      months--;
  }
  return months;
}

module.exports = {
  getPayPeriods,
  countPayPeriod,
  generatePayPeriodByCycle,
  assignPayPeriodToEmployee,
  getPayPeriodJoinCalculateById,
  updatePayPeriod,
  getDataToCreateDeductionFile,
  getCurrentPayPeriodsByCompanyId,
  getPayPeriodsById,
  getLastPayPeriodsByCurrentPeriods
};