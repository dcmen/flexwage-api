var fs = require("fs");
const path = require('path');

const convertToTemplateFromFile = (filePath, _employer_name_, _warning_threshold_)=>{
    if (fs.existsSync(filePath)){
        let content = fs.readFileSync(filePath, 'ascii');
        let result = eval('`' + content + '`')
        return result
    }
    return null
}

const getFilePathInShareFolder = async (folderName, fileName) => {
    const privateSharedFolderPath = path.resolve("./", folderName)
    if (!fs.existsSync(privateSharedFolderPath)){
        fs.mkdirSync(privateSharedFolderPath, { recursive: true });
    }
    return `${privateSharedFolderPath}${fileName}`
}

const readJsonFile = async (filePath) => {
    if (fs.existsSync(filePath)){
        const data = fs.readFileSync(filePath);
        try {
            return JSON.parse(data)
        } catch (e) {
            console.log(e);
        }
    }
    return {}
}

const writeJsonFile = async (filePath, jsonData) => {
    try {
        fs.writeFileSync(filePath, JSON.stringify(jsonData), 'utf8');
    } catch (e) {
        console.log(e);
    }
}

module.exports = {convertToTemplateFromFile, getFilePathInShareFolder, readJsonFile, writeJsonFile};