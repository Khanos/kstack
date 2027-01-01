export const SECRET_PATTERNS = [
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-(ant-|proj-|or-v1-)?(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{24,}/,
  /\bgh[pousr]_[A-Za-z0-9]{36,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/,
];

const BEARER_TOKEN_RE = /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi;
const URL_BASIC_AUTH_RE = /(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi;
const SENSITIVE_ASSIGNMENT = /\b(api[_-]?key|access[_-]?token|auth[_-]?token|token|secret|password)\s*([=:])\s*["']?[^\s"']{8,}/gi;

export function redactSecrets(text) {
  let redacted = String(text || '');
  for (const pattern of SECRET_PATTERNS) {
    redacted = redacted.replace(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`), '[REDACTED]');
  }
  redacted = redacted.replace(BEARER_TOKEN_RE, 'Bearer [REDACTED]');
  redacted = redacted.replace(URL_BASIC_AUTH_RE, '$1[REDACTED]@');
  return redacted.replace(SENSITIVE_ASSIGNMENT, (_m, key, sep) => `${key}${sep}[REDACTED]`);
}

export function redactSensitiveText(text) {
  return redactSecrets(text).replace(/\/(?:Users|home)\/[A-Za-z][\w.-]*\//g, '/[REDACTED]/');
}
