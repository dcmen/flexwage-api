var express = require('express');
var path = require('path');
var cors = require('cors');
var app = express();
var logger = require('morgan');
var cookieParser = require('cookie-parser');
var bodyParser = require('body-parser');
var morgan = require('morgan');
var mongoose = require('mongoose');
var passport = require('passport');
var config = require('./config/config');
const swaggerUi = require('swagger-ui-express');
const swaggerDocument = require('./swagger.json');
const rateLimit = require('express-rate-limit');
const xss = require('xss-clean');
// const logResponseBody = require('./utils/logReqRes');

mongoose.connect(config.DB_URL, {
    useFindAndModify: false,
    useCreateIndex: true,
    useNewUrlParser: true,
    useUnifiedTopology: true
}, async () => {
    await Deputy_Timesheet.syncIndexes()
});

// mongoose.connect(config.DB_URL, { useCreateIndex: true, useNewUrlParser: true, useUnifiedTopology: true, useFindAndModify: false });

var cashDRoutes = require('./routes/cashDRoutes');
var usersRoutes = require('./routes/usersRoutes');
var usersV2Routes = require('./routes/usersV2Routes');
var systemsRoutes = require('./routes/systemRoutes');
var retailerRoutes = require('./routes/retailerRoutes');
var utilRoutes = require('./routes/utilRoutes');
const mumbaRoutes = require('./routes/mumbaRoutes');
var loadFileRoutes = require('./routes/loadFileRoutes');
const healthCheckRoutes = require("./routes/healthCheckRoutes");
const Deputy_Timesheet = require("./models/deputy_timesheet");

app.use("/", healthCheckRoutes);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

app.use(express.static(path.resolve("./", config.PUBLIC_SHARED_FILES_URL)));
app.use('/public', express.static(path.resolve("./", config.PUBLIC_SHARED_FILES_URL)));

app.set('views', path.resolve("./", 'views'));
app.set('view engine', 'jade');

app.use(logger('dev'));
app.use(express.json({limit: '50mb'}));
app.use(express.urlencoded({limit: '50mb', extended: true}));
app.use(cookieParser());
app.use(morgan('dev'));
app.use(passport.initialize());

app.use(xss());

// Rate limiting
const limiter = rateLimit({
    windowMs: 0.5 * 60 * 1000, // 1 mins
    max: 100,
    message: "Too many request from this IP, please try again after an hour"
});
app.use(limiter);

var whitelist = ['https://cashd.com.au','https://cashd.net.au']

app.use((req, res, next) => {
    let origin = req.get('origin');
    let theOrigin = (whitelist.indexOf(origin) >= 0) ? origin : whitelist[0];

    res.header("Access-Control-Allow-Origin", theOrigin);
    res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, x-api-key");
    res.header("Access-Control-Allow-Methods", "POST")
    next();
});

// app.use(logResponseBody);

app.use('/api/timesheets', cashDRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/systems', systemsRoutes);
app.use('/api/mumba', mumbaRoutes);
app.use('/api', utilRoutes);
app.use('/api', cors(), retailerRoutes);
app.use('/', loadFileRoutes)
app.use('/v2/api/users', usersV2Routes);

app.get('/', function (req, res) {
    return res.status(400).json({result: "OK"})
});

// catch 404 and forward to error handler
app.use(function (req, res, next) {
    var err = new Error('Not Found');
    err.status = 404;
    next(err);
});

// error handler general
app.use(function (err, req, res, next) {
    return res.status(404).send({success: false, msg: 'Not Found API.'});
});

module.exports = app;
