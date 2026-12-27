import path from 'node:path';
import { Project, SyntaxKind, Node } from 'ts-morph';
import { makeNodeKey } from '@codeatlas/shared';
import type {
  CallSite,
  ExportInfo,
  ImportInfo,
  LanguageParser,
  ModelInfo,
  ParseDiagnostic,
  ParseResult,
  RouteInfo,
  SourceFile,
  SymbolInfo,
} from '../types.js';
import { isTestFilePath } from '../discovery.js';

const TS_JS_EXTS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'all']);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const AUTH_NAME_RE =
  /(?:auth|jwt|session|guard|protect|verifyToken|requireLogin|ensureAuth|passport|rbac|permission)/i;
const VALIDATION_NAME_RE =
  /(?:zod|safeParse|parse\(|validate|joi|yup|ajv|express-validator|check\(|body\(|schema\.)/i;
const DB_METHODS = new Set([
  'find',
  'findOne',
  'findById',
  'findByIdAndUpdate',
  'findByIdAndDelete',
  'findOneAndUpdate',
  'findOneAndDelete',
  'create',
  'insertMany',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'save',
  'aggregate',
  'countDocuments',
]);

function extractExternalPackage(specifier: string): string {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split('/')[0] ?? specifier;
}

function stripQuotes(text: string): string {
  const trimmed = text.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith('`') && trimmed.endsWith('`'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function normalizeRoutePath(p: string): string {
  const cleaned = p.replace(/\$\{[^}]+\}/g, ':param').replace(/\/+/g, '/');
  if (!cleaned.startsWith('/')) return `/${cleaned}`;
  return cleaned.length > 1 && cleaned.endsWith('/') ? cleaned.slice(0, -1) : cleaned;
}

function computeCyclomaticComplexity(fnNode: Node): number {
  let complexity = 1;
  fnNode.forEachDescendant((desc) => {
    const k = desc.getKind();
    if (
      k === SyntaxKind.IfStatement ||
      k === SyntaxKind.ForStatement ||
      k === SyntaxKind.ForInStatement ||
      k === SyntaxKind.ForOfStatement ||
      k === SyntaxKind.WhileStatement ||
      k === SyntaxKind.DoStatement ||
      k === SyntaxKind.CaseClause ||
      k === SyntaxKind.CatchClause ||
      k === SyntaxKind.ConditionalExpression
    ) {
      complexity++;
    } else if (k === SyntaxKind.BinaryExpression) {
      const op = desc.asKindOrThrow(SyntaxKind.BinaryExpression).getOperatorToken().getKind();
      if (
        op === SyntaxKind.AmpersandAmpersandToken ||
        op === SyntaxKind.BarBarToken ||
        op === SyntaxKind.QuestionQuestionToken
      ) {
        complexity++;
      }
    }
  });
  return complexity;
}

function inspectFunctionBody(
  fnNode: Node,
  knownModels: Set<string>,
): Pick<
  SymbolInfo,
  | 'complexity'
  | 'calls'
  | 'throwsNotImplemented'
  | 'usesReqBody'
  | 'hasValidationIndicator'
  | 'hasTryCatch'
  | 'emptyCatches'
  | 'conditionalBranches'
  | 'hasResponseStatement'
  | 'rendersComponents'
> {
  const complexity = computeCyclomaticComplexity(fnNode);
  const calls: CallSite[] = [];
  const emptyCatches: Array<{ startLine: number; endLine: number }> = [];
  const conditionalBranches: Array<{ condition: string; line: number }> = [];
  const rendersComponents = new Set<string>();
  let throwsNotImplemented = false;
  let usesReqBody = false;
  let hasValidationIndicator = false;
  let hasTryCatch = false;
  let hasResponseStatement = false;

  const fullText = fnNode.getText();
  if (/\breq\.body\b/.test(fullText)) {
    usesReqBody = true;
  }
  if (VALIDATION_NAME_RE.test(fullText)) {
    hasValidationIndicator = true;
  }

  fnNode.forEachDescendant((desc) => {
    const kind = desc.getKind();

    if (kind === SyntaxKind.TryStatement) {
      hasTryCatch = true;
    }

    if (kind === SyntaxKind.CatchClause) {
      const cc = desc.asKindOrThrow(SyntaxKind.CatchClause);
      const block = cc.getBlock();
      if (block.getStatements().length === 0) {
        emptyCatches.push({
          startLine: cc.getStartLineNumber(),
          endLine: cc.getEndLineNumber(),
        });
      }
    }

    if (kind === SyntaxKind.IfStatement) {
      const ifStmt = desc.asKindOrThrow(SyntaxKind.IfStatement);
      conditionalBranches.push({
        condition: ifStmt.getExpression().getText().slice(0, 60),
        line: ifStmt.getStartLineNumber(),
      });
    }

    if (kind === SyntaxKind.ThrowStatement) {
      const txt = desc.getText();
      if (/not\s+implemented/i.test(txt)) {
        throwsNotImplemented = true;
      }
    }

    if (kind === SyntaxKind.ReturnStatement) {
      hasResponseStatement = true;
    }

    if (kind === SyntaxKind.JsxOpeningElement || kind === SyntaxKind.JsxSelfClosingElement) {
      const tagName =
        kind === SyntaxKind.JsxOpeningElement
          ? desc.asKindOrThrow(SyntaxKind.JsxOpeningElement).getTagNameNode().getText()
          : desc.asKindOrThrow(SyntaxKind.JsxSelfClosingElement).getTagNameNode().getText();
      if (/^[A-Z][A-Za-z0-9_]*$/.test(tagName)) {
        rendersComponents.add(tagName);
      }
    }

    if (kind === SyntaxKind.CallExpression) {
      const callExpr = desc.asKindOrThrow(SyntaxKind.CallExpression);
      const expr = callExpr.getExpression();
      const line = callExpr.getStartLineNumber();
      const args = callExpr.getArguments();

      let inTryBlock = false;
      let inCatchBlock = false;
      let conditionLabel: string | undefined;
      let parent = desc.getParent();
      while (parent && parent !== fnNode) {
        if (parent.getKind() === SyntaxKind.TryStatement) inTryBlock = true;
        if (parent.getKind() === SyntaxKind.CatchClause) inCatchBlock = true;
        if (parent.getKind() === SyntaxKind.IfStatement && !conditionLabel) {
          conditionLabel = parent
            .asKindOrThrow(SyntaxKind.IfStatement)
            .getExpression()
            .getText()
            .slice(0, 60);
        }
        parent = parent.getParent();
      }

      if (expr.getKind() === SyntaxKind.Identifier) {
        const name = expr.getText();
        if (name === 'fetch' && args.length >= 1) {
          const rawUrl = args[0]!.getText();
          const urlStr = stripQuotes(rawUrl);
          let method = 'GET';
          if (args.length >= 2) {
            const optText = args[1]!.getText();
            const mm = optText.match(/method\s*:\s*['"`]([A-Za-z]+)['"`]/i);
            if (mm) method = mm[1]!.toUpperCase();
          }
          calls.push({
            calleeName: 'fetch',
            line,
            isApiCall: true,
            httpMethod: method,
            apiPath: normalizeRoutePath(urlStr),
            inTryBlock,
            inCatchBlock,
            ...(conditionLabel ? { conditionLabel } : {}),
          });
        } else {
          calls.push({
            calleeName: name,
            line,
            inTryBlock,
            inCatchBlock,
            ...(conditionLabel ? { conditionLabel } : {}),
          });
        }
      } else if (expr.getKind() === SyntaxKind.PropertyAccessExpression) {
        const prop = expr.asKindOrThrow(SyntaxKind.PropertyAccessExpression);
        const receiver = prop.getExpression().getText();
        const methodName = prop.getName();

        if (
          receiver === 'res' &&
          ['json', 'send', 'end', 'sendStatus', 'redirect'].includes(methodName)
        ) {
          hasResponseStatement = true;
        }

        if (
          receiver === 'axios' &&
          HTTP_METHODS.has(methodName.toLowerCase()) &&
          args.length >= 1
        ) {
          const apiPath = normalizeRoutePath(stripQuotes(args[0]!.getText()));
          calls.push({
            calleeName: `axios.${methodName}`,
            receiverName: 'axios',
            line,
            isApiCall: true,
            httpMethod: methodName.toUpperCase(),
            apiPath,
            inTryBlock,
            inCatchBlock,
            ...(conditionLabel ? { conditionLabel } : {}),
          });
        } else if (
          DB_METHODS.has(methodName) &&
          (knownModels.has(receiver) || /Model$|Repository$/i.test(receiver))
        ) {
          calls.push({
            calleeName: methodName,
            receiverName: receiver,
            line,
            isDbOp: true,
            modelName: receiver,
            dbMethod: methodName,
            inTryBlock,
            inCatchBlock,
            ...(conditionLabel ? { conditionLabel } : {}),
          });
        } else {
          calls.push({
            calleeName: methodName,
            receiverName: receiver,
            line,
            inTryBlock,
            inCatchBlock,
            ...(conditionLabel ? { conditionLabel } : {}),
          });
        }
      } else {
        calls.push({
          calleeName: expr.getText().slice(0, 40),
          line,
          isDynamic: true,
          inTryBlock,
          inCatchBlock,
        });
      }
    }
  });

  return {
    complexity,
    calls,
    throwsNotImplemented,
    usesReqBody,
    hasValidationIndicator,
    hasTryCatch,
    emptyCatches,
    conditionalBranches,
    hasResponseStatement,
    rendersComponents: Array.from(rendersComponents),
  };
}

export class TypeScriptParser implements LanguageParser {
  supports(filePath: string): boolean {
    return TS_JS_EXTS.has(path.extname(filePath).toLowerCase());
  }

  parse(file: SourceFile): ParseResult {
    const project = new Project({
      useInMemoryFileSystem: true,
      compilerOptions: {
        allowJs: true,
        checkJs: false,
        jsx: 4, // ReactJSX
        noResolve: true,
        target: 99,
      },
    });

    const sf = project.createSourceFile(file.path, file.content, { overwrite: true });
    const diagnostics: ParseDiagnostic[] = [];

    // Check syntax diagnostics directly from TypeScript parser
    const syntaxDiags = project
      .getProgram()
      .compilerObject.getSyntacticDiagnostics(sf.compilerNode);
    for (const d of syntaxDiags) {
      const start = d.start ?? 0;
      const line = sf.getLineAndColumnAtPos(start).line;
      const msg = typeof d.messageText === 'string' ? d.messageText : d.messageText.messageText;
      diagnostics.push({
        path: file.path,
        line,
        message: msg,
        severity: 'error',
      });
    }

    const parseFailed = diagnostics.length > 0;
    const lineCount = file.content.split(/\r?\n/).length;

    const imports: ImportInfo[] = [];
    const exports: ExportInfo[] = [];
    const symbols: SymbolInfo[] = [];
    const routes: RouteInfo[] = [];
    const models: ModelInfo[] = [];
    const topCalls: CallSite[] = [];
    const todos: Array<{ kind: 'TODO' | 'FIXME' | 'STUB'; text: string; line: number }> = [];
    const corsWildcardWithCredentials: Array<{ line: number; snippet: string }> = [];
    const unsafeCalls: Array<{
      kind: 'eval' | 'exec' | 'sql_concat';
      line: number;
      snippet: string;
    }> = [];
    const expressRouterMounts: Array<{ prefix: string; routerName: string; line: number }> = [];

    const knownModels = new Set<string>();
    let isServerBootstrap = false;
    let isScheduledJob = false;

    // Extract TODO/FIXME from comments
    const lines = file.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i]!.match(/(?:\/\/|\/\*|\*)\s*(TODO|FIXME)\b[:\s-]*(.*)$/i);
      if (m) {
        todos.push({
          kind: m[1]!.toUpperCase() as 'TODO' | 'FIXME',
          text: (m[2] ?? '').trim().slice(0, 160),
          line: i + 1,
        });
      }
    }

    // 1. Imports (ESM import declarations)
    for (const imp of sf.getImportDeclarations()) {
      const specifier = imp.getModuleSpecifierValue();
      const isAliasImport = specifier.startsWith('@/') || specifier.startsWith('~/');
      const isExternal = !specifier.startsWith('.') && !specifier.startsWith('/') && !isAliasImport;
      const importedNames: string[] = [];
      const def = imp.getDefaultImport();
      if (def) importedNames.push(def.getText());
      const ns = imp.getNamespaceImport();
      if (ns) importedNames.push(ns.getText());
      for (const named of imp.getNamedImports()) {
        const alias = named.getAliasNode()?.getText();
        const orig = named.getName();
        importedNames.push(alias ?? orig);
        if (/Model$/i.test(alias ?? orig)) knownModels.add(alias ?? orig);
      }
      imports.push({
        specifier,
        isExternal,
        ...(isExternal ? { externalPackage: extractExternalPackage(specifier) } : {}),
        importedNames,
        line: imp.getStartLineNumber(),
      });
    }

    // 1b. CommonJS require(...) imports
    for (const vd of sf.getVariableDeclarations()) {
      const init = vd.getInitializer();
      if (!init || !Node.isCallExpression(init)) continue;
      if (init.getExpression().getText() !== 'require') continue;
      const reqArgs = init.getArguments();
      if (reqArgs.length < 1) continue;
      const specifier = stripQuotes(reqArgs[0]!.getText());
      if (!specifier) continue;
      const isAliasImport = specifier.startsWith('@/') || specifier.startsWith('~/');
      const isExternal = !specifier.startsWith('.') && !specifier.startsWith('/') && !isAliasImport;
      const importedNames: string[] = [];
      const nameNode = vd.getNameNode();
      if (Node.isObjectBindingPattern(nameNode)) {
        for (const el of nameNode.getElements()) {
          importedNames.push(el.getName());
        }
      } else {
        importedNames.push(vd.getName());
      }
      imports.push({
        specifier,
        isExternal,
        ...(isExternal ? { externalPackage: extractExternalPackage(specifier) } : {}),
        importedNames,
        line: vd.getStartLineNumber(),
      });
    }

    // 2. Mongoose models (variable declarations calling mongoose.model(...))
    for (const vd of sf.getVariableDeclarations()) {
      const init = vd.getInitializer();
      if (!init) continue;
      const initText = init.getText();
      const name = vd.getName();
      if (/(?:mongoose\.)?model\s*\(/.test(initText)) {
        knownModels.add(name);
        const line = vd.getStartLineNumber();
        models.push({ name, filePath: file.path, line, framework: 'mongoose' });
        const isExported = vd.getVariableStatement()?.isExported() ?? false;
        symbols.push({
          key: makeNodeKey('model', file.path, name),
          kind: 'model',
          name,
          qualifiedName: name,
          path: file.path,
          startLine: line,
          endLine: vd.getEndLineNumber(),
          exported: isExported,
          complexity: 1,
          calls: [],
          extendsNames: [],
          implementsNames: [],
          emptyCatches: [],
          conditionalBranches: [],
          rendersComponents: [],
          annotations: ['mongoose.model'],
        });
      }
    }

    // 3. Functions
    for (const fn of sf.getFunctions()) {
      const name = fn.getName() ?? 'anonymous';
      const sig = fn
        .getParameters()
        .map((p) => p.getName())
        .join(',');
      const exported = fn.isExported();
      if (exported) {
        exports.push({
          name,
          kind: 'function',
          line: fn.getStartLineNumber(),
          isDefault: fn.isDefaultExport(),
        });
      }
      const bodyInfo = inspectFunctionBody(fn, knownModels);
      if (bodyInfo.throwsNotImplemented) {
        todos.push({
          kind: 'STUB',
          text: `Function ${name} throws Not Implemented`,
          line: fn.getStartLineNumber(),
        });
      }
      symbols.push({
        key: makeNodeKey('function', file.path, name, sig),
        kind: 'function',
        name,
        qualifiedName: name,
        signature: sig,
        path: file.path,
        startLine: fn.getStartLineNumber(),
        endLine: fn.getEndLineNumber(),
        exported,
        isAsync: fn.isAsync(),
        extendsNames: [],
        implementsNames: [],
        annotations: [],
        ...bodyInfo,
      });
    }

    // 4. Arrow functions & exported variables
    for (const vs of sf.getVariableStatements()) {
      const exported = vs.isExported();
      for (const vd of vs.getDeclarations()) {
        const name = vd.getName();
        const init = vd.getInitializer();
        if (exported) {
          exports.push({
            name,
            kind:
              init && (Node.isArrowFunction(init) || Node.isFunctionExpression(init))
                ? 'function'
                : 'variable',
            line: vd.getStartLineNumber(),
            isDefault: false,
          });
        }
        if (init && (Node.isArrowFunction(init) || Node.isFunctionExpression(init))) {
          const sig = init
            .getParameters()
            .map((p) => p.getName())
            .join(',');
          const bodyInfo = inspectFunctionBody(init, knownModels);
          symbols.push({
            key: makeNodeKey('function', file.path, name, sig),
            kind: 'function',
            name,
            qualifiedName: name,
            signature: sig,
            path: file.path,
            startLine: vd.getStartLineNumber(),
            endLine: vd.getEndLineNumber(),
            exported,
            isAsync: init.isAsync(),
            extendsNames: [],
            implementsNames: [],
            annotations: [],
            ...bodyInfo,
          });
        }
      }
    }

    // 5. Classes & Methods
    for (const cls of sf.getClasses()) {
      const clsName = cls.getName() ?? 'AnonymousClass';
      const exported = cls.isExported();
      if (exported) {
        exports.push({
          name: clsName,
          kind: 'class',
          line: cls.getStartLineNumber(),
          isDefault: cls.isDefaultExport(),
        });
      }
      const ext = cls.getExtends()?.getExpression().getText();
      const impls = cls.getImplements().map((i) => i.getExpression().getText());
      symbols.push({
        key: makeNodeKey('class', file.path, clsName),
        kind: 'class',
        name: clsName,
        qualifiedName: clsName,
        path: file.path,
        startLine: cls.getStartLineNumber(),
        endLine: cls.getEndLineNumber(),
        exported,
        complexity: 1,
        calls: [],
        extendsNames: ext ? [ext] : [],
        implementsNames: impls,
        emptyCatches: [],
        conditionalBranches: [],
        rendersComponents: [],
        annotations: [],
      });

      for (const method of cls.getMethods()) {
        const mName = method.getName();
        const sig = method
          .getParameters()
          .map((p) => p.getName())
          .join(',');
        const bodyInfo = inspectFunctionBody(method, knownModels);
        symbols.push({
          key: makeNodeKey('method', file.path, `${clsName}.${mName}`, sig),
          kind: 'method',
          name: mName,
          qualifiedName: `${clsName}.${mName}`,
          signature: sig,
          path: file.path,
          startLine: method.getStartLineNumber(),
          endLine: method.getEndLineNumber(),
          exported,
          isAsync: method.isAsync(),
          extendsNames: [],
          implementsNames: [],
          annotations: [],
          ...bodyInfo,
        });
      }
    }

    // 6. Interfaces
    for (const iface of sf.getInterfaces()) {
      const name = iface.getName();
      const exported = iface.isExported();
      if (exported) {
        exports.push({
          name,
          kind: 'interface',
          line: iface.getStartLineNumber(),
          isDefault: false,
        });
      }
      symbols.push({
        key: makeNodeKey('interface', file.path, name),
        kind: 'interface',
        name,
        qualifiedName: name,
        path: file.path,
        startLine: iface.getStartLineNumber(),
        endLine: iface.getEndLineNumber(),
        exported,
        complexity: 1,
        calls: [],
        extendsNames: iface.getExtends().map((e) => e.getExpression().getText()),
        implementsNames: [],
        emptyCatches: [],
        conditionalBranches: [],
        rendersComponents: [],
        annotations: [],
      });
    }

    // 7. File-level call inspection: Express routes, router mounts, CORS, eval/exec, SQL concat, React Router, cron
    sf.forEachDescendant((desc) => {
      if (desc.getKind() === SyntaxKind.CallExpression) {
        const call = desc.asKindOrThrow(SyntaxKind.CallExpression);
        const expr = call.getExpression();
        const args = call.getArguments();
        const line = call.getStartLineNumber();
        const callText = call.getText();

        if (expr.getKind() === SyntaxKind.Identifier) {
          const fnName = expr.getText();
          if (fnName === 'eval') {
            unsafeCalls.push({ kind: 'eval', line, snippet: callText.slice(0, 120) });
          } else if (fnName === 'exec' || fnName === 'execSync') {
            unsafeCalls.push({ kind: 'exec', line, snippet: callText.slice(0, 120) });
          } else if (fnName === 'cors' && args.length >= 1) {
            const argTxt = args[0]!.getText();
            if (
              /origin\s*:\s*(?:['"`]\*['"`]|true)/.test(argTxt) &&
              /credentials\s*:\s*true/.test(argTxt)
            ) {
              corsWildcardWithCredentials.push({ line, snippet: callText.slice(0, 140) });
            }
          }
        } else if (expr.getKind() === SyntaxKind.PropertyAccessExpression) {
          const prop = expr.asKindOrThrow(SyntaxKind.PropertyAccessExpression);
          const receiver = prop.getExpression().getText();
          const method = prop.getName();

          if (method === 'listen' && /app|server/i.test(receiver)) {
            isServerBootstrap = true;
          }
          if (method === 'schedule' && /cron/i.test(receiver)) {
            isScheduledJob = true;
          }
          if ((method === 'exec' || method === 'execSync') && /child_process|cp/i.test(receiver)) {
            unsafeCalls.push({ kind: 'exec', line, snippet: callText.slice(0, 120) });
          }

          // Express router mount: app.use('/api/orders', orderRouter)
          if (method === 'use' && args.length >= 2) {
            const first = args[0]!;
            if (
              first.getKind() === SyntaxKind.StringLiteral ||
              first.getKind() === SyntaxKind.NoSubstitutionTemplateLiteral
            ) {
              const prefix = normalizeRoutePath(stripQuotes(first.getText()));
              for (const rest of args.slice(1)) {
                if (rest.getKind() === SyntaxKind.Identifier) {
                  expressRouterMounts.push({ prefix, routerName: rest.getText(), line });
                }
              }
            }
          }

          // Express route registration: router.get('/path', mw1, handler)
          if (HTTP_METHODS.has(method.toLowerCase()) && args.length >= 2) {
            const first = args[0]!;
            if (
              first.getKind() === SyntaxKind.StringLiteral ||
              first.getKind() === SyntaxKind.NoSubstitutionTemplateLiteral
            ) {
              const rawPath = stripQuotes(first.getText());
              if (rawPath.startsWith('/')) {
                const httpMethod = method.toUpperCase();
                const normPath = normalizeRoutePath(rawPath);
                const lastArg = args[args.length - 1]!;
                const middlewareArgs = args.slice(1, -1);
                const middlewares = middlewareArgs.map((a) =>
                  a.getKind() === SyntaxKind.Identifier ? a.getText() : a.getText().slice(0, 40),
                );
                let handlerName: string;
                if (lastArg.getKind() === SyntaxKind.Identifier) {
                  handlerName = lastArg.getText();
                } else if (Node.isArrowFunction(lastArg) || Node.isFunctionExpression(lastArg)) {
                  // Extract inline Express route handler as a real symbol so flows trace its calls!
                  handlerName = `${httpMethod}_${normPath.replace(/[^A-Za-z0-9_]/g, '_')}_L${line}`;
                  const sig = lastArg
                    .getParameters()
                    .map((p) => p.getName())
                    .join(',');
                  const bodyInfo = inspectFunctionBody(lastArg, knownModels);
                  symbols.push({
                    key: makeNodeKey('function', file.path, handlerName, sig),
                    kind: 'function',
                    name: handlerName,
                    qualifiedName: handlerName,
                    signature: sig,
                    path: file.path,
                    startLine: lastArg.getStartLineNumber(),
                    endLine: lastArg.getEndLineNumber(),
                    exported: false,
                    isAsync: lastArg.isAsync(),
                    extendsNames: [],
                    implementsNames: [],
                    annotations: [`express:${httpMethod} ${normPath}`],
                    ...bodyInfo,
                  });
                } else {
                  handlerName = lastArg.getText().slice(0, 40);
                }
                const hasAuthIndicator =
                  middlewares.some((m) => AUTH_NAME_RE.test(m)) || AUTH_NAME_RE.test(handlerName);
                routes.push({
                  method: httpMethod,
                  path: normPath,
                  fullPath: normPath,
                  routerVar: receiver,
                  middlewares,
                  handlerName,
                  filePath: file.path,
                  line,
                  framework: 'express',
                  hasAuthIndicator,
                  isMutating: MUTATING_METHODS.has(httpMethod),
                });
              }
            }
          }
        }
      }

      // SQL query built by string concatenation
      if (desc.getKind() === SyntaxKind.BinaryExpression) {
        const bin = desc.asKindOrThrow(SyntaxKind.BinaryExpression);
        if (bin.getOperatorToken().getKind() === SyntaxKind.PlusToken) {
          const leftTxt = bin.getLeft().getText();
          if (
            /^['"`]\s*(?:SELECT|INSERT|UPDATE|DELETE)\b/i.test(leftTxt) &&
            bin.getRight().getKind() !== SyntaxKind.StringLiteral
          ) {
            unsafeCalls.push({
              kind: 'sql_concat',
              line: bin.getStartLineNumber(),
              snippet: bin.getText().slice(0, 140),
            });
          }
        }
      }

      // React Router <Route path="/orders" element={<OrdersPage />} /> or opening <Route path="/a" element={<Layout />}>
      if (
        desc.getKind() === SyntaxKind.JsxSelfClosingElement ||
        desc.getKind() === SyntaxKind.JsxOpeningElement
      ) {
        const jsx =
          desc.getKind() === SyntaxKind.JsxSelfClosingElement
            ? desc.asKindOrThrow(SyntaxKind.JsxSelfClosingElement)
            : desc.asKindOrThrow(SyntaxKind.JsxOpeningElement);
        if (jsx.getTagNameNode().getText() === 'Route') {
          let routePath = '';
          let componentName = '';
          for (const attr of jsx.getAttributes()) {
            if (attr.getKind() === SyntaxKind.JsxAttribute) {
              const ja = attr.asKindOrThrow(SyntaxKind.JsxAttribute);
              const attrName = ja.getNameNode().getText();
              const init = ja.getInitializer();
              if (attrName === 'path' && init) {
                routePath = stripQuotes(init.getText());
              }
              if ((attrName === 'element' || attrName === 'Component') && init) {
                const m =
                  init.getText().match(/<([A-Z][A-Za-z0-9_]*)/) ??
                  init.getText().match(/\{([A-Z][A-Za-z0-9_]*)\}/);
                if (m) componentName = m[1]!;
              }
            }
          }
          if (routePath && componentName) {
            routes.push({
              method: 'UI',
              path: normalizeRoutePath(routePath),
              fullPath: normalizeRoutePath(routePath),
              middlewares: [],
              handlerName: componentName,
              filePath: file.path,
              line: jsx.getStartLineNumber(),
              framework: 'react-router',
              hasAuthIndicator: false,
              isMutating: false,
            });
          }
        }
      }
    });

    // Aggregate top-level + symbol calls
    for (const sym of symbols) {
      topCalls.push(...sym.calls);
    }

    return {
      path: file.path,
      language: file.language,
      lineCount,
      symbols,
      imports,
      exports,
      calls: topCalls,
      routes,
      models,
      todos,
      diagnostics,
      parseFailed,
      corsWildcardWithCredentials,
      unsafeCalls,
      expressRouterMounts,
      isScheduledJob,
      isServerBootstrap,
      hasMainMethod: false,
      isTestFile: isTestFilePath(file.path),
    };
  }
}
