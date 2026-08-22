module.exports = {
  preset: "jest-expo",
  testMatch: ["**/__tests__/**/*.test.@(ts|tsx)", "**/*.test.@(ts|tsx)"],
  testPathIgnorePatterns: ["/node_modules/", "/ios/", "/android/"],
};
