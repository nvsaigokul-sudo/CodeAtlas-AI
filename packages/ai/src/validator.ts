import { ClaimSchema, type Claim } from '@codeatlas/shared';

export interface ValidationManifest {
  suppliedEvidenceIds: Set<string>;
  fileLineCounts: Map<string, number>;
  allFilePaths?: Set<string>;
  symbolNames: Set<string>;
}

export interface ClaimValidationResult {
  validClaims: Claim[];
  droppedCount: number;
  droppedReasons: string[];
}

export const FORBIDDEN_CLAIMS_RE =
  /\b(?:tests?\s+(?:have\s+)?pass(?:ed|ing)?|all\s+tests\s+pass|code\s+was\s+executed|runtime[\s-]+verified|verified\s+at\s+runtime|100%\s+secure|completely\s+secure|fully\s+secure|no\s+security\s+vulnerabilities|zero\s+vulnerabilities)\b/i;

// Matches path-like references such as src/foo/bar.ts or app/src/MainActivity.kt:12-20
const FILE_REF_RE =
  /\b([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\.(?:ts|tsx|js|jsx|mts|mjs|cts|cjs|java|kt|kts|py|go|rs|json|xml|md|yml|yaml|toml|env|gradle))(?::(\d+)(?:-(\d+))?)?\b/g;

// Matches markdown/raw URLs so AI text never injects clickable external links
const LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g;

export function sanitizeAiPlainText(text: string): string {
  return text
    .replace(LINK_RE, '$1')
    .replace(/https?:\/\/\S+/g, '[link removed]')
    .trim();
}

export function filterValidEvidenceIds(ids: string[], manifest: ValidationManifest): string[] {
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const id of ids) {
    if (manifest.suppliedEvidenceIds.has(id) && !seen.has(id)) {
      seen.add(id);
      valid.push(id);
    }
  }
  return valid;
}

export function filterValidFilePaths(paths: string[], manifest: ValidationManifest): string[] {
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const raw of paths) {
    const clean = raw.replace(/\\/g, '/').replace(/^\/+/, '').split(':')[0] ?? '';
    if (!clean) continue;
    const exists = manifest.fileLineCounts.has(clean) || Boolean(manifest.allFilePaths?.has(clean));
    if (exists && !seen.has(clean)) {
      seen.add(clean);
      valid.push(clean);
    }
  }
  return valid;
}

export function hasForbiddenClaim(text: string): boolean {
  return FORBIDDEN_CLAIMS_RE.test(text);
}

/**
 * PRD Section 17.3 Claim Validator:
 * 1. Schema check
 * 2. Rejects claims with missing or unprovided evidenceIds
 * 3. Rejects claims referencing nonexistent file paths or out-of-range line numbers
 * 4. Rejects forbidden assertions (tests pass, runtime verified, code executed, repo is secure)
 * 5. Strips clickable URLs from plain text output
 */
export function validateClaims(
  rawClaims: unknown[],
  manifest: ValidationManifest,
): ClaimValidationResult {
  const validClaims: Claim[] = [];
  const droppedReasons: string[] = [];

  for (let i = 0; i < rawClaims.length; i++) {
    const parsed = ClaimSchema.safeParse(rawClaims[i]);
    if (!parsed.success) {
      droppedReasons.push(`Claim #${i + 1}: failed schema validation`);
      continue;
    }

    const claim = parsed.data;

    if (claim.evidenceIds.length === 0) {
      droppedReasons.push(`Claim #${i + 1}: missing evidenceIds`);
      continue;
    }

    const invalidEv = claim.evidenceIds.find((id) => !manifest.suppliedEvidenceIds.has(id));
    if (invalidEv) {
      droppedReasons.push(`Claim #${i + 1}: referenced unknown evidence ID "${invalidEv}"`);
      continue;
    }

    if (FORBIDDEN_CLAIMS_RE.test(claim.text)) {
      droppedReasons.push(`Claim #${i + 1}: contained forbidden assertion (runtime/tests/secure)`);
      continue;
    }

    // Check every referenced file path and optional line range
    FILE_REF_RE.lastIndex = 0;
    let badPathReason: string | null = null;
    let m: RegExpExecArray | null;
    while ((m = FILE_REF_RE.exec(claim.text)) !== null) {
      const refPath = m[1]!;
      const maxLines = manifest.fileLineCounts.get(refPath);
      const inInventory = Boolean(manifest.allFilePaths?.has(refPath));
      if (maxLines === undefined && !inInventory) {
        badPathReason = `Claim #${i + 1}: referenced nonexistent file "${refPath}"`;
        break;
      }
      if (m[2] && maxLines !== undefined) {
        const start = Number(m[2]);
        const end = m[3] ? Number(m[3]) : start;
        if (start < 1 || end < start || end > maxLines) {
          badPathReason = `Claim #${i + 1}: line range ${start}-${end} out of bounds for "${refPath}" (max ${maxLines})`;
          break;
        }
      }
    }

    if (badPathReason) {
      droppedReasons.push(badPathReason);
      continue;
    }

    validClaims.push({
      ...claim,
      text: sanitizeAiPlainText(claim.text),
      ...(claim.uncertainty ? { uncertainty: sanitizeAiPlainText(claim.uncertainty) } : {}),
    });
  }

  return {
    validClaims,
    droppedCount: droppedReasons.length,
    droppedReasons,
  };
}

const DISALLOWED_PATCH_PATH_RE =
  /(?:^\.github\/workflows\/|package-lock\.json$|yarn\.lock$|pnpm-lock\.yaml$|package\.json$|pom\.xml$|build\.gradle(?:\.kts)?$|^\.env(?:\.|$)|\/\.env(?:\.|$))/i;

/**
 * PRD Section 17.4: Proposed diffs may only touch files named in the finding,
 * at most 3 files, and MUST NOT modify CI workflows, lockfiles, manifests, or env files.
 */
export function validateProposedDiffPaths(
  touchedFiles: string[],
  allowedFindingFiles: string[],
): { ok: boolean; reason?: string } {
  if (touchedFiles.length === 0) {
    return { ok: false, reason: 'Diff touches no files.' };
  }
  if (touchedFiles.length > 3) {
    return { ok: false, reason: 'Diff exceeds maximum of 3 files per recommendation.' };
  }
  const allowedSet = new Set(allowedFindingFiles);
  for (const fp of touchedFiles) {
    if (DISALLOWED_PATCH_PATH_RE.test(fp)) {
      return {
        ok: false,
        reason: `Disallowed patch target "${fp}" (CI workflows, lockfiles, manifests, and env files cannot be modified).`,
      };
    }
    if (!allowedSet.has(fp)) {
      return {
        ok: false,
        reason: `Diff touches file "${fp}" which is not part of the finding's affected files.`,
      };
    }
  }
  return { ok: true };
}
