type Level = "debug" | "info" | "warn" | "error";

const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export type Logger = {
  debug: (msg: string, meta?: unknown) => void;
  info: (msg: string, meta?: unknown) => void;
  warn: (msg: string, meta?: unknown) => void;
  error: (msg: string, meta?: unknown) => void;
};

/**
 * Minimal structured logger that always writes to stderr, keeping stdout clean
 * for any future stdio use and avoiding interference with the HTTP transport.
 */
export function createLogger(level: Level): Logger {
  const min = ORDER[level];
  const log = (lvl: Level, msg: string, meta?: unknown) => {
    if (ORDER[lvl] < min) return;
    const line =
      meta === undefined
        ? `[${lvl}] ${msg}`
        : `[${lvl}] ${msg} ${typeof meta === "string" ? meta : JSON.stringify(meta)}`;
    process.stderr.write(`${line}\n`);
  };
  return {
    debug: (m, meta) => log("debug", m, meta),
    info: (m, meta) => log("info", m, meta),
    warn: (m, meta) => log("warn", m, meta),
    error: (m, meta) => log("error", m, meta),
  };
}
