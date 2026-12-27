import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Parser, Language, type Node as TSNode } from 'web-tree-sitter';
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

const require = createRequire(import.meta.url);

const SPRING_MAPPING_METHODS: Record<string, string> = {
  GetMapping: 'GET',
  PostMapping: 'POST',
  PutMapping: 'PUT',
  PatchMapping: 'PATCH',
  DeleteMapping: 'DELETE',
  RequestMapping: 'ALL',
};

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const AUTH_ANNOTATION_RE = /(?:PreAuthorize|Secured|RolesAllowed|WithMockUser)/i;
const JPA_METHODS = new Set([
  'findAll',
  'findById',
  'save',
  'saveAll',
  'delete',
  'deleteById',
  'existsById',
  'count',
]);

let javaParserPromise: Promise<Parser> | null = null;

async function getJavaParser(): Promise<Parser> {
  if (!javaParserPromise) {
    javaParserPromise = (async () => {
      await Parser.init();
      const parser = new Parser();

      // Resolve prebuilt tree-sitter-java.wasm from @vscode/tree-sitter-wasm
      const pkgPath = require.resolve('@vscode/tree-sitter-wasm/package.json');
      const wasmPath = path.join(path.dirname(pkgPath), 'wasm', 'tree-sitter-java.wasm');
      if (!fs.existsSync(wasmPath)) {
        throw new Error(`Missing tree-sitter-java.wasm at ${wasmPath}`);
      }
      const javaLang = await Language.load(wasmPath);
      parser.setLanguage(javaLang);
      return parser;
    })();
  }
  return javaParserPromise;
}

function extractAnnotationStrings(node: TSNode): string[] {
  const annotations: string[] = [];
  for (const child of node.namedChildren) {
    if (child.type === 'modifiers') {
      for (const mod of child.namedChildren) {
        if (mod.type === 'marker_annotation' || mod.type === 'annotation') {
          annotations.push(mod.text);
        }
      }
    }
  }
  return annotations;
}

function extractMappingPath(annotationText: string): string {
  const m = annotationText.match(/["']([^"']+)["']/);
  return m ? m[1]! : '';
}

function joinPaths(base: string, sub: string): string {
  const combined = `${base}/${sub}`.replace(/\/+/g, '/');
  if (!combined || combined === '/') return '/';
  const withLead = combined.startsWith('/') ? combined : `/${combined}`;
  return withLead.length > 1 && withLead.endsWith('/') ? withLead.slice(0, -1) : withLead;
}

function walkNode(node: TSNode, cb: (n: TSNode) => void): void {
  cb(node);
  for (const child of node.namedChildren) {
    walkNode(child, cb);
  }
}

export class JavaParser implements LanguageParser {
  supports(filePath: string): boolean {
    return path.extname(filePath).toLowerCase() === '.java';
  }

  async parse(file: SourceFile): Promise<ParseResult> {
    const parser = await getJavaParser();
    const tree = parser.parse(file.content);
    const root = tree?.rootNode;

    const diagnostics: ParseDiagnostic[] = [];
    const imports: ImportInfo[] = [];
    const exports: ExportInfo[] = [];
    const symbols: SymbolInfo[] = [];
    const routes: RouteInfo[] = [];
    const models: ModelInfo[] = [];
    const allCalls: CallSite[] = [];
    const todos: Array<{ kind: 'TODO' | 'FIXME' | 'STUB'; text: string; line: number }> = [];
    const unsafeCalls: Array<{
      kind: 'eval' | 'exec' | 'sql_concat';
      line: number;
      snippet: string;
    }> = [];
    const fieldTypes: Record<string, string> = {};

    const lineCount = file.content.split(/\r?\n/).length;
    let packageName: string | undefined;
    let isServerBootstrap = false;
    let isScheduledJob = false;
    let hasMainMethod = false;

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

    if (!root) {
      diagnostics.push({
        path: file.path,
        message: 'Tree-sitter returned null syntax tree',
        severity: 'error',
      });
      return {
        path: file.path,
        language: 'Java',
        lineCount,
        symbols,
        imports,
        exports,
        calls: allCalls,
        routes,
        models,
        todos,
        diagnostics,
        parseFailed: true,
        corsWildcardWithCredentials: [],
        unsafeCalls,
        expressRouterMounts: [],
        isScheduledJob,
        isServerBootstrap,
        hasMainMethod,
        isTestFile: isTestFilePath(file.path),
      };
    }

    if (root.hasError) {
      walkNode(root, (n) => {
        if (n.type === 'ERROR' || n.isMissing) {
          diagnostics.push({
            path: file.path,
            line: n.startPosition.row + 1,
            message: `Syntax error near "${n.text.slice(0, 40)}"`,
            severity: 'error',
          });
        }
      });
    }

    for (const child of root.namedChildren) {
      if (child.type === 'package_declaration') {
        const id = child.namedChildren.find(
          (c) => c.type === 'scoped_identifier' || c.type === 'identifier',
        );
        if (id) packageName = id.text;
      } else if (child.type === 'import_declaration') {
        const specNode = child.namedChildren.find(
          (c) => c.type === 'scoped_identifier' || c.type === 'identifier',
        );
        if (specNode) {
          const spec = specNode.text;
          const isExternal =
            spec.startsWith('java.') ||
            spec.startsWith('jakarta.') ||
            spec.startsWith('javax.') ||
            spec.startsWith('org.') ||
            spec.startsWith('io.');
          const shortName = spec.split('.').pop() ?? spec;
          imports.push({
            specifier: spec,
            isExternal,
            ...(isExternal ? { externalPackage: spec.split('.').slice(0, 2).join('.') } : {}),
            importedNames: [shortName],
            line: child.startPosition.row + 1,
          });
        }
      } else if (child.type === 'class_declaration' || child.type === 'interface_declaration') {
        const isInterface = child.type === 'interface_declaration';
        const nameNode = child.childForFieldName('name');
        const typeName = nameNode?.text ?? 'Anonymous';
        const annotations = extractAnnotationStrings(child);
        const startLine = child.startPosition.row + 1;
        const endLine = child.endPosition.row + 1;

        if (annotations.some((a) => a.includes('@SpringBootApplication'))) {
          isServerBootstrap = true;
        }
        if (annotations.some((a) => a.includes('@Entity'))) {
          models.push({ name: typeName, filePath: file.path, line: startLine, framework: 'jpa' });
        }

        const extendsNames: string[] = [];
        const implementsNames: string[] = [];
        for (const sub of child.namedChildren) {
          if (sub.type === 'superclass' || sub.type === 'extends_interfaces') {
            const matches = sub.text.match(/[A-Z][A-Za-z0-9_]*/g);
            if (matches) extendsNames.push(...matches);
          } else if (sub.type === 'super_interfaces') {
            const matches = sub.text.match(/[A-Z][A-Za-z0-9_]*/g);
            if (matches) implementsNames.push(...matches);
          }
        }

        const isJpaRepo = extendsNames.some((e) => /Repository$/i.test(e));
        if (isJpaRepo) {
          models.push({ name: typeName, filePath: file.path, line: startLine, framework: 'jpa' });
        }

        exports.push({
          name: typeName,
          kind: isInterface ? 'interface' : 'class',
          line: startLine,
          isDefault: false,
        });

        symbols.push({
          key: makeNodeKey(
            isJpaRepo ? 'model' : isInterface ? 'interface' : 'class',
            file.path,
            typeName,
          ),
          kind: isJpaRepo ? 'model' : isInterface ? 'interface' : 'class',
          name: typeName,
          qualifiedName: typeName,
          path: file.path,
          startLine,
          endLine,
          exported: true,
          complexity: 1,
          calls: [],
          extendsNames,
          implementsNames,
          emptyCatches: [],
          conditionalBranches: [],
          rendersComponents: [],
          annotations,
        });

        // Base Spring RequestMapping path
        let basePath = '';
        const isController = annotations.some((a) => /@(?:RestController|Controller)\b/.test(a));
        const classHasAuth = annotations.some((a) => AUTH_ANNOTATION_RE.test(a));
        for (const a of annotations) {
          if (a.includes('@RequestMapping')) {
            basePath = extractMappingPath(a);
          }
        }

        const body = child.childForFieldName('body');
        if (!body) continue;

        // First pass: collect field types and constructor injection parameter types (for DI call resolution)
        for (const member of body.namedChildren) {
          if (member.type === 'field_declaration') {
            const typeField = member.childForFieldName('type');
            const declarator = member.namedChildren.find((c) => c.type === 'variable_declarator');
            const varName = declarator?.childForFieldName('name')?.text;
            if (typeField && varName) {
              fieldTypes[varName] = typeField.text.replace(/<.*>/, '');
            }
          } else if (member.type === 'constructor_declaration') {
            const ctorParams = member.childForFieldName('parameters');
            if (ctorParams) {
              for (const p of ctorParams.namedChildren) {
                if (p.type === 'formal_parameter') {
                  const pt = p.childForFieldName('type')?.text;
                  const pn = p.childForFieldName('name')?.text;
                  if (pt && pn) {
                    fieldTypes[pn] = pt.replace(/<.*>/, '');
                  }
                }
              }
            }
          }
        }

        // Second pass: methods
        for (const member of body.namedChildren) {
          if (member.type !== 'method_declaration') continue;
          const mName = member.childForFieldName('name')?.text ?? 'method';
          const mStart = member.startPosition.row + 1;
          const mEnd = member.endPosition.row + 1;
          const mAnnotations = extractAnnotationStrings(member);
          const paramsNode = member.childForFieldName('parameters');
          const paramTypes: Record<string, string> = { ...fieldTypes };
          const paramNames: string[] = [];

          if (paramsNode) {
            for (const p of paramsNode.namedChildren) {
              if (p.type === 'formal_parameter') {
                const pt = p.childForFieldName('type')?.text;
                const pn = p.childForFieldName('name')?.text;
                if (pn) {
                  paramNames.push(pn);
                  if (pt) paramTypes[pn] = pt.replace(/<.*>/, '');
                }
              }
            }
          }

          if (mName === 'main' && member.text.includes('static')) {
            hasMainMethod = true;
          }
          if (mAnnotations.some((a) => a.includes('@Scheduled'))) {
            isScheduledJob = true;
          }

          let complexity = 1;
          const calls: CallSite[] = [];
          const emptyCatches: Array<{ startLine: number; endLine: number }> = [];
          const conditionalBranches: Array<{ condition: string; line: number }> = [];
          let hasTryCatch = false;
          let hasResponseStatement = false;

          walkNode(member, (n) => {
            if (
              n.type === 'if_statement' ||
              n.type === 'for_statement' ||
              n.type === 'enhanced_for_statement' ||
              n.type === 'while_statement' ||
              n.type === 'do_statement' ||
              n.type === 'switch_label' ||
              n.type === 'catch_clause' ||
              n.type === 'ternary_expression'
            ) {
              complexity++;
            }
            if (n.type === 'if_statement') {
              const cond = n.childForFieldName('condition');
              if (cond) {
                conditionalBranches.push({
                  condition: cond.text.slice(0, 60),
                  line: n.startPosition.row + 1,
                });
              }
            }
            if (n.type === 'try_statement') hasTryCatch = true;
            if (n.type === 'catch_clause') {
              const catchBody = n.childForFieldName('body');
              if (catchBody && catchBody.namedChildren.length === 0) {
                emptyCatches.push({
                  startLine: n.startPosition.row + 1,
                  endLine: n.endPosition.row + 1,
                });
              }
            }
            if (n.type === 'return_statement') hasResponseStatement = true;

            if (n.type === 'method_invocation') {
              const obj = n.childForFieldName('object');
              const callee = n.childForFieldName('name')?.text ?? '';
              const line = n.startPosition.row + 1;
              if (callee) {
                const receiverName = obj?.text;
                const receiverType = receiverName ? paramTypes[receiverName] : undefined;
                const isDbOp =
                  JPA_METHODS.has(callee) &&
                  Boolean(
                    (receiverType && /Repository$/i.test(receiverType)) ||
                    (receiverName && /Repository$/i.test(receiverName)),
                  );
                const callSite: CallSite = {
                  calleeName: callee,
                  ...(receiverName ? { receiverName } : {}),
                  ...(receiverType ? { receiverType } : {}),
                  line,
                  ...(isDbOp
                    ? {
                        isDbOp: true,
                        modelName: receiverType ?? receiverName,
                        dbMethod: callee,
                      }
                    : {}),
                };
                calls.push(callSite);
                allCalls.push(callSite);

                if (callee === 'exec' && receiverName?.includes('Runtime')) {
                  unsafeCalls.push({ kind: 'exec', line, snippet: n.text.slice(0, 120) });
                }
              }
            }
          });

          const qualifiedName = `${typeName}.${mName}`;
          const sig = paramNames.join(',');
          symbols.push({
            key: makeNodeKey('method', file.path, qualifiedName, sig),
            kind: 'method',
            name: mName,
            qualifiedName,
            signature: sig,
            path: file.path,
            startLine: mStart,
            endLine: mEnd,
            exported: true,
            complexity,
            calls,
            extendsNames: [],
            implementsNames: [],
            emptyCatches,
            conditionalBranches,
            hasTryCatch,
            hasResponseStatement,
            rendersComponents: [],
            annotations: mAnnotations,
            usesReqBody:
              mAnnotations.some((a) => a.includes('@RequestBody')) ||
              member.text.includes('@RequestBody'),
            hasValidationIndicator: member.text.includes('@Valid'),
          });

          // Spring MVC route detection
          if (isController) {
            for (const a of mAnnotations) {
              for (const [annName, httpMethod] of Object.entries(SPRING_MAPPING_METHODS)) {
                if (a.includes(`@${annName}`)) {
                  const subPath = extractMappingPath(a);
                  const fullPath = joinPaths(basePath, subPath);
                  const hasAuth =
                    classHasAuth || mAnnotations.some((ma) => AUTH_ANNOTATION_RE.test(ma));
                  routes.push({
                    method: httpMethod,
                    path: subPath || '/',
                    fullPath,
                    middlewares: [],
                    handlerName: qualifiedName,
                    filePath: file.path,
                    line: mStart,
                    framework: 'spring',
                    hasAuthIndicator: hasAuth,
                    isMutating: MUTATING_METHODS.has(httpMethod),
                  });
                }
              }
            }
          }
        }
      }
    }

    tree.delete();

    return {
      path: file.path,
      language: 'Java',
      lineCount,
      symbols,
      imports,
      exports,
      calls: allCalls,
      routes,
      models,
      todos,
      diagnostics,
      parseFailed: diagnostics.length > 0,
      corsWildcardWithCredentials: [],
      unsafeCalls,
      expressRouterMounts: [],
      isScheduledJob,
      isServerBootstrap,
      hasMainMethod,
      isTestFile: isTestFilePath(file.path),
      ...(packageName ? { packageName } : {}),
      fieldTypes,
    };
  }
}
