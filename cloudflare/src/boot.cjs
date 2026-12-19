'use strict';
const dbm = require('./db');
const wallet = require('./wallet');
const { createApp } = require('./app');

wallet.init();
createApp().listen(3000);
module.exports = { dbm };
