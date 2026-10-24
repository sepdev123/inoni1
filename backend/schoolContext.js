const { AsyncLocalStorage } = require('node:async_hooks');

const schoolContext = new AsyncLocalStorage();

function runWithSchoolContext(context, callback) {
  return schoolContext.run(context, callback);
}

function getSchoolContext() {
  return schoolContext.getStore() || { authenticated: false };
}

module.exports = { getSchoolContext, runWithSchoolContext };
