import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { entries as tarEntries } from 'tar';
import { AppError, DEFAULT_ANALYSIS_LIMITS, ERROR_CODES } from '@codeatlas/shared';

export interface SafeExtractResult {
  extractedFiles: number;
  skippedEntries: number;
  totalBytes: number;
}

/**
 * PRD Section 20 Archive Security:
 * - Rejects absolute paths, `..`, drive letters, and symlinks/hardlinks
 * - Caps entry count (10,000) and total extracted bytes (60 MB)
 * - Strips the single GitHub top-level wrapper folder (`owner-repo-sha/`)
 * - Never writes outside destDir
 */
export async function safeExtractTarGz(
  tarGzPath: string,
  destDir: string,
  limits: { maxEntries?: number; maxTotalBytes?: number } = {},
): Promise<SafeExtractResult> {
  const maxEntries = limits.maxEntries ?? DEFAULT_ANALYSIS_LIMITS.maxArchiveEntries;
  const maxTotalBytes = limits.maxTotalBytes ?? DEFAULT_ANALYSIS_LIMITS.maxExtractedTextBytes;

  await fsp.mkdir(destDir, { recursive: true });
  const resolvedDest = path.resolve(destDir);

  let entriesSeen = 0;
  let extractedFiles = 0;
  let skippedEntries = 0;
  let totalBytes = 0;

  const stream = Readable.toWeb(
    fs.createReadStream(tarGzPath),
  ) as unknown as ReadableStream<Uint8Array>;
  for await (const entry of tarEntries(stream)) {
    entriesSeen++;
    if (entriesSeen > maxEntries) {
      throw new AppError(
        ERROR_CODES.REPO_TOO_LARGE,
        `Archive exceeds maximum of ${maxEntries} entries.`,
      );
    }

    // Reject symlinks, hardlinks, FIFOs, devices
    if (entry.type !== 'File' && entry.type !== 'Directory') {
      skippedEntries++;
      continue;
    }

    const rawPath = entry.path.replace(/\\/g, '/');
    if (
      rawPath.startsWith('/') ||
      rawPath.includes('\0') ||
      /^[A-Za-z]:/.test(rawPath) ||
      rawPath.split('/').some((seg) => seg === '..')
    ) {
      skippedEntries++;
      continue;
    }

    // Strip top-level GitHub tarball folder (owner-repo-sha/)
    const parts = rawPath.split('/').filter(Boolean);
    if (parts.length <= 1) {
      continue;
    }
    const relPath = parts.slice(1).join('/');
    const targetAbs = path.resolve(resolvedDest, relPath);

    if (!targetAbs.startsWith(`${resolvedDest}${path.sep}`) && targetAbs !== resolvedDest) {
      skippedEntries++;
      continue;
    }

    if (entry.type === 'Directory') {
      await fsp.mkdir(targetAbs, { recursive: true });
      continue;
    }

    const declaredSize = entry.size ?? 0;
    if (declaredSize > 5 * 1024 * 1024) {
      skippedEntries++;
      continue;
    }

    const buf = await entry.bytes();
    totalBytes += buf.byteLength;
    if (totalBytes > maxTotalBytes) {
      throw new AppError(
        ERROR_CODES.REPO_TOO_LARGE,
        `Extracted archive exceeds ${Math.round(maxTotalBytes / (1024 * 1024))} MB limit.`,
      );
    }

    await fsp.mkdir(path.dirname(targetAbs), { recursive: true });
    await fsp.writeFile(targetAbs, buf);
    extractedFiles++;
  }

  return { extractedFiles, skippedEntries, totalBytes };
}
