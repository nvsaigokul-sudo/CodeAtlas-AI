import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { analyzeDirectory } from '@codeatlas/analyzer';
import { buildRepositoryGraph } from '@codeatlas/graph';
import { runRuleEngine } from './index.js';

const FIXTURES = path.resolve(process.cwd(), 'tests/fixtures/repos');

describe('packages/rules — deterministic rules & secret redaction', () => {
  it('fires expected rules on express-react fixture with 100% evidence traceability', async () => {
    const analyzed = await analyzeDirectory(path.join(FIXTURES, 'express-react'));
    const graph = buildRepositoryGraph(analyzed.parseResults);
    const res = await runRuleEngine({
      parseResults: analyzed.parseResults,
      fileContents: analyzed.fileContents,
      envFiles: analyzed.discovery.envFiles,
      readmeFile: analyzed.discovery.readmeFile,
      dependencies: analyzed.detection.dependencies,
      expressMajorVersion: analyzed.detection.expressMajorVersion,
      graph,
      osvLookup: async () => ({ performed: true, vulnerabilities: [] }),
    });

    const ruleIds = new Set(res.findings.map((f) => f.ruleId));
    expect(ruleIds.has('SEC-04')).toBe(true);
    expect(ruleIds.has('REL-01')).toBe(true);
    expect(ruleIds.has('REL-02')).toBe(true);
    expect(ruleIds.has('REL-03')).toBe(true);
    expect(ruleIds.has('MNT-01')).toBe(true);
    expect(ruleIds.has('MNT-03')).toBe(true);
    expect(ruleIds.has('MNT-04')).toBe(true);
    expect(ruleIds.has('IMP-01')).toBe(true);
    expect(ruleIds.has('DOC-01')).toBe(false); // negative check: README has Setup!

    // PRD 7.2: MNT-04 MUST say "Possibly unused"
    const unused = res.findings.find((f) => f.ruleId === 'MNT-04');
    expect(unused?.title.toLowerCase()).toContain('possibly unused');

    // Every finding has >= 1 evidence ID that exists in the evidence store
    const evIds = new Set(res.evidence.map((e) => e.id));
    for (const f of res.findings) {
      expect(f.evidenceIds.length).toBeGreaterThan(0);
      for (const id of f.evidenceIds) expect(evIds.has(id)).toBe(true);
    }
  });

  it('does NOT fire REL-02 on Express 5 projects (negative fixture)', async () => {
    const analyzed = await analyzeDirectory(path.join(FIXTURES, 'express-react'));
    const graph = buildRepositoryGraph(analyzed.parseResults);
    const res = await runRuleEngine({
      parseResults: analyzed.parseResults,
      fileContents: analyzed.fileContents,
      envFiles: analyzed.discovery.envFiles,
      readmeFile: analyzed.discovery.readmeFile,
      dependencies: analyzed.detection.dependencies,
      expressMajorVersion: 5,
      graph,
      osvLookup: async () => ({ performed: true, vulnerabilities: [] }),
    });
    expect(res.findings.some((f) => f.ruleId === 'REL-02')).toBe(false);
  });

  it('detects and redacts planted secrets and unsafe patterns on malicious fixture (AC-09)', async () => {
    const analyzed = await analyzeDirectory(path.join(FIXTURES, 'malicious'));
    const graph = buildRepositoryGraph(analyzed.parseResults);
    const res = await runRuleEngine({
      parseResults: analyzed.parseResults,
      fileContents: analyzed.fileContents,
      envFiles: analyzed.discovery.envFiles,
      readmeFile: analyzed.discovery.readmeFile,
      dependencies: analyzed.detection.dependencies,
      graph,
      osvLookup: async () => ({ performed: true, vulnerabilities: [] }),
    });

    const ruleIds = new Set(res.findings.map((f) => f.ruleId));
    expect(ruleIds.has('SEC-01')).toBe(true);
    expect(ruleIds.has('SEC-02')).toBe(true);
    expect(ruleIds.has('SEC-03')).toBe(true);
    expect(ruleIds.has('SEC-05')).toBe(true);

    // AC-09: raw secrets MUST NOT appear anywhere in evidence, findings, or recommendations
    const serialized = JSON.stringify(res);
    expect(serialized).not.toContain('ghp_FakeSecretTokenForTesting1234567890');
    expect(serialized).not.toContain('super_secret_fixture_password_98765');
    expect(serialized).toContain('[REDACTED_SECRET]');
  });
});
