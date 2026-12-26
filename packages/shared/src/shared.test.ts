import { describe, it, expect } from 'vitest';
import { parseGitHubRepoUrl, normalizeScopePath } from './githubUrl.js';
import { redactSecrets, redactEnvContent, REDACTED_PLACEHOLDER } from './redaction.js';
import { canTransitionState, makeNodeKey } from './schemas.js';

describe('parseGitHubRepoUrl (FR-02 & SSRF)', () => {
  it('accepts standard github URLs, .git, trailing slash, and /tree/ref', () => {
    expect(parseGitHubRepoUrl('https://github.com/expressjs/express')).toEqual({
      owner: 'expressjs',
      repo: 'express',
      fullName: 'expressjs/express',
      canonicalUrl: 'https://github.com/expressjs/express',
    });

    expect(parseGitHubRepoUrl('https://github.com/expressjs/express.git')).toEqual({
      owner: 'expressjs',
      repo: 'express',
      fullName: 'expressjs/express',
      canonicalUrl: 'https://github.com/expressjs/express',
    });

    expect(parseGitHubRepoUrl('https://github.com/expressjs/express/')).toEqual({
      owner: 'expressjs',
      repo: 'express',
      fullName: 'expressjs/express',
      canonicalUrl: 'https://github.com/expressjs/express',
    });

    expect(parseGitHubRepoUrl('https://github.com/expressjs/express/tree/release/5.x')).toEqual({
      owner: 'expressjs',
      repo: 'express',
      fullName: 'expressjs/express',
      canonicalUrl: 'https://github.com/expressjs/express',
      ref: 'release/5.x',
    });
  });

  it('rejects non-https, other hosts, ports, credentials, queries, and traversal', () => {
    const badUrls = [
      'http://github.com/a/b',
      'https://gitlab.com/a/b',
      'https://github.com:443/a/b',
      'https://user:pass@github.com/a/b',
      'https://github.com/a/b?token=1',
      'https://github.com/a/b#readme',
      'https://github.com/a/..',
      'https://github.com/a/b/tree/../main',
      'https://127.0.0.1/a/b',
      'file:///etc/passwd',
      'not-a-url',
    ];
    for (const u of badUrls) {
      expect(() => parseGitHubRepoUrl(u), `Expected rejection for ${u}`).toThrow();
    }
  });
});

describe('normalizeScopePath', () => {
  it('normalizes safe relative paths and rejects traversal', () => {
    expect(normalizeScopePath('packages/api/')).toBe('packages/api');
    expect(() => normalizeScopePath('../secret')).toThrow();
    expect(() => normalizeScopePath('C:\\Windows')).toThrow();
  });
});

describe('secret redaction (AC-09)', () => {
  it('redacts GitHub tokens, AWS keys, DB URIs, and secret assignments', () => {
    const input = `
      const gh = "ghp_FakeSecretTokenForTesting1234567890";
      const aws = "AKIAIOSFODNN7EXAMPLE";
      const uri = "mongodb+srv://admin:s3cr3tPass@cluster0.mongodb.net/db";
      const apiSecret = "mySuperSecretValue12345";
    `;
    const redacted = redactSecrets(input);
    expect(redacted).not.toContain('ghp_FakeSecretTokenForTesting1234567890');
    expect(redacted).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(redacted).not.toContain('s3cr3tPass');
    expect(redacted).not.toContain('mySuperSecretValue12345');
    expect(redacted).toContain(REDACTED_PLACEHOLDER);
  });

  it('redacts .env values while preserving keys', () => {
    const env = 'DB_PASSWORD=super_secret_fixture_password_98765\nEMPTY=';
    const out = redactEnvContent(env);
    expect(out).toContain('DB_PASSWORD=[REDACTED_SECRET]');
    expect(out).not.toContain('super_secret_fixture_password_98765');
  });
});

describe('domain helpers', () => {
  it('enforces legal recommendation state transitions', () => {
    expect(canTransitionState('Identified', 'Proposed')).toBe(true);
    expect(canTransitionState('Identified', 'Approved')).toBe(false);
    expect(canTransitionState('Proposed', 'Approved')).toBe(true);
    expect(canTransitionState('Approved', 'Implemented')).toBe(true);
    expect(canTransitionState('Identified', 'Verified')).toBe(false);
  });

  it('builds stable node keys', () => {
    expect(makeNodeKey('function', 'src\\a\\b.ts', 'foo', 'x:number')).toBe(
      'function:src/a/b.ts#foo(x:number)',
    );
  });
});
