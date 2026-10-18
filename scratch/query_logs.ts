import fs from "fs";
const logFile = fs.readFileSync("/Users/ayush/.gemini/antigravity-ide/brain/b2b433cb-75d6-41d8-b4b1-77ec38ff52bc/.system_generated/tasks/task-270.log", "utf8");
const lines = logFile.split("\n");
const latestLogs = lines.slice(-200);
console.log(latestLogs.join("\n"));
