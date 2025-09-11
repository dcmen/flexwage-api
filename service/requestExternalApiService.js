const request = require("request");
const ApiError = require('../utilities/ApiError.js');

/**
 * RequestExternalApiService is a Singleton that is responsible for
 * the call Api functionalities.
 * Methods this class provides:
 *      - get
 *      - post
 * */
class RequestExternalApiService {
  static #instance;

  /**
   * Static method to get single instance of this class.
   * This method is not thread-safe. If multiple processes
   * call it at the same time, multiple instances might be
   * created
   * @return {RequestExternalApiService}
   */

  static getInstance() {
    if (!RequestExternalApiService.#instance) {
      RequestExternalApiService.#instance = new RequestExternalApiService();
    }
    return RequestExternalApiService.#instance;
  }

  async call(options){
    const result = await new Promise((resolve, reject) => {
        request(options, function (error, res, body) {
            if (!error && (res?.statusCode == 200 || res?.statusCode == 201)) {
                resolve(body);
            } else {
              reject(new ApiError(res?.statusMessage || "", res?.statusCode || "",  ""))
            }
        });
    }).catch((error) => {
        throw error
    });

    return result
  }

  async get(path, headers) {
    const options = {
        method: "GET",
        url: path,
        headers: headers,
        json: true
    }
    return await this.call(options);
  }
  
  async post(path, headers, body, isSetRejectUnauthorized = false) {
    const options = {
        method: "POST",
        url: path,
        headers: headers,
        body: body,
        json: true
    };

    if(isSetRejectUnauthorized == true){
      options["rejectUnauthorized"] = false
    }

    return await this.call(options);
  }

}

module.exports = RequestExternalApiService;
