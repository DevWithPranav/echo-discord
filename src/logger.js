import winston from "winston";
import fs from "fs";
import "winston-daily-rotate-file";
import { botConfig } from "./bot/config.js";

// Everything here comes from `logging` in config/bot.yml.
const { level, directory, console: toConsole, files, serviceName } = botConfig.logging;

// Define custom levels
const customLevels = {
  levels: {
    error: 0,
    warn: 1,
    info: 2,
    http: 3,
    verbose: 4,
    debug: 5,
    silly: 6,
  },
  colors: {
    error: "red",
    warn: "yellow",
    info: "green",
    http: "magenta",
    verbose: "cyan",
    debug: "blue",
    silly: "gray",
  },
};

winston.addColors(customLevels.colors);

// Format for file logging
const fileFormat = winston.format.combine(
  winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
  winston.format.errors({ stack: true }),
  winston.format.json()
);

// Format for console
const consoleFormat = winston.format.combine(
  winston.format.colorize({ all: true }),
  winston.format.printf(({ timestamp, level, message, stack, ...meta }) => {
    const metaString = Object.keys(meta).length
      ? JSON.stringify(meta, null, 2)
      : "";
    return `${timestamp ? `[${timestamp}]` : ""} ${level}: ${stack || message} ${
      metaString || ""
    }`;
  })
);

const transports = [];

if (files.enabled) {
  fs.mkdirSync(directory, { recursive: true });

  const rotatingFile = (filename, fileLevel) =>
    new winston.transports.DailyRotateFile({
      dirname: directory,
      filename,
      datePattern: "YYYY-MM-DD",
      zippedArchive: true,
      maxSize: files.maxSize,
      maxFiles: `${files.maxDays}d`,
      level: fileLevel,
      format: fileFormat,
    });

  transports.push(rotatingFile("app-%DATE%.log", "info"), rotatingFile("error-%DATE%.log", "error"));
}

if (toConsole) {
  transports.push(
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.timestamp({ format: "HH:mm:ss" }),
        consoleFormat
      ),
    })
  );
}

// Both outputs switched off: keep winston quiet instead of warning about missing transports.
if (transports.length === 0) transports.push(new winston.transports.Console({ silent: true }));

const logger = winston.createLogger({
  levels: customLevels.levels,
  level,
  defaultMeta: {
    service: serviceName,
    pid: process.pid,
    env: process.env.NODE_ENV || "development",
  },
  transports,
});

export default logger;
