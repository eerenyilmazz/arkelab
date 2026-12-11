// The app shows local notifications only (scheduled on the phone, as the free Apple team allows): Apple push is
// never used, so its entitlement is kept out of the build, where a free team could not sign it. Replies are
// checked in iOS background app refreshes (modules/arkelab-replies), which need the fetch mode and the task id.
const { withEntitlementsPlist, withInfoPlist } = require("expo/config-plugins");

module.exports = function withLocalNotifications(config) {
  config = withEntitlementsPlist(config, (mod) => {
    delete mod.modResults["aps-environment"];
    return mod;
  });
  return withInfoPlist(config, (mod) => {
    const add = (key, value) => { mod.modResults[key] = [...new Set([...(mod.modResults[key] || []), value])]; };
    add("UIBackgroundModes", "fetch");
    // Kept awake by silent audio while an agent writes (see modules/arkelab-replies).
    add("UIBackgroundModes", "audio");
    add("BGTaskSchedulerPermittedIdentifiers", "lab.arke.mobile.replies");
    return mod;
  });
};
