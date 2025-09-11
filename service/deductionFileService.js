const mongoose = require("mongoose");
const PayPeriodService = require("./payPeriodService");
const DeductionFilePeriodService = require("./deductionFilePeriodService");
const DeductionService = require("./deductionService");
const StaffService = require("./staffService");
const path = require("path");
const { PRIVATE_SHARED_FILES_URL } = require("../config/config");
const deductionFileController = require("../controllers/deductionFileController");
const Excel = require("exceljs");
const fs = require("fs");
const dateFormat = require("dateformat");
const {toFixedNoRounding} = require('../utilities/utils.js');
const PayCalculateModel = require("../models/pay_calculate");

/**
 * Run deduction file of Astute system
 * @param {object} company - company object
 * @param {string} payPeriodId - ID of pay period
 * @param {bool} isPreventWithdrawals - prevent withdrawal after run deductions file
 * @param {string} isRunByScheduler - checking run deduction files by scheduler
 * @return {object}
 */
async function runDeductionsBackToAstute(
  company,
  payPeriodId,
  isPreventWithdrawals,
  isRunByScheduler = false
) {
  let arraysEmployeesFail = new Array();
  if (company != null) {
    const currentPeriod = await PayPeriodService.getPayPeriodJoinCalculateById(
      payPeriodId
    );
    if (currentPeriod != null) {
      if (isRunByScheduler) {
        if (currentPeriod.is_scheduler_run_deduction == true) {
          return;
        }
        await PayPeriodService.updatePayPeriod(currentPeriod._id, {
          is_scheduler_run_deduction: true,
        });
      }
      const deductionFilePeriod =
        await DeductionFilePeriodService.createDeductionFilePeriod(
          currentPeriod._id,
          0
        );

      let deductionTotalAmount = 0;

      for (var i = 0; i < currentPeriod.pay_calculates.length; i++) {
        let currentPayCalculate = currentPeriod.pay_calculates[i];
        const payDeductions =
          await DeductionService.getUnsentPayDeductionsByStaff(
            currentPayCalculate.staff_id,
            currentPeriod._id
          );

        //Calculate amount, fee, total
        let totalAmount = 0;
        let amount = 0;
        let fee = 0;
        for (let m = 0; m < payDeductions.length; m++) {
          totalAmount += toFixedNoRounding(+payDeductions[m].deduction.total_deduction);
          amount += +payDeductions[m].deduction.amount;
          fee += toFixedNoRounding(+payDeductions[m].deduction.fee_amount);
        }
        let staff = await StaffService.getStaffById(
          currentPayCalculate.staff_id
        );

        if (totalAmount > 0) {
          //Create deduction file for staff
          let deductionFileStaff =
            await DeductionFilePeriodService.createDeductionFileStaff(
              deductionFilePeriod._id,
              staff._id,
              `${staff.first_name} ${staff.last_name}`,
              amount,
              fee,
              totalAmount,
              company.is_monoova_live_mode
            );

          deductionTotalAmount += totalAmount;

          //Update flag which is written back to payroll system
          const payDeductionIds = new Array();
          for (let s = 0; s < payDeductions.length; s++) {
            payDeductionIds.push(payDeductions[s]._id);
          }
          await DeductionService.updatePayDeductionByIds(payDeductionIds, {
            is_write_back_system: 1,
          });
        }
      }

      await DeductionFilePeriodService.updateDeductionFilePeriodById(
        deductionFilePeriod._id,
        { deduction_total_amount: deductionTotalAmount }
      );

      //Create Deduction File
      let sharedFolderPath = path.resolve("./", PRIVATE_SHARED_FILES_URL);
      let parentFolder = `/files/excel/deductions/` + company.id;
      if (!fs.existsSync(`${sharedFolderPath}${parentFolder}`)) {
        fs.mkdirSync(`${sharedFolderPath}${parentFolder}`, { recursive: true });
      }
      let fileName =
        "Deduction_File_" +
        currentPeriod._id.toString() +
        "_" +
        new Date().toISOString().replace(/T/, "_").replace(/\..+/, "") +
        "_GMT+00";
      let excelPath =
        parentFolder +
        "/" +
        fileName.replace(":", "").replace(":", "") +
        ".xlsx";

      let writeStream = fs.createWriteStream(`${sharedFolderPath}${excelPath}`);

      const workbook = new Excel.Workbook();
      const worksheet = workbook.addWorksheet("Data");
      worksheet.mergeCells("A1:K3");
      worksheet.mergeCells("A4:K4");

      const payPeriodInfo =
        dateFormat(new Date(currentPeriod.start_date).toISOString(), "dd/mm") +
        " - " +
        dateFormat(new Date(currentPeriod.end_date).toISOString(), "dd/mm");

      //Add Title
      worksheet.getCell("A4").value = "Astute Deductions";
      worksheet.getCell("A4").alignment = {
        vertical: "middle",
        horizontal: "center",
      };

      const header = [
        "No",
        "First Name",
        "Last Name",
        "Business Unit",
        "Astute ID",
        "Employee ID",
        "Capital",
        "Fee",
        "Pay Cycle Period",
        "Pay Cycle Type",
        "Pay Cycle ID",
        "Date Time",
      ];
      //Add headers
      const headerRow = worksheet.addRow(header);

      // Add the data
      const payCalculates = await PayPeriodService.getDataToCreateDeductionFile(
        currentPeriod._id
      );
      //Get business unit
      const businessUnits = await StaffService.getBusinessUnitsByCompanyId(company.id)

      let number = 6;
      let no = 1;
      payCalculates.forEach((item) => {
        worksheet.getCell(`A${number}`).value = no;
        worksheet.getCell(`A${number}`).alignment = {
          vertical: "middle",
          horizontal: "center",
        };
        worksheet.getCell(`B${number}`).value = item.staff.first_name;
        worksheet.getCell(`C${number}`).value = item.staff.last_name;

        let businessUnitEmployee = businessUnits.find((it) => it.id == item.staff.business_unit_id)
        if(businessUnitEmployee != null && businessUnitEmployee != undefined ){
          worksheet.getCell(`D${number}`).value = businessUnitEmployee.name;
        } else {
          worksheet.getCell(`D${number}`).value = "N/A";
        }

        worksheet.getCell(`E${number}`).value = item.staff.system_employee_id;
        worksheet.getCell(`F${number}`).value = item.staff._id.toString();
        worksheet.getCell(`G${number}`).value = parseFloat(
          item.amount_deductions_sent.toFixed(2)
        );
        worksheet.getCell(`G${number}`).numFmt = "$#,##0.00;[Red]-$#,##0.00";
        worksheet.getCell(`H${number}`).value = parseFloat(
          item.fee_deductions_sent.toFixed(2)
        );
        worksheet.getCell(`H${number}`).numFmt = "$#,##0.00;[Red]-$#,##0.00";
        worksheet.getCell(`I${number}`).value =
          dateFormat(
            new Date(currentPeriod.start_date).toISOString(),
            "dd/mm/yyyy"
          ) +
          " - " +
          dateFormat(
            new Date(currentPeriod.end_date).toISOString(),
            "dd/mm/yyyy"
          );
        worksheet.getCell(`J${number}`).value = currentPeriod.pay_cycle.Name;
        worksheet.getCell(`K${number}`).value =
          currentPeriod.pay_cycle.PayrollCalendarID;
        worksheet.getCell(`L${number}`).value = dateFormat(
          new Date().toISOString(),
          "dd/mm/yyyy"
        );
        number++;
        no++;
      });

      worksheet.getColumn(1).width = 5;
      worksheet.getColumn(2).width = 15;
      worksheet.getColumn(2).alignment = {
        vertical: "middle",
        horizontal: "center",
      };
      worksheet.getColumn(3).width = 20;
      worksheet.getColumn(3).alignment = {
        vertical: "middle",
        horizontal: "center",
      };
      worksheet.getColumn(4).width = 17;
      worksheet.getColumn(4).alignment = {
        vertical: "middle",
        horizontal: "center",
      };
      worksheet.getColumn(5).width = 13;
      worksheet.getColumn(5).alignment = {
        vertical: "middle",
        horizontal: "center",
      };
      worksheet.getColumn(6).width = 28;
      worksheet.getColumn(6).alignment = {
        vertical: "middle",
        horizontal: "center",
      };
      worksheet.getColumn(7).width = 15;
      worksheet.getColumn(7).alignment = {
        vertical: "middle",
        horizontal: "center",
      };
      worksheet.getColumn(8).width = 15;
      worksheet.getColumn(8).alignment = {
        vertical: "middle",
        horizontal: "center",
      };
      worksheet.getColumn(9).width = 30;
      worksheet.getColumn(9).alignment = {
        vertical: "middle",
        horizontal: "center",
      };
      worksheet.getColumn(10).width = 20;
      worksheet.getColumn(10).alignment = {
        vertical: "middle",
        horizontal: "center",
      };
      worksheet.getColumn(11).width = 20;
      worksheet.getColumn(11).alignment = {
        vertical: "middle",
        horizontal: "center",
      };
      worksheet.getColumn(12).width = 20;
      worksheet.getColumn(12).alignment = {
        vertical: "middle",
        horizontal: "center",
      };

      worksheet.getRow(4).height = 20;
      worksheet.getRow(4).alignment = {
        vertical: "middle",
        horizontal: "center",
      };

      worksheet.eachRow((row) => {
        row.font = {
          size: 10,
          name: "Arial",
          family: 2,
        };
      });

      worksheet.getCell("A4").font = {
        size: 18,
        color: { argb: "000000" },
        name: "Arial",
      };
      worksheet.getRow(4).height = 25;
      worksheet.getRow(5).height = 18;

      headerRow.eachCell((cell) => {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF4285f4" },
        };
        cell.border = {
          top: { style: "thin" },
          left: { style: "thin" },
          bottom: { style: "thin" },
          right: { style: "thin" },
        };
        cell.font = {
          name: "Arial",
          size: 10,
          color: { argb: "FFFFFFFF" },
          bold: true,
        };
        cell.alignment = { vertical: "middle", horizontal: "center" };
      });

      worksheet.getCell("A1").value = {
        richText: [
          {
            font: {
              size: 11,
              color: { argb: "000000" },
              name: "Arial",
              family: 2,
              scheme: "minor",
            },
            text: "  Company: "
          },
          {
            font: {
              bold: true,
              size: 11,
              color: { argb: "000000" },
              name: "Arial",
              family: 2,
              scheme: "minor",
            },
            text: company.company_name + "\r\n",
          },
          {
            font: {
              size: 11,
              color: { argb: "000000" },
              name: "Arial",
              family: 2,
              scheme: "minor",
            },
            text: "  Pay Period: ",
          },
          {
            font: {
              bold: true,
              size: 11,
              color: { argb: "000000" },
              name: "Arial",
              family: 2,
              scheme: "minor",
            },
            text: payPeriodInfo + "\r\n",
          },
          {
            font: {
              size: 11,
              color: { argb: "000000" },
              name: "Arial",
              family: 2,
              scheme: "minor",
            },
            text: "  Report Date: ",
          },
          {
            font: {
              bold: true,
              size: 11,
              color: { argb: "000000" },
              name: "Arial",
              family: 2,
              scheme: "minor",
            },
            text: dateFormat(new Date().toISOString(), "dd/mm/yyyy"),
          },
        ],
      };
      worksheet.getRow(1).height = 18;
      worksheet.getRow(2).height = 18;
      worksheet.getRow(3).height = 18;
      worksheet.getCell("A1").alignment = { vertical: 'middle', indent: 125, wrapText: true };

      await workbook.xlsx.write(writeStream);

      if(currentPeriod.deduction_file_path != null){
            try {
                if (fs.existsSync(`${sharedFolderPath}${currentPeriod.deduction_file_path}`)){
                    fs.unlinkSync(`${sharedFolderPath}${currentPeriod.deduction_file_path}`);
                }
            } catch (ex){
                console.log("Cannot delete deduction file!")
            }
      }
      //Send mail by Scheduler
      if(isRunByScheduler){
          const employers = await StaffService.getEmployersJoinUser(company._id)
          if(employers.length > 0){
              //Send mail to employers
              let payPeriodString = '[Pay Period ' + new Date(currentPeriod.start_date).toISOString().substr(0,10).replace(/-/g, "/") + " - " + new Date(currentPeriod.end_date).toISOString().substr(0,10).replace(/-/g, "/") + ']'
              let subject = payPeriodString + ' Deduction files sent successfully'
              let isSuccess = true
              if(arraysEmployeesFail.length > 0){
                  subject = payPeriodString + ' URGENT: Deduction File error'
                  isSuccess = false
              }
              let emails = new Array()
              for(let s = 0; s < employers.length; s++){
                  if(emails.indexOf(employers[s].user.email) == -1){
                      emails.push(employers[s].user.email)
                      await deductionFileController.sendMailDeductionFileByScheduler(employers[s].user.email, subject, employers[s].user.fullname, isSuccess, deductionTotalAmount, arraysEmployeesFail)
                  }
              }
          }
      }
      //Check and send DD Repayment alert
      if (company.deduction_repayment_type === "DIRECT_DEBIT_BY_APPROVAL" || company.deduction_repayment_type === "DIRECT_DEBIT_AUTO_PAY") {
          //Only allow sending when pay period prevented employee's withdrawal
          if(arraysEmployeesFail.length == 0 && isPreventWithdrawals){
              await deductionFileController.sendDDRepaymentAlert(company._id, currentPeriod._id)
          }
      }

      await PayPeriodService.updatePayPeriod(currentPeriod._id, {deduction_file_path: excelPath, is_write_deductions_back_system: true, write_deductions_date: new Date(), is_prevent_withdrawals: isPreventWithdrawals})
    }
  }
  return arraysEmployeesFail;
}

/**
 * Get Deduction Report
 * @param {string} payPeriodId - ID of pay period
 * @param {bool} page - current page which you want to fetch the data
 * @param {string} pageSize - number of items per a page
 * @return {array}
 */
async function getDeductionReport(payPeriodId, page, pageSize){
  let deductions = await PayCalculateModel.aggregate([
                            {$match: {"pay_period_id" : payPeriodId}},
                            {$lookup:
                                {
                                  from: "staffs",
                                  let : {
                                      "staff_id": "$staff_id"
                                    },
                                  pipeline: [
                                                { "$match": { "$expr": { 
                                                                    "$and": [ { "$eq": [ "$_id", "$$staff_id" ] } ]
                                                                  } 
                                                              } 
                                                },
                                                {$lookup:
                                                    {
                                                        from: "business_units",
                                                        "let": { "business_unit_id": "$business_unit_id"},
                                                        "pipeline": [
                                                                { "$match": { "$expr": { 
                                                                    "$and": [
                                                                        {
                                                                            "$eq": [ "$_id", "$$business_unit_id" ]
                                                                        }
                                                                    ]
                                                                } } }
                                                            ],
                                                        as: 'business_unit'
                                                    }														
                                                },
                                                { $unwind: {
                                                            path: "$business_unit",
                                                            preserveNullAndEmptyArrays: true,
                                                    } 
                                                }
                                            ],
                                  as: 'staff'
                                },
                            },
                            {$unwind : "$staff"},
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
                                  "firstName" : "$staff.first_name",
                                  "lastName" : "$staff.last_name",
                                  "businessUnit" : "$staff.business_unit.name",
                                  "astuteEmployeeId" : "$staff.system_employee_id",
                                  "cashdEmployeeId" : "$staff._id",
                                  "total": {
                                      "$sum": "$deduction_file_periods.deduction_file_staff.deduction_total_amount"
                                  },
                                  "fee": {
                                      "$sum": "$deduction_file_periods.deduction_file_staff.deduction_fee"
                                  },
                                  "capital": {
                                      "$sum": "$deduction_file_periods.deduction_file_staff.deduction_amount"
                                  }
                              }
                            },
                            {$match: {"total" : { "$gt" : 0 }}},
                            {$project : {id : -1, firstName: 1, lastName: 1, astuteEmployeeId: 1, cashdEmployeeId: 1, total: 1, fee: 1, capital: 1, businessUnit: 1 } },
                            {$sort: { 'staff.fullname' : -1 }},
                            {$skip: page * pageSize},
                            {$limit: pageSize}
                ]);

    return deductions;
}

module.exports = {
  runDeductionsBackToAstute,
  getDeductionReport
};
