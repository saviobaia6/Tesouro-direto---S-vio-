export type LogLevel = "info" | "warn" | "error";

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  module: string;
  message: string;
  meta?: Record<string, unknown>;
}

const recentLogs: LogEntry[] = [];
const MAX_LOGS = 200;

export function logEvent(
  level: LogLevel,
  module: string,
  message: string,
  meta?: Record<string, unknown>
): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    module,
    message,
    meta,
  };
  recentLogs.unshift(entry);
  if (recentLogs.length > MAX_LOGS) {
    recentLogs.length = MAX_LOGS;
  }

  const metaSuffix = meta ? ` ${JSON.stringify(meta)}` : "";
  const formatted = `[${entry.timestamp}] [${level.toUpperCase()}] [${module}] ${message}${metaSuffix}`;
  if (level === "error") {
    console.error(formatted);
  } else if (level === "warn") {
    console.warn(formatted);
  } else {
    console.log(formatted);
  }
}

export function getRecentLogs(limit = 50): LogEntry[] {
  return recentLogs.slice(0, Math.max(1, Math.min(limit, MAX_LOGS)));
}
