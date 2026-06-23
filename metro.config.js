// Default Expo Metro config. Extend here if the doctor app ever needs custom
// resolvers or transformers — for now we opt into the Expo defaults explicitly.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

module.exports = config;
