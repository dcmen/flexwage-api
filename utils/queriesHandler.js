let findOneData = async (model, criteria, project, options) => {
    return model.findOne(criteria, project, options)
}

let saveData = async (model, data, options) => {
    return new model(data).save(options);
}

let findAndUpdate = async (model, conditions, update, options) => {
    return model.findOneAndUpdate(conditions, update, options);
};

let update = async (model, conditions, update, options) => {
    return model.updateMany(conditions, update, options);
};

module.exports = {
    findOneData,
    findAndUpdate,
    saveData,
    update
}