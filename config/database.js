const config = require('../config/config');
module.exports = {
  'SECRET_KEY': config.JWT_SECRET_KEY,
  'DB_URL': config.DB_URL,
  'REFRESH_SECRET_KEY': config.JWT_REFRESH_SECRET_KEY
};
