import { existsSync, readFileSync } from "node:fs";
import { describeLatency } from "./latencyReport.js";

const logFile = process.argv[2] ?? "logs/dev.jsonl";
if (!existsSync(logFile)) {
  console.error(`No log file at ${logFile}. \`npm run dev\` writes logs/dev.jsonl.`);
  process.exit(1);
}
console.log(describeLatency(readFileSync(logFile, "utf8")));
