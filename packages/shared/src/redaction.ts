export const REDACTED_PLACEHOLDER = '[REDACTED_SECRET]';

export interface SecretPattern {
  id: string;
  label: string;
  regex: RegExp;
}

export const SECRET_PATTERNS: SecretPattern[] = [
  {
    id: 'github-pat',
    label: 'GitHub Personal Access Token',
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,255}\b/g,
  },
  {
    id: 'github-fine-pat',
    label: 'GitHub Fine-Grained Token',
    regex: /\bgithub_pat_[A-Za-z0-9_]{22,255}\b/g,
  },
  {
    id: 'aws-access-key',
    label: 'AWS Access Key ID',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    id: 'google-api-key',
    label: 'Google API Key',
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    id: 'stripe-key',
    label: 'Stripe Secret Key',
    regex: /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,128}\b/g,
  },
  {
    id: 'openai-key',
    label: 'OpenAI / API Secret Key',
    regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,128}\b/g,
  },
  {
    id: 'slack-token',
    label: 'Slack Token',
    regex: /\bxox[baprs]-[0-9A-Za-z-]{16,128}\b/g,
  },
  {
    id: 'private-key-block',
    label: 'Private Key Material',
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]{10,4000}?-----END [A-Z ]*PRIVATE KEY-----/g,
  },
  {
    id: 'db-uri-credentials',
    label: 'Database URI with Credentials',
    regex: /\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis):\/\/[^:\s'"`]+:[^@\s'"`]+@/gi,
  },
  {
    id: 'generic-secret-assignment',
    label: 'Hardcoded Secret Assignment',
    regex:
      /\b([A-Za-z0-9_]*(?:SECRET|API_KEY|APIKEY|ACCESS_TOKEN|PRIVATE_KEY|AUTH_TOKEN|PASSWORD|PASSWD)[A-Za-z0-9_]*)\s*[:=]\s*(['"`])([^'"`\r\n]{8,200})\2/gi,
  },
];

export function shannonEntropy(input: string): number {
  if (!input.length) return 0;
  const freq = new Map<string, number>();
  for (const ch of input) {
    freq.set(ch, (freq.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  const len = input.length;
  for (const count of freq.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

const SAFE_PLACEHOLDER_RE =
  /^(?:example|placeholder|changeme|your[_-]|dummy|test[_-]?key|xxxx+|0000+|sample|<.*>|\$\{.*\}|process\.env)/i;

export function isLikelyPlaceholderSecret(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 8) return true;
  return SAFE_PLACEHOLDER_RE.test(trimmed);
}

/**
 * Redacts known secret patterns and high-entropy secret assignments before
 * storage, logging, AI submission, or PDF output (AC-09).
 */
export function redactSecrets(text: string): string {
  let out = text;

  for (const pattern of SECRET_PATTERNS) {
    pattern.regex.lastIndex = 0;
    if (pattern.id === 'generic-secret-assignment') {
      out = out.replace(pattern.regex, (match, key: string, quote: string, val: string) => {
        if (isLikelyPlaceholderSecret(val)) return match;
        return `${key} = ${quote}${REDACTED_PLACEHOLDER}${quote}`;
      });
    } else if (pattern.id === 'db-uri-credentials') {
      out = out.replace(pattern.regex, (match) => {
        const schemeIdx = match.indexOf('://');
        return `${match.slice(0, schemeIdx + 3)}${REDACTED_PLACEHOLDER}@`;
      });
    } else {
      out = out.replace(pattern.regex, REDACTED_PLACEHOLDER);
    }
  }

  return out;
}

/**
 * Redacts secret values in .env style KEY=VALUE lines while keeping key names visible.
 */
export function redactEnvContent(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const m = line.match(/^(\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*)(.+)$/);
      if (!m) return redactSecrets(line);
      const val = m[2]!.trim();
      if (!val || val === '""' || val === "''") return line;
      return `${m[1]}${REDACTED_PLACEHOLDER}`;
    })
    .join('\n');
}
