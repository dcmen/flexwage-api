const Enum = require('enum');

const WithdrawalStatus = new Enum({ PENDING: 'PENDING', PAID: 'PAID'});

module.exports = { WithdrawalStatus };
