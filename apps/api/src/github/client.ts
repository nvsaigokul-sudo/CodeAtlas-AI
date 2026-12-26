import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { AppError, ERROR_CODES, type ParsedGitHubRepoUrl } from '@codeatlas/shared';
import { getEnv } from '../config/env.js';

export interface GitHubRepoMetadata {
  githubId: number;
  owner: string;
  name: string;
  fullName: string;
  url: string;
  description: string;
  defaultBranch: string;
  commitSha: string;
  sizeKb: number;
  languages: Record<string, number>;
  withinLimits: boolean;
}

export interface GitHubClient {
  fetchRepoMetadata(parsed: ParsedGitHubRepoUrl, explicitRef?: string): Promise<GitHubRepoMetadata>;
  downloadTarball(
    owner: string,
    repo: string,
    commitSha: string,
    destFile: string,
    maxBytes: number,
  ): Promise<number>;
  fetchFileAtCommit(
    owner: string,
    repo: string,
    commitSha: string,
    filePath: string,
  ): Promise<string>;
}

const ALLOWED_GITHUB_HOSTS = new Set([
  'api.github.com',
  'codeload.github.com',
  'raw.githubusercontent.com',
]);

async function safeGitHubFetch(urlStr: string, headers: Record<string, string>): Promise<Response> {
  let currentUrl = urlStr;
  for (let redirects = 0; redirects < 5; redirects++) {
    const u = new URL(currentUrl);
    if (u.protocol !== 'https:' || !ALLOWED_GITHUB_HOSTS.has(u.hostname)) {
      throw new AppError(ERROR_CODES.UPSTREAM_FAILED, 'Disallowed redirect host from upstream.');
    }

    const res = await fetch(currentUrl, {
      headers,
      redirect: 'manual',
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc)
        throw new AppError(ERROR_CODES.UPSTREAM_FAILED, 'Upstream redirect missing location.');
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    return res;
  }

  throw new AppError(ERROR_CODES.UPSTREAM_FAILED, 'Too many upstream redirects.');
}

function buildHeaders(accept = 'application/vnd.github+json'): Record<string, string> {
  const env = getEnv();
  const headers: Record<string, string> = {
    Accept: accept,
    'User-Agent': 'CodeAtlas-AI/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
  }
  return headers;
}

function handleGitHubStatus(res: Response, notFoundMsg: string): void {
  if (res.status === 404) {
    throw new AppError(ERROR_CODES.REPO_NOT_FOUND, notFoundMsg);
  }
  if (res.status === 403 || res.status === 429) {
    const reset = res.headers.get('x-ratelimit-reset');
    const retryAfter = res.headers.get('retry-after');
    const hint = retryAfter
      ? `Retry after ${retryAfter}s.`
      : reset
        ? `Rate limit resets at ${new Date(Number(reset) * 1000).toISOString()}.`
        : 'GitHub API rate limit exceeded.';
    throw new AppError(ERROR_CODES.RATE_LIMITED, `GitHub API rate limited. ${hint}`);
  }
  if (!res.ok) {
    throw new AppError(ERROR_CODES.UPSTREAM_FAILED, `GitHub API returned HTTP ${res.status}.`);
  }
}

export class RealGitHubClient implements GitHubClient {
  async fetchRepoMetadata(
    parsed: ParsedGitHubRepoUrl,
    explicitRef?: string,
  ): Promise<GitHubRepoMetadata> {
    const env = getEnv();
    const headers = buildHeaders();
    const encOwner = encodeURIComponent(parsed.owner);
    const encRepo = encodeURIComponent(parsed.repo);

    const repoRes = await safeGitHubFetch(
      `https://api.github.com/repos/${encOwner}/${encRepo}`,
      headers,
    );
    handleGitHubStatus(repoRes, 'Repository not found or not public.');

    const repoJson = (await repoRes.json()) as {
      id: number;
      private: boolean;
      name: string;
      full_name: string;
      html_url: string;
      description: string | null;
      default_branch: string;
      size: number;
      owner: { login: string };
    };

    if (repoJson.private) {
      throw new AppError(ERROR_CODES.REPO_NOT_FOUND, 'Repository not found or not public.');
    }

    const refToResolve = explicitRef || parsed.ref || repoJson.default_branch;
    const commitRes = await safeGitHubFetch(
      `https://api.github.com/repos/${encOwner}/${encRepo}/commits/${encodeURIComponent(refToResolve)}`,
      headers,
    );
    if (commitRes.status === 409) {
      throw new AppError(ERROR_CODES.REPO_EMPTY, 'Repository is empty and has no commits.');
    }
    handleGitHubStatus(commitRes, 'Requested branch or commit was not found.');

    const commitJson = (await commitRes.json()) as { sha: string };

    let languages: Record<string, number> = {};
    try {
      const langRes = await safeGitHubFetch(
        `https://api.github.com/repos/${encOwner}/${encRepo}/languages`,
        headers,
      );
      if (langRes.ok) {
        languages = (await langRes.json()) as Record<string, number>;
      }
    } catch {
      // Non-critical metadata
    }

    const maxArchiveKb = env.MAX_ARCHIVE_MB * 1024;
    return {
      githubId: repoJson.id,
      owner: repoJson.owner.login,
      name: repoJson.name,
      fullName: repoJson.full_name,
      url: `https://github.com/${repoJson.owner.login}/${repoJson.name}`,
      description: repoJson.description ?? '',
      defaultBranch: repoJson.default_branch,
      commitSha: commitJson.sha,
      sizeKb: repoJson.size ?? 0,
      languages,
      withinLimits: (repoJson.size ?? 0) <= maxArchiveKb * 2,
    };
  }

  async downloadTarball(
    owner: string,
    repo: string,
    commitSha: string,
    destFile: string,
    maxBytes: number,
  ): Promise<number> {
    const encOwner = encodeURIComponent(owner);
    const encRepo = encodeURIComponent(repo);
    const encSha = encodeURIComponent(commitSha);

    const res = await safeGitHubFetch(
      `https://codeload.github.com/${encOwner}/${encRepo}/tar.gz/${encSha}`,
      buildHeaders('application/octet-stream'),
    );
    handleGitHubStatus(res, 'Could not download repository archive for this commit.');

    const contentLength = Number(res.headers.get('content-length') ?? 0);
    if (contentLength > maxBytes) {
      throw new AppError(
        ERROR_CODES.REPO_TOO_LARGE,
        `Repository archive exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit. Try specifying a subdirectory scope.`,
      );
    }

    if (!res.body) {
      throw new AppError(ERROR_CODES.UPSTREAM_FAILED, 'Empty archive stream from GitHub.');
    }

    let downloaded = 0;
    const nodeReadable = Readable.fromWeb(
      res.body as unknown as import('node:stream/web').ReadableStream,
    );
    const out = fs.createWriteStream(destFile);

    nodeReadable.on('data', (chunk: Buffer) => {
      downloaded += chunk.length;
      if (downloaded > maxBytes) {
        nodeReadable.destroy(
          new AppError(
            ERROR_CODES.REPO_TOO_LARGE,
            `Repository archive exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
          ),
        );
      }
    });

    await pipeline(nodeReadable, out);
    return downloaded;
  }

  async fetchFileAtCommit(
    owner: string,
    repo: string,
    commitSha: string,
    filePath: string,
  ): Promise<string> {
    const encOwner = encodeURIComponent(owner);
    const encRepo = encodeURIComponent(repo);
    const encSha = encodeURIComponent(commitSha);
    const cleanPath = filePath
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .split('/')
      .map(encodeURIComponent)
      .join('/');

    const res = await safeGitHubFetch(
      `https://api.github.com/repos/${encOwner}/${encRepo}/contents/${cleanPath}?ref=${encSha}`,
      buildHeaders('application/vnd.github.raw+json'),
    );
    handleGitHubStatus(res, `File ${filePath} not found at commit ${commitSha}.`);
    return res.text();
  }
}

let activeClient: GitHubClient = new RealGitHubClient();

export function getGitHubClient(): GitHubClient {
  return activeClient;
}

export function setGitHubClientForTests(client: GitHubClient | null): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Cannot override GitHub client in production.');
  }
  activeClient = client ?? new RealGitHubClient();
}
