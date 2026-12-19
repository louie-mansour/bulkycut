// Picked up automatically by the pino-pretty CLI that `npm run dev` pipes into.
// `npm start` doesn't pipe, so it still writes JSON.

/** @type {import("pino-pretty").PrettyOptions} */
module.exports = {
  translateTime: "SYS:HH:MM:ss.l",
  // Hides these from the line header only; messageFormat still receives them, so RESERVED_KEYS skips them too.
  ignore: "pid,hostname",
  // messageFormat draws the fields itself; without this pino-pretty would repeat them on separate lines.
  hideObject: true,
  messageFormat: formatLine,
};

function formatLine(log, messageKey, _levelLabel, { colors }) {
  const fields = Object.entries(log)
    .filter(([key]) => !RESERVED_KEYS.has(key) && key !== messageKey)
    .map(([key, value]) => colorFor(key, colors)(`${key}=${formatValue(value)}`));
  const line = [log[messageKey], ...fields].filter((part) => part !== undefined).join(" ");
  return log.err ? `${line}\n${colors.red(errorText(log.err))}` : line;
}

// hideObject would otherwise swallow the stack trace.
function errorText(err) {
  return err.stack ?? JSON.stringify(err);
}

function formatValue(value) {
  if (typeof value === "string" && !/[\s"=]/.test(value)) return value;
  return JSON.stringify(value);
}

// Hashing the key keeps each field the same colour on every line.
function colorFor(key, colors) {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return colors[PALETTE[hash % PALETTE.length]];
}

const RESERVED_KEYS = new Set(["level", "time", "pid", "hostname", "err"]);

// Cyan is pino-pretty's message colour and red is kept for errors.
const PALETTE = ["green", "yellow", "blue", "magenta", "greenBright", "yellowBright", "blueBright", "magentaBright"];
