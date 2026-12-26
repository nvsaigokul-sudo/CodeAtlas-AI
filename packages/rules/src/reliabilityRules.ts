import { makeNodeKey } from '@codeatlas/shared';
import { extractLines, makeFingerprint, type FindingRecord, type RuleDefinition } from './types.js';

export const rel01EmptyCatch: RuleDefinition = {
  id: 'REL-01',
  name: 'Empty catch block',
  run(ctx) {
    const findings: FindingRecord[] = [];
    for (const file of ctx.parseResults) {
      const content = ctx.fileContents.get(file.path);
      for (const sym of file.symbols) {
        for (const ec of sym.emptyCatches) {
          const evId = ctx.addEvidence({
            type: 'source',
            path: file.path,
            startLine: ec.startLine,
            endLine: ec.endLine,
            rawExcerpt: extractLines(content, ec.startLine, ec.endLine),
            parserFact: { ruleId: 'REL-01', symbol: sym.qualifiedName },
          });
          findings.push({
            ruleId: 'REL-01',
            fingerprint: makeFingerprint(['REL-01', file.path, String(ec.startLine)]),
            category: 'error_handling',
            severity: 'medium',
            status: 'confirmed',
            title: `Empty catch block in ${sym.qualifiedName} (${file.path})`,
            description: `An exception caught at lines ${ec.startLine}-${ec.endLine} is silently ignored with no logging, rethrow, or recovery.`,
            evidenceIds: [evId],
            nodeKeys: [sym.key, makeNodeKey('file', file.path)],
            affectedFiles: [file.path],
            affectedSymbols: [sym.qualifiedName],
            recommendationTemplate: {
              reason:
                'Swallowing errors hides failures and makes production incidents hard to diagnose.',
              expectedBenefit: 'Improves observability and prevents silent data corruption.',
              implementationApproach:
                'Log the structured error with context and either handle recovery explicitly or propagate it to the error middleware.',
              verificationApproach:
                'Simulate a failure inside the try block and verify error logging/handling.',
            },
          });
        }
      }
    }
    return findings;
  },
};

export const rel02AsyncExpressNoErrorPath: RuleDefinition = {
  id: 'REL-02',
  name: 'Async Express 4 handler without error path',
  run(ctx) {
    // PRD Section 18: Express 5 forwards rejected promises automatically, so REL-02 applies only to Express 4
    if (ctx.expressMajorVersion !== undefined && ctx.expressMajorVersion >= 5) {
      return [];
    }
    const hasExpressRoutes = ctx.parseResults.some((f) =>
      f.routes.some((r) => r.framework === 'express'),
    );
    if (!hasExpressRoutes && ctx.expressMajorVersion !== 4) {
      return [];
    }

    const findings: FindingRecord[] = [];
    const handlerNames = new Set<string>();
    for (const file of ctx.parseResults) {
      for (const r of file.routes) {
        if (r.framework === 'express') handlerNames.add(r.handlerName);
      }
    }

    for (const file of ctx.parseResults) {
      const content = ctx.fileContents.get(file.path);
      for (const sym of file.symbols) {
        if (!sym.isAsync || sym.hasTryCatch) continue;
        if (!handlerNames.has(sym.name) && !handlerNames.has(sym.qualifiedName)) continue;

        const evId = ctx.addEvidence({
          type: 'source',
          path: file.path,
          startLine: sym.startLine,
          endLine: Math.min(sym.endLine, sym.startLine + 12),
          rawExcerpt: extractLines(
            content,
            sym.startLine,
            Math.min(sym.endLine, sym.startLine + 12),
          ),
          parserFact: {
            ruleId: 'REL-02',
            expressMajorVersion: ctx.expressMajorVersion ?? 4,
            symbol: sym.qualifiedName,
          },
        });
        findings.push({
          ruleId: 'REL-02',
          fingerprint: makeFingerprint(['REL-02', file.path, sym.qualifiedName]),
          category: 'error_handling',
          severity: 'medium',
          status: 'potential',
          title: `Async Express 4 route handler ${sym.qualifiedName} lacks try/catch error forwarding`,
          description: `In Express 4, rejected promises in async handler ${sym.qualifiedName} are not automatically forwarded to Express error middleware unless wrapped in try/catch or an async wrapper.`,
          evidenceIds: [evId],
          nodeKeys: [sym.key, makeNodeKey('file', file.path)],
          affectedFiles: [file.path],
          affectedSymbols: [sym.qualifiedName],
          recommendationTemplate: {
            reason:
              'Unhandled promise rejections in Express 4 hang HTTP requests or crash the Node.js process.',
            expectedBenefit: 'Ensures consistent error responses and prevents request hangs.',
            implementationApproach:
              'Wrap the handler body in try/catch calling `next(err)`, use an asyncHandler wrapper, or upgrade to Express 5.',
            verificationApproach:
              'Reject a mocked service call inside the handler and assert a clean 5xx error response.',
          },
        });
      }
    }
    return findings;
  },
};

export const rel03UnvalidatedRequestBody: RuleDefinition = {
  id: 'REL-03',
  name: 'Request body used without detected validation',
  run(ctx) {
    const findings: FindingRecord[] = [];
    for (const file of ctx.parseResults) {
      const content = ctx.fileContents.get(file.path);
      for (const sym of file.symbols) {
        if (!sym.usesReqBody || sym.hasValidationIndicator) continue;
        const evId = ctx.addEvidence({
          type: 'source',
          path: file.path,
          startLine: sym.startLine,
          endLine: Math.min(sym.endLine, sym.startLine + 12),
          rawExcerpt: extractLines(
            content,
            sym.startLine,
            Math.min(sym.endLine, sym.startLine + 12),
          ),
          parserFact: { ruleId: 'REL-03', symbol: sym.qualifiedName },
        });
        findings.push({
          ruleId: 'REL-03',
          fingerprint: makeFingerprint(['REL-03', file.path, sym.qualifiedName]),
          category: 'correctness',
          severity: 'medium',
          status: 'potential',
          title: `Request body used in ${sym.qualifiedName} without detected schema validation`,
          description: `${sym.qualifiedName} reads request body data with no detected Zod/Joi/Yup/@Valid schema validation in the handler.`,
          evidenceIds: [evId],
          nodeKeys: [sym.key, makeNodeKey('file', file.path)],
          affectedFiles: [file.path],
          affectedSymbols: [sym.qualifiedName],
          recommendationTemplate: {
            reason:
              'Passing unvalidated client payloads to services or models risks mass assignment and runtime errors.',
            expectedBenefit:
              'Rejects malformed payloads early with clear 400 errors and protects data integrity.',
            implementationApproach:
              'Validate request payloads with a strict schema (e.g., Zod `.strict().safeParse(req.body)` or `@Valid` DTOs) before passing to services.',
            verificationApproach:
              'Submit malformed and unexpected fields and assert HTTP 400 validation errors.',
          },
        });
      }
    }
    return findings;
  },
};
