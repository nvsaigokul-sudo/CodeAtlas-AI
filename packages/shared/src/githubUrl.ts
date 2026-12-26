import { AppError, ERROR_CODES } from './errors.js';

export interface ParsedGitHubRepoUrl {
  owner: string;
  repo: string;
  fullName: string;
  canonicalUrl: string;
  ref?: string;
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const REF_RE = /^[A-Za-z0-9._/-]{1,200}$/;

/**
 * FR-02 & Section 20 SSRF:
 * Accept strictly https://github.com/{owner}/{repo} with optional .git,
 * trailing slash, or /tree/{ref}. Reject every other host, scheme, port,
 * embedded credentials, query string, or fragment.
 */
export function parseGitHubRepoUrl(rawInput: string): ParsedGitHubRepoUrl {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 500) {
    throw new AppError(
      ERROR_CODES.INVALID_REPO_URL,
      'Enter a valid public GitHub repository URL (https://github.com/owner/repo).',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError(
      ERROR_CODES.INVALID_REPO_URL,
      'Invalid URL format. Expected https://github.com/{owner}/{repo}.',
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new AppError(
      ERROR_CODES.INVALID_REPO_URL,
      'Only https:// GitHub repository URLs are accepted.',
    );
  }

  if (parsed.hostname !== 'github.com') {
    throw new AppError(
      ERROR_CODES.INVALID_REPO_URL,
      'Only github.com repository URLs are supported.',
    );
  }

  if (parsed.port !== '' || /^https:\/\/[^/]+:\d+/i.test(trimmed)) {
    throw new AppError(
      ERROR_CODES.INVALID_REPO_URL,
      'Explicit ports are not permitted in repository URLs.',
    );
  }

  if (parsed.username !== '' || parsed.password !== '') {
    throw new AppError(
      ERROR_CODES.INVALID_REPO_URL,
      'Embedded credentials are not permitted in repository URLs.',
    );
  }

  if (parsed.search !== '' || parsed.hash !== '') {
    throw new AppError(
      ERROR_CODES.INVALID_REPO_URL,
      'Query parameters and URL fragments are not permitted.',
    );
  }

  // Reject encoded traversal or backslashes in raw path
  if (/%2e|%2f|%5c|\\/i.test(parsed.pathname)) {
    throw new AppError(
      ERROR_CODES.INVALID_REPO_URL,
      'Repository path contains disallowed characters.',
    );
  }

  const segments = parsed.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new AppError(
      ERROR_CODES.INVALID_REPO_URL,
      'URL must include both owner and repository name (https://github.com/owner/repo).',
    );
  }

  const owner = segments[0]!;
  let repo = segments[1]!;
  let ref: string | undefined;

  if (segments.length === 2) {
    if (repo.endsWith('.git')) {
      repo = repo.slice(0, -4);
    }
  } else if (segments.length >= 4 && segments[2] === 'tree') {
    if (repo.endsWith('.git')) {
      throw new AppError(
        ERROR_CODES.INVALID_REPO_URL,
        'Repository URL cannot combine .git with /tree/{ref}.',
      );
    }
    const refStr = segments.slice(3).join('/');
    if (
      !REF_RE.test(refStr) ||
      refStr.includes('..') ||
      refStr.startsWith('/') ||
      refStr.endsWith('/')
    ) {
      throw new AppError(ERROR_CODES.INVALID_REPO_URL, 'Invalid branch or ref in /tree/{ref} URL.');
    }
    ref = refStr;
  } else {
    throw new AppError(
      ERROR_CODES.INVALID_REPO_URL,
      'Unsupported GitHub URL path. Expected https://github.com/{owner}/{repo} or /tree/{ref}.',
    );
  }

  if (!OWNER_RE.test(owner)) {
    throw new AppError(ERROR_CODES.INVALID_REPO_URL, 'Invalid GitHub owner name.');
  }

  if (!REPO_RE.test(repo) || repo === '.' || repo === '..') {
    throw new AppError(ERROR_CODES.INVALID_REPO_URL, 'Invalid GitHub repository name.');
  }

  return {
    owner,
    repo,
    fullName: `${owner}/${repo}`,
    canonicalUrl: `https://github.com/${owner}/${repo}`,
    ...(ref ? { ref } : {}),
  };
}

export function normalizeScopePath(scopePath?: string): string {
  if (!scopePath) return '';
  const cleaned = scopePath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  if (!cleaned) return '';
  if (
    cleaned.startsWith('/') ||
    cleaned.includes('..') ||
    cleaned.includes('\0') ||
    /^[A-Za-z]:/.test(cleaned)
  ) {
    throw new AppError(
      ERROR_CODES.VALIDATION_FAILED,
      'scopePath must be a safe relative directory path without "..".',
    );
  }
  return cleaned;
}

export function normalizeRepoPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}
