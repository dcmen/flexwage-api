
const toFixedNoRounding = (number, digits = 2) => {
  var numS = number.toString(),
      decPos = numS.indexOf('.'),
      substrLength = decPos == -1 ? numS.length : 1 + decPos + digits,
      trimmedResult = numS.substr(0, substrLength),
      finalResult = isNaN(trimmedResult) ? 0 : trimmedResult;

    return parseFloat(finalResult);
};

const encodeBase64 = (value) => {
  return Buffer.from(value).toString('base64');
};

const decodeBase64 = (value) => {
  return Buffer.from(value, 'base64').toString('ascii');
};

const delay = (milliSeconds) => {
  return new Promise((resolve) => {
    setTimeout(resolve, milliSeconds);
  });
};

module.exports = {toFixedNoRounding, encodeBase64, decodeBase64, delay};