import {
  isLikelyPlaceholderSecret,
  makeNodeKey,
  SECRET_PATTERNS,
  shannonEntropy,
} from '@codeatlas/shared';
import { extractLines, makeFingerprint, type FindingRecord, type RuleDefinition } from './types.js';
import { queryOsvAdvisories } from './osvClient.js';

export const sec01HardcodedSecret: RuleDefinition = {
  id: 'SEC-01',
  name: 'Hardcoded secret or credential',
  run(ctx) {
    const findings: FindingRecord[] = [];
    for (const [filePath, content] of ctx.fileContents.entries()) {
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i]!;
        for (const pat of SECRET_PATTERNS) {
          pat.regex.lastIndex = 0;
          const m = pat.regex.exec(lineText);
          if (!m) continue;
          if (pat.id === 'generic-secret-assignment') {
            const val = m[3] ?? '';
            if (isLikelyPlaceholderSecret(val) || shannonEntropy(val) < 3.0) continue;
          }
          const lineNo = i + 1;
          const evId = ctx.addEvidence({
            type: 'source',
            path: filePath,
            startLine: lineNo,
            endLine: lineNo,
            rawExcerpt: lineText,
            parserFact: { ruleId: 'SEC-01', pattern: pat.id },
          });
          findings.push({
            ruleId: 'SEC-01',
            fingerprint: makeFingerprint(['SEC-01', filePath, String(lineNo), pat.id]),
            category: 'security',
            severity: 'critical',
            status: 'confirmed',
            title: `Hardcoded ${pat.label} detected in ${filePath}`,
            description: `A literal credential matching ${pat.label} was found in source code at line ${lineNo}. The value has been redacted in all stored outputs.`,
            evidenceIds: [evId],
            nodeKeys: [makeNodeKey('file', filePath)],
            affectedFiles: [filePath],
            affectedSymbols: [],
            recommendationTemplate: {
              reason:
                'Committed credentials can be extracted by anyone with repository read access.',
              expectedBenefit:
                'Eliminates credential leakage from source control history and bundles.',
              implementationApproach:
                'Revoke and rotate the exposed credential immediately, then load it from an environment variable or secret manager.',
              verificationApproach:
                'Confirm the literal token no longer appears in source and the service reads it from process.env or vault config.',
            },
          });
          break;
        }
      }
    }
    return findings;
  },
};

export const sec02CommittedEnv: RuleDefinition = {
  id: 'SEC-02',
  name: 'Committed .env file with values',
  run(ctx) {
    const findings: FindingRecord[] = [];
    for (const envFile of ctx.envFiles) {
      if (!envFile.hasValues) continue;
      const lineCount = envFile.content.split(/\r?\n/).length;
      const evId = ctx.addEvidence({
        type: 'source',
        path: envFile.path,
        startLine: 1,
        endLine: Math.min(20, lineCount),
        rawExcerpt: envFile.content,
        isEnv: true,
        parserFact: { ruleId: 'SEC-02', hasValues: true },
      });
      findings.push({
        ruleId: 'SEC-02',
        fingerprint: makeFingerprint(['SEC-02', envFile.path]),
        category: 'security',
        severity: 'critical',
        status: 'confirmed',
        title: `Committed environment file with populated values (${envFile.path})`,
        description: `The file ${envFile.path} contains populated KEY=VALUE entries in source control. All values have been redacted.`,
        evidenceIds: [evId],
        nodeKeys: [],
        affectedFiles: [envFile.path],
        affectedSymbols: [],
        recommendationTemplate: {
          reason:
            'Environment files commonly store database passwords, API keys, and signing secrets.',
          expectedBenefit: 'Prevents secret exposure in public repositories.',
          implementationApproach:
            'Remove the file from Git tracking, add `.env` to `.gitignore`, rotate all exposed values, and keep only a blank `.env.example`.',
          verificationApproach:
            'Verify `.env` is ignored by Git and all runtime secrets are rotated.',
        },
      });
    }
    return findings;
  },
};

export const sec03WildcardCors: RuleDefinition = {
  id: 'SEC-03',
  name: 'Wildcard CORS with credentials enabled',
  run(ctx) {
    const findings: FindingRecord[] = [];
    for (const file of ctx.parseResults) {
      for (const hit of file.corsWildcardWithCredentials) {
        const content = ctx.fileContents.get(file.path);
        const evId = ctx.addEvidence({
          type: 'source',
          path: file.path,
          startLine: hit.line,
          endLine: hit.line,
          rawExcerpt: extractLines(content, hit.line, hit.line) || hit.snippet,
          parserFact: { ruleId: 'SEC-03' },
        });
        findings.push({
          ruleId: 'SEC-03',
          fingerprint: makeFingerprint(['SEC-03', file.path, String(hit.line)]),
          category: 'security',
          severity: 'high',
          status: 'confirmed',
          title: `Wildcard CORS origin combined with credentials in ${file.path}`,
          description: `CORS is configured with wildcard/reflected origin and credentials: true at line ${hit.line}, allowing arbitrary origins to make authenticated cross-site requests.`,
          evidenceIds: [evId],
          nodeKeys: [makeNodeKey('file', file.path)],
          affectedFiles: [file.path],
          affectedSymbols: [],
          recommendationTemplate: {
            reason:
              'Combining wildcard or reflected CORS origins with credentials weakens cross-origin isolation.',
            expectedBenefit:
              'Restricts credentialed browser requests to explicitly trusted origins.',
            implementationApproach:
              'Replace `origin: "*"` or `origin: true` with an explicit allowlist of trusted origins from configuration.',
            verificationApproach:
              'Verify requests from untrusted Origin headers do not receive Access-Control-Allow-Credentials: true.',
          },
        });
      }
    }
    return findings;
  },
};

export const sec04UnauthenticatedMutatingRoute: RuleDefinition = {
  id: 'SEC-04',
  name: 'Mutating route without detected authentication',
  run(ctx) {
    const findings: FindingRecord[] = [];
    for (const file of ctx.parseResults) {
      for (const route of file.routes) {
        if (route.framework === 'react-router') continue;
        if (!route.isMutating || route.hasAuthIndicator) continue;
        // Skip explicitly public auth endpoints like /login, /register, /auth
        if (
          /\/(?:login|register|signup|auth|sessions\/guest|password\/forgot)/i.test(route.fullPath)
        ) {
          continue;
        }
        const content = ctx.fileContents.get(file.path);
        const routeKey = makeNodeKey('route', file.path, `${route.method}_${route.fullPath}`);
        const evId = ctx.addEvidence({
          type: 'parser',
          path: file.path,
          startLine: route.line,
          endLine: route.line,
          rawExcerpt: extractLines(content, route.line, route.line),
          parserFact: {
            ruleId: 'SEC-04',
            method: route.method,
            path: route.fullPath,
            middlewares: route.middlewares,
          },
        });
        findings.push({
          ruleId: 'SEC-04',
          fingerprint: makeFingerprint(['SEC-04', file.path, route.method, route.fullPath]),
          category: 'security',
          severity: 'high',
          status: 'potential',
          title: `Mutating route ${route.method} ${route.fullPath} has no detected authentication middleware`,
          description: `Static route analysis did not detect an authentication middleware or security annotation on ${route.method} ${route.fullPath}. Verify whether authentication is enforced upstream.`,
          evidenceIds: [evId],
          nodeKeys: [routeKey, makeNodeKey('file', file.path)],
          affectedFiles: [file.path],
          affectedSymbols: [route.handlerName],
          recommendationTemplate: {
            reason:
              'Unprotected mutating routes allow unauthorized state changes if no global auth guard applies.',
            expectedBenefit:
              'Enforces explicit authentication and authorization boundaries on write endpoints.',
            implementationApproach:
              'Attach authentication and ownership/role middleware (or Spring @PreAuthorize) directly to the route or its parent router.',
            verificationApproach:
              'Test an unauthenticated request to this endpoint and confirm a 401 response.',
          },
        });
      }
    }
    return findings;
  },
};

export const sec05UnsafeEvalExecSql: RuleDefinition = {
  id: 'SEC-05',
  name: 'Unsafe dynamic execution or SQL string concatenation',
  run(ctx) {
    const findings: FindingRecord[] = [];
    for (const file of ctx.parseResults) {
      for (const hit of file.unsafeCalls) {
        const content = ctx.fileContents.get(file.path);
        const evId = ctx.addEvidence({
          type: 'source',
          path: file.path,
          startLine: hit.line,
          endLine: hit.line,
          rawExcerpt: extractLines(content, hit.line, hit.line) || hit.snippet,
          parserFact: { ruleId: 'SEC-05', kind: hit.kind },
        });
        const label =
          hit.kind === 'eval'
            ? 'Dynamic eval() invocation'
            : hit.kind === 'exec'
              ? 'Shell command execution (exec)'
              : 'SQL query constructed via string concatenation';
        findings.push({
          ruleId: 'SEC-05',
          fingerprint: makeFingerprint(['SEC-05', file.path, String(hit.line), hit.kind]),
          category: 'security',
          severity: 'high',
          status: 'potential',
          title: `${label} in ${file.path}`,
          description: `${label} detected at line ${hit.line}. If untrusted input reaches this expression, it may permit code, command, or SQL injection.`,
          evidenceIds: [evId],
          nodeKeys: [makeNodeKey('file', file.path)],
          affectedFiles: [file.path],
          affectedSymbols: [],
          recommendationTemplate: {
            reason:
              'Dynamic evaluation, shell interpolation, and string-concatenated SQL are common injection sinks.',
            expectedBenefit:
              'Prevents arbitrary code execution, command injection, or SQL injection.',
            implementationApproach:
              hit.kind === 'sql_concat'
                ? 'Use parameterized queries or prepared statements instead of string concatenation.'
                : 'Remove eval/exec or replace with safe structured parsing / execFile with argument arrays.',
            verificationApproach:
              'Add unit tests with metacharacter payloads and confirm parameters are treated as data.',
          },
        });
      }
    }
    return findings;
  },
};

export const sec06VulnerableDependency: RuleDefinition = {
  id: 'SEC-06',
  name: 'Vulnerable dependency version (OSV.dev)',
  async run(ctx) {
    const lookupFn = ctx.osvLookup ?? queryOsvAdvisories;
    const result = await lookupFn(ctx.dependencies);
    if (!result.performed) return [];

    const findings: FindingRecord[] = [];
    for (const vuln of result.vulnerabilities) {
      const evId = ctx.addEvidence({
        type: 'advisory',
        path: vuln.sourceFile,
        startLine: 1,
        endLine: 1,
        rawExcerpt: `${vuln.id}: ${vuln.packageName}@${vuln.version} (${vuln.ecosystem}) — ${vuln.summary}`,
        parserFact: {
          ruleId: 'SEC-06',
          advisoryId: vuln.id,
          packageName: vuln.packageName,
          version: vuln.version,
          referenceUrl: vuln.referenceUrl,
        },
      });
      findings.push({
        ruleId: 'SEC-06',
        fingerprint: makeFingerprint(['SEC-06', vuln.id, vuln.packageName, vuln.version]),
        category: 'security',
        severity: vuln.severity,
        status: 'confirmed',
        title: `Known vulnerability ${vuln.id} in ${vuln.packageName}@${vuln.version}`,
        description: vuln.summary,
        evidenceIds: [evId],
        nodeKeys: [makeNodeKey('external', vuln.packageName)],
        affectedFiles: [vuln.sourceFile],
        affectedSymbols: [],
        recommendationTemplate: {
          reason: `Dependency ${vuln.packageName}@${vuln.version} matches OSV advisory ${vuln.id}.`,
          expectedBenefit: 'Closes a publicly disclosed dependency vulnerability.',
          implementationApproach: `Upgrade ${vuln.packageName} to a patched release in ${vuln.sourceFile} and regenerate the lockfile.`,
          verificationApproach:
            'Re-run dependency advisory checks and application tests after upgrading.',
        },
      });
    }
    return findings;
  },
};
