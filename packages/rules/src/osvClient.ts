import type { Severity } from '@codeatlas/shared';
import type { OsvLookupResult, OsvVulnerability, RuleDependencyInput } from './types.js';

function mapOsvSeverity(vuln: {
  database_specific?: { severity?: string };
  severity?: Array<{ score?: string }>;
}): Severity {
  const dbSev = vuln.database_specific?.severity?.toUpperCase();
  if (dbSev === 'CRITICAL') return 'critical';
  if (dbSev === 'HIGH') return 'high';
  if (dbSev === 'MODERATE' || dbSev === 'MEDIUM') return 'medium';
  return 'low';
}

/**
 * Queries OSV.dev public batch API for exact dependency versions only (SEC-06).
 * Falls back gracefully with performed=false if the network/service is unavailable.
 */
export async function queryOsvAdvisories(
  deps: RuleDependencyInput[],
  timeoutMs = 8000,
): Promise<OsvLookupResult> {
  const exactDeps = deps.filter((d) => Boolean(d.exactVersion));
  if (exactDeps.length === 0) {
    return {
      performed: true,
      vulnerabilities: [],
      note: 'No exact dependency versions found in manifests or lockfiles.',
    };
  }

  const batch = exactDeps.slice(0, 100);
  const queries = batch.map((d) => ({
    package: {
      name: d.name,
      ecosystem: d.ecosystem === 'Maven' ? 'Maven' : 'npm',
    },
    version: d.exactVersion!,
  }));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch('https://api.osv.dev/v1/querybatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        performed: false,
        vulnerabilities: [],
        note: `OSV.dev returned HTTP ${res.status}; dependency advisory check not performed.`,
      };
    }

    const data = (await res.json()) as {
      results?: Array<{
        vulns?: Array<{
          id: string;
          summary?: string;
          database_specific?: { severity?: string };
          severity?: Array<{ score?: string }>;
        }>;
      }>;
    };

    const vulnerabilities: OsvVulnerability[] = [];
    const results = data.results ?? [];
    for (let i = 0; i < results.length && i < batch.length; i++) {
      const dep = batch[i]!;
      const vulns = results[i]?.vulns ?? [];
      for (const v of vulns) {
        vulnerabilities.push({
          id: v.id,
          packageName: dep.name,
          version: dep.exactVersion!,
          ecosystem: dep.ecosystem,
          summary: v.summary ?? `Known advisory ${v.id} affects ${dep.name}@${dep.exactVersion}`,
          severity: mapOsvSeverity(v),
          sourceFile: dep.sourceFile,
          referenceUrl: `https://osv.dev/vulnerability/${encodeURIComponent(v.id)}`,
        });
      }
    }

    return { performed: true, vulnerabilities };
  } catch {
    return {
      performed: false,
      vulnerabilities: [],
      note: 'OSV.dev unreachable; dependency advisory check not performed.',
    };
  } finally {
    clearTimeout(timer);
  }
}
