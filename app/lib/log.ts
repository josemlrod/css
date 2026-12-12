type Details = Record<string, unknown>;

export function logEvent(event: string, details: Details = {}) {
  console.log(JSON.stringify({ level: 'info', event, ...details }));
}

export function logError(event: string, error: unknown, details: Details = {}) {
  console.error(
    JSON.stringify({
      level: 'error',
      event,
      ...details,
      error:
        error instanceof Error
          ? { name: error.name, message: error.message, stack: error.stack }
          : { message: String(error) },
    }),
  );
}
