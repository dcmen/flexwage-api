const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const schema = new Schema({
    user_id: { 
        type: Schema.Types.ObjectId,
        required: true 
    },
    name: {
        type: String,
        required: true
    },
    description: {
        type: String,
    },
    logo_uri: {
        type: String
    },
    redirect_uri: {
        type: String,
        required: true
    },
    client_secret: {
        type: String,
        required: true
    }
});

module.exports = mongoose.model('Client', schema);
