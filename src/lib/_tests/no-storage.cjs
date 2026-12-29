// Stands in for expo-sqlite in tests: nothing saved, nothing kept.
module.exports = { default: { getItemSync: () => null, setItemAsync: async () => {} }, __esModule: true };
