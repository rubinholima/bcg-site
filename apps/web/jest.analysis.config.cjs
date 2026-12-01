const path = require("path");

module.exports = {
  rootDir: path.join(__dirname, "src"),
  testRegex: "analysis-studio-100\\.spec\\.ts$",
  testEnvironment: "node",
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/$1",
  },
  transform: {
    "^.+\\.ts$": [
      "ts-jest",
      { tsconfig: path.join(__dirname, "tsconfig.json") },
    ],
  },
};
