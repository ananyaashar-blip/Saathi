// A missing API key is an expected state, not a crash: the app starts without keys
// and tells the person which key to add.
export class KeyNotSetError extends Error {
  constructor(service, envVar) {
    super(`${service} key not set. Add ${envVar} to your .env file.`);
    this.name = 'KeyNotSetError';
    this.code = 'key_not_set';
    this.service = service;
    this.envVar = envVar;
    this.status = 503;
  }
}

export class ProviderError extends Error {
  constructor(service, status, detail) {
    super(`${service} request failed (${status})${detail ? ': ' + detail : ''}`);
    this.name = 'ProviderError';
    this.code = 'provider_error';
    this.service = service;
    this.status = status >= 400 && status < 600 ? (status === 401 || status === 403 ? 502 : status) : 502;
  }
}

export function toErrorBody(err) {
  return {
    error: err.code || 'server_error',
    service: err.service || null,
    envVar: err.envVar || null,
    message: err.message || 'Something went wrong.'
  };
}
