/* eslint-env node */
/* global module, require */

const { createDefaultPreset } = require("ts-jest");

const tsJestTransformCfg = createDefaultPreset().transform;

/** @type {import("jest").Config} */
module.exports = {
  preset: "ts-jest",

  testEnvironment: "node",

  transform: {
    ...tsJestTransformCfg,
  },

  roots: ["<rootDir>/src"],

  testMatch: ["**/__tests__/**/*.test.ts"],

  moduleFileExtensions: ["ts", "js", "json"],

  setupFiles: ["<rootDir>/jest.setup.ts"],

  clearMocks: true,

  verbose: true,

  testTimeout: 120000,
};