import path from 'node:path';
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

const EXTERNAL_PREFIXES = [
  'android.',
  'androidx.',
  'java.',
  'javax.',
  'jakarta.',
  'kotlin.',
  'kotlinx.',
  'org.',
  'io.',
  'com.google.',
  'com.squareup.',
  'retrofit2.',
  'okhttp3.',
  'dagger.',
  'hilt.',
];

const CONTROL_KEYWORDS = new Set([
  'if',
  'else',
  'when',
  'for',
  'while',
  'do',
  'try',
  'catch',
  'finally',
  'return',
  'throw',
  'super',
  'this',
  'typeof',
  'check',
  'require',
  'listOf',
  'mutableListOf',
  'mapOf',
  'mutableMapOf',
  'setOf',
  'arrayOf',
  'emptyList',
  'emptyMap',
  'pair',
  'runCatching',
  'withContext',
  'launch',
  'async',
  'let',
  'also',
  'apply',
  'run',
  'with',
  'remember',
  'mutableStateOf',
  'derivedStateOf',
  'LaunchedEffect',
  'println',
  'print',
]);

const SPRING_MAPPING_METHODS: Record<string, string> = {
  GetMapping: 'GET',
  PostMapping: 'POST',
  PutMapping: 'PUT',
  PatchMapping: 'PATCH',
  DeleteMapping: 'DELETE',
  RequestMapping: 'ALL',
};

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const AUTH_ANNOTATION_RE = /(?:PreAuthorize|Secured|RolesAllowed|Authenticated)/i;

/**
 * Replaces string literals and comments with spaces while preserving newlines and indices,
 * so structural scanning never gets tricked by braces/keywords inside comments or strings.
 */
function stripCommentsAndStrings(src: string): string {
  const out = new Array<string>(src.length);
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i]!;
    const next = src[i + 1];

    // Line comment
    if (ch === '/' && next === '/') {
      while (i < n && src[i] !== '\n') {
        out[i] = ' ';
        i++;
      }
      continue;
    }

    // Block comment (supports nesting in Kotlin)
    if (ch === '/' && next === '*') {
      let depth = 1;
      out[i] = ' ';
      out[i + 1] = ' ';
      i += 2;
      while (i < n && depth > 0) {
        if (src[i] === '/' && src[i + 1] === '*') {
          depth++;
          out[i] = ' ';
          out[i + 1] = ' ';
          i += 2;
        } else if (src[i] === '*' && src[i + 1] === '/') {
          depth--;
          out[i] = ' ';
          out[i + 1] = ' ';
          i += 2;
        } else {
          out[i] = src[i] === '\n' ? '\n' : ' ';
          i++;
        }
      }
      continue;
    }

    // Triple-quoted string
    if (ch === '"' && src[i + 1] === '"' && src[i + 2] === '"') {
      out[i] = ' ';
      out[i + 1] = ' ';
      out[i + 2] = ' ';
      i += 3;
      while (i < n) {
        if (src[i] === '"' && src[i + 1] === '"' && src[i + 2] === '"') {
          out[i] = ' ';
          out[i + 1] = ' ';
          out[i + 2] = ' ';
          i += 3;
          break;
        }
        out[i] = src[i] === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }

    // Regular string or char literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out[i] = ' ';
      i++;
      while (i < n && src[i] !== quote && src[i] !== '\n') {
        if (src[i] === '\\' && i + 1 < n) {
          out[i] = ' ';
          out[i + 1] = ' ';
          i += 2;
        } else {
          out[i] = ' ';
          i++;
        }
      }
      if (i < n && src[i] === quote) {
        out[i] = ' ';
        i++;
      }
      continue;
    }

    out[i] = ch;
    i++;
  }
  return out.join('');
}

function lineNumberAt(src: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < src.length; i++) {
    if (src[i] === '\n') line++;
  }
  return line;
}

function findMatchingDelim(
  clean: string,
  openIdx: number,
  openChar: string,
  closeChar: string,
): number {
  let depth = 0;
  for (let i = openIdx; i < clean.length; i++) {
    if (clean[i] === openChar) depth++;
    else if (clean[i] === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function extractLeadingAnnotations(lines: string[], declLineIndex: number): string[] {
  const annotations: string[] = [];
  for (let i = declLineIndex - 1; i >= Math.max(0, declLineIndex - 8); i--) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('@')) {
      annotations.unshift(trimmed);
    } else if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) {
      continue;
    } else {
      break;
    }
  }
  // Also capture inline annotations on the declaration line itself
  const line = lines[declLineIndex] ?? '';
  const inlineMatches = line.match(/@[A-Za-z_][A-Za-z0-9_]*(?:\([^)]*\))?/g);
  if (inlineMatches) {
    for (const m of inlineMatches) {
      if (!annotations.includes(m)) annotations.push(m);
    }
  }
  return annotations;
}

function parseParamTypes(paramListText: string): {
  names: string[];
  types: Record<string, string>;
} {
  const names: string[] = [];
  const types: Record<string, string> = {};
  if (!paramListText.trim()) return { names, types };

  // Split by top-level commas (respecting generics and parens)
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < paramListText.length; i++) {
    const ch = paramListText[i]!;
    if (ch === '<' || ch === '(' || ch === '[') depth++;
    else if (ch === '>' || ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(paramListText.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(paramListText.slice(start));

  for (const raw of parts) {
    const m = raw.match(
      /(?:\b(?:val|var)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z_][A-Za-z0-9_]*)/,
    );
    if (m) {
      names.push(m[1]!);
      types[m[1]!] = m[2]!;
    }
  }
  return { names, types };
}

function extractBodyCallsAndMetrics(
  rawBody: string,
  cleanBody: string,
  bodyStartIndex: number,
  fullSrc: string,
  varTypes: Record<string, string>,
  isComposable: boolean,
): {
  complexity: number;
  calls: CallSite[];
  emptyCatches: Array<{ startLine: number; endLine: number }>;
  conditionalBranches: Array<{ condition: string; line: number }>;
  hasTryCatch: boolean;
  hasResponseStatement: boolean;
  throwsNotImplemented: boolean;
  rendersComponents: string[];
} {
  let complexity = 1;
  const calls: CallSite[] = [];
  const emptyCatches: Array<{ startLine: number; endLine: number }> = [];
  const conditionalBranches: Array<{ condition: string; line: number }> = [];
  const rendersComponents = new Set<string>();

  const localTypes: Record<string, string> = { ...varTypes };

  // Detect local variable types: val x: Foo = ... or val x = Foo(...)
  const typedVarRe = /\b(?:val|var)\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z_][A-Za-z0-9_]*)/g;
  let m: RegExpExecArray | null;
  while ((m = typedVarRe.exec(cleanBody)) !== null) {
    localTypes[m[1]!] = m[2]!;
  }
  const ctorVarRe = /\b(?:val|var)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Z][A-Za-z0-9_]*)\s*\(/g;
  while ((m = ctorVarRe.exec(cleanBody)) !== null) {
    if (!localTypes[m[1]!]) localTypes[m[1]!] = m[2]!;
  }

  // Complexity keywords
  const branchRe = /\b(?:if|when|for|while|catch)\b|&&|\|\||\?:/g;
  while ((m = branchRe.exec(cleanBody)) !== null) {
    complexity++;
    if (m[0] === 'if') {
      const line = lineNumberAt(fullSrc, bodyStartIndex + m.index);
      const condMatch = rawBody.slice(m.index).match(/^if\s*\(([^)\n]{1,60})/);
      conditionalBranches.push({
        condition: condMatch ? condMatch[1]!.trim() : 'if',
        line,
      });
    }
  }

  const hasTryCatch = /\btry\b/.test(cleanBody);
  const hasResponseStatement = /\breturn\b/.test(cleanBody);
  const throwsNotImplemented = /\bTODO\s*\(/.test(cleanBody);

  // Empty catch blocks
  const emptyCatchRe = /\bcatch\s*\([^)]*\)\s*\{\s*\}/g;
  while ((m = emptyCatchRe.exec(cleanBody)) !== null) {
    const startLine = lineNumberAt(fullSrc, bodyStartIndex + m.index);
    const endLine = lineNumberAt(fullSrc, bodyStartIndex + m.index + m[0].length);
    emptyCatches.push({ startLine, endLine });
  }

  // Method calls: receiver.method(
  const memberCallRe =
    /\b([A-Za-z_][A-Za-z0-9_]*)\s*\??\.\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>\n]*>)?\s*\(/g;
  while ((m = memberCallRe.exec(cleanBody)) !== null) {
    const receiverName = m[1]!;
    const calleeName = m[2]!;
    if (CONTROL_KEYWORDS.has(calleeName)) continue;
    const line = lineNumberAt(fullSrc, bodyStartIndex + m.index);
    const receiverType = localTypes[receiverName];
    const isDbOp =
      /\b(?:prepareStatement|createStatement|executeQuery|executeUpdate|getConnection|findAll|findById|save|delete)\b/.test(
        calleeName,
      ) && /(?:connection|db|dao|repository|DriverManager|supabase|api)/i.test(receiverName);

    calls.push({
      calleeName,
      receiverName,
      ...(receiverType ? { receiverType } : {}),
      line,
      ...(isDbOp
        ? { isDbOp: true, modelName: receiverType ?? receiverName, dbMethod: calleeName }
        : {}),
    });
  }

  // Direct function / composable / constructor calls: foo(
  const directCallRe = /(?:^|[^\w.])([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>\n]*>)?\s*\(/gm;
  while ((m = directCallRe.exec(cleanBody)) !== null) {
    const calleeName = m[1]!;
    if (CONTROL_KEYWORDS.has(calleeName)) continue;
    // Skip declaration headers like "fun foo(" or "class Foo("
    const before = cleanBody.slice(Math.max(0, m.index - 20), m.index);
    if (/\b(?:fun|class|interface|object|constructor)\s+$/.test(before)) continue;
    const line = lineNumberAt(fullSrc, bodyStartIndex + m.index);

    if (/^[A-Z][A-Za-z0-9_]*$/.test(calleeName)) {
      if (isComposable || /Screen$|App$|Theme$|Dialog$|Sheet$|Card$|View$/.test(calleeName)) {
        rendersComponents.add(calleeName);
      }
      calls.push({ calleeName, line });
    } else {
      calls.push({ calleeName, line });
    }
  }

  return {
    complexity,
    calls,
    emptyCatches,
    conditionalBranches,
    hasTryCatch,
    hasResponseStatement,
    throwsNotImplemented,
    rendersComponents: Array.from(rendersComponents),
  };
}

export class KotlinParser implements LanguageParser {
  supports(filePath: string): boolean {
    return path.extname(filePath).toLowerCase() === '.kt';
  }

  parse(file: SourceFile): ParseResult {
    const src = file.content;
    const clean = stripCommentsAndStrings(src);
    const lines = src.split(/\r?\n/);
    const lineCount = lines.length;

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

    let packageName: string | undefined;
    let isServerBootstrap = false;
    let isScheduledJob = false;
    let hasMainMethod = false;

    // 1. Comments TODO/FIXME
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

    // 2. Package & imports
    const pkgMatch = clean.match(/^\s*package\s+([A-Za-z0-9_.]+)/m);
    if (pkgMatch) packageName = pkgMatch[1]!;

    const impRe = /^\s*import\s+([A-Za-z0-9_.*]+)(?:\s+as\s+([A-Za-z0-9_]+))?/gm;
    let impMatch: RegExpExecArray | null;
    while ((impMatch = impRe.exec(clean)) !== null) {
      const spec = impMatch[1]!;
      const alias = impMatch[2];
      const line = lineNumberAt(src, impMatch.index);
      const isExternal = EXTERNAL_PREFIXES.some((p) => spec.startsWith(p));
      const shortName = alias ?? spec.split('.').pop() ?? spec;
      imports.push({
        specifier: spec,
        isExternal,
        ...(isExternal ? { externalPackage: spec.split('.').slice(0, 2).join('.') } : {}),
        importedNames: [shortName],
        line,
      });
    }

    // Track character ranges owned by classes/objects/interfaces so we distinguish member vs top-level funs
    interface TypeRange {
      name: string;
      start: number;
      end: number;
      isController: boolean;
      isActivity: boolean;
      basePath: string;
      classHasAuth: boolean;
      memberTypes: Record<string, string>;
    }
    const typeRanges: TypeRange[] = [];

    // 3. Classes, data classes, sealed/enum classes, objects, interfaces
    const typeRe =
      /(?:^|\n)[ \t]*(?:(?:public|private|internal|protected|open|final|abstract|sealed|data|enum|inner|annotation|value)\s+)*(class|interface|object)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*<[^>]*>)?(?:\s*(?:private|internal|protected)?\s*constructor)?/g;
    let tm: RegExpExecArray | null;
    while ((tm = typeRe.exec(clean)) !== null) {
      const declKeyword = tm[1]!;
      const typeName = tm[2]!;
      const matchStart = tm.index + (tm[0].startsWith('\n') ? 1 : 0);
      const startLine = lineNumberAt(src, matchStart);
      const annotations = extractLeadingAnnotations(lines, startLine - 1);
      const lineText = lines[startLine - 1] ?? '';
      const isDataClass = /\bdata\s+class\b/.test(lineText);
      const isPrivate =
        /\bprivate\s+(?:data\s+|sealed\s+|enum\s+)?(?:class|interface|object)\b/.test(lineText);

      // Parse primary constructor parameters and supertypes up to '{' or newline
      let cursor = tm.index + tm[0].length;
      const memberTypes: Record<string, string> = {};
      while (cursor < clean.length && /\s/.test(clean[cursor]!)) cursor++;
      if (clean[cursor] === '(') {
        const closeParen = findMatchingDelim(clean, cursor, '(', ')');
        if (closeParen !== -1) {
          const ctorText = clean.slice(cursor + 1, closeParen);
          const parsedParams = parseParamTypes(ctorText);
          Object.assign(memberTypes, parsedParams.types);
          Object.assign(fieldTypes, parsedParams.types);
          cursor = closeParen + 1;
        }
      }

      // Check supertypes between cursor and '{' or end of declaration line
      let braceIdx = -1;
      let headerEnd = cursor;
      for (let i = cursor; i < clean.length; i++) {
        if (clean[i] === '{') {
          braceIdx = i;
          headerEnd = i;
          break;
        }
        if (clean[i] === '\n') {
          // Stop if next non-empty token is not ':' or continuation
          const rest = clean.slice(i + 1, i + 40).trimStart();
          if (!rest.startsWith(':') && !rest.startsWith(',')) {
            headerEnd = i;
            break;
          }
        }
      }

      const headerTail = clean.slice(cursor, headerEnd);
      const extendsNames: string[] = [];
      const implementsNames: string[] = [];
      const colonIdx = headerTail.indexOf(':');
      if (colonIdx !== -1) {
        const superPart = headerTail.slice(colonIdx + 1);
        const superMatches = superPart.match(/[A-Z][A-Za-z0-9_]*/g) ?? [];
        for (const sup of superMatches) {
          if (declKeyword === 'interface') {
            extendsNames.push(sup);
          } else if (new RegExp(`${sup}\\s*(?:<[^>]*>)?\\s*\\(`).test(superPart)) {
            extendsNames.push(sup);
          } else {
            implementsNames.push(sup);
          }
        }
      }

      let endIdx = headerEnd;
      if (braceIdx !== -1) {
        const closeBrace = findMatchingDelim(clean, braceIdx, '{', '}');
        if (closeBrace !== -1) endIdx = closeBrace;
      }
      const endLine = lineNumberAt(src, endIdx);

      // Scan class body for field types (val/var declarations at class body level)
      if (braceIdx !== -1 && endIdx > braceIdx) {
        const classCleanBody = clean.slice(braceIdx + 1, endIdx);
        const propTypedRe =
          /\b(?:val|var)\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z_][A-Za-z0-9_]*)/g;
        let pm: RegExpExecArray | null;
        while ((pm = propTypedRe.exec(classCleanBody)) !== null) {
          memberTypes[pm[1]!] = pm[2]!;
          fieldTypes[pm[1]!] = pm[2]!;
        }
        const propCtorRe =
          /\b(?:val|var)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Z][A-Za-z0-9_]*)\s*\(/g;
        while ((pm = propCtorRe.exec(classCleanBody)) !== null) {
          if (!memberTypes[pm[1]!]) {
            memberTypes[pm[1]!] = pm[2]!;
            fieldTypes[pm[1]!] = pm[2]!;
          }
        }
      }

      const isActivity = extendsNames.some((e) => /Activity$/i.test(e));
      const isViewModel = extendsNames.some((e) => /ViewModel$/i.test(e));
      const isSpringBoot = annotations.some((a) => a.includes('@SpringBootApplication'));
      const isController = annotations.some((a) => /@(?:RestController|Controller)\b/.test(a));
      const isEntity = annotations.some((a) => /@(?:Entity|Serializable)\b/.test(a)) || isDataClass;
      const classHasAuth = annotations.some((a) => AUTH_ANNOTATION_RE.test(a));

      if (isSpringBoot || isActivity) {
        isServerBootstrap = true;
      }
      if (isEntity) {
        models.push({
          name: typeName,
          filePath: file.path,
          line: startLine,
          framework: 'kotlin_data',
        });
      }

      let basePath = '';
      for (const a of annotations) {
        if (a.includes('@RequestMapping')) {
          const pm = a.match(/["']([^"']+)["']/);
          if (pm) basePath = pm[1]!;
        }
      }

      const kind =
        isEntity && isDataClass ? 'model' : declKeyword === 'interface' ? 'interface' : 'class';
      if (!isPrivate) {
        exports.push({
          name: typeName,
          kind,
          line: startLine,
          isDefault: false,
        });
      }

      symbols.push({
        key: makeNodeKey(kind, file.path, typeName),
        kind,
        name: typeName,
        qualifiedName: typeName,
        path: file.path,
        startLine,
        endLine,
        exported: !isPrivate,
        complexity: 1,
        calls: [],
        extendsNames,
        implementsNames,
        emptyCatches: [],
        conditionalBranches: [],
        rendersComponents: [],
        annotations: [
          ...annotations,
          ...(isActivity ? ['@AndroidActivity'] : []),
          ...(isViewModel ? ['@ViewModel'] : []),
          ...(isDataClass ? ['data class'] : []),
        ],
      });

      if (braceIdx !== -1 && endIdx > braceIdx) {
        typeRanges.push({
          name: typeName,
          start: braceIdx,
          end: endIdx,
          isController,
          isActivity,
          basePath,
          classHasAuth,
          memberTypes,
        });
      }
    }

    // 4. Functions (both top-level and class methods)
    const funRe =
      /(?:^|\n)[ \t]*(?:@[A-Za-z_][A-Za-z0-9_]*(?:\([^)]*\))?\s+)*(?:(?:public|private|internal|protected|override|open|final|abstract|suspend|inline|operator|infix|tailrec|external)\s+)*fun\s+(?:<[^>]*>\s+)?(?:[A-Za-z_][A-Za-z0-9_<>.?]*\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
    let fm: RegExpExecArray | null;
    while ((fm = funRe.exec(clean)) !== null) {
      const fnName = fm[1]!;
      const matchStart = fm.index + (fm[0].startsWith('\n') ? 1 : 0);
      const startLine = lineNumberAt(src, matchStart);
      const annotations = extractLeadingAnnotations(lines, startLine - 1);
      const isComposable = annotations.some((a) => a.includes('@Composable'));
      const isPrivate = /\bprivate\s+(?:suspend\s+|override\s+)?fun\b/.test(fm[0]);
      const isSuspend = /\bsuspend\s+fun\b/.test(fm[0]);

      const openParenIdx = fm.index + fm[0].length - 1;
      const closeParenIdx = findMatchingDelim(clean, openParenIdx, '(', ')');
      if (closeParenIdx === -1) continue;

      const paramText = clean.slice(openParenIdx + 1, closeParenIdx);
      const { names: paramNames, types: paramTypes } = parseParamTypes(paramText);

      // Find enclosing class (innermost)
      const ownerType = typeRanges
        .filter((tr) => matchStart > tr.start && matchStart < tr.end)
        .sort((a, b) => a.end - a.start - (b.end - b.start))[0];

      // Determine body range (either `{ ... }` or expression body `= ...`)
      let bodyStart = -1;
      let bodyEnd = closeParenIdx;
      for (let i = closeParenIdx + 1; i < clean.length; i++) {
        if (clean[i] === '{') {
          bodyStart = i;
          const closeBrace = findMatchingDelim(clean, i, '{', '}');
          bodyEnd = closeBrace !== -1 ? closeBrace : i;
          break;
        }
        if (clean[i] === '=') {
          bodyStart = i + 1;
          // Expression body: if it opens a block `{` on the same line, match that brace; else end at blank line or next top-level decl
          const lineEndIdx = clean.indexOf('\n', i);
          const sameLine = clean.slice(i + 1, lineEndIdx === -1 ? clean.length : lineEndIdx);
          const inlineBrace = sameLine.indexOf('{');
          if (inlineBrace !== -1) {
            const absBrace = i + 1 + inlineBrace;
            const closeBrace = findMatchingDelim(clean, absBrace, '{', '}');
            bodyEnd = closeBrace !== -1 ? closeBrace : absBrace;
          } else {
            bodyEnd = lineEndIdx === -1 ? clean.length : lineEndIdx;
          }
          break;
        }
        if (clean[i] === '\n') {
          // Abstract/interface method with no body
          const nextTrim = clean.slice(i + 1, i + 30).trimStart();
          if (!nextTrim.startsWith('{') && !nextTrim.startsWith('=')) {
            bodyEnd = i;
            break;
          }
        }
      }

      const endLine = lineNumberAt(src, bodyEnd);
      const combinedTypes = {
        ...fieldTypes,
        ...(ownerType?.memberTypes ?? {}),
        ...paramTypes,
      };

      const rawBody =
        bodyStart !== -1 && bodyEnd > bodyStart ? src.slice(bodyStart, bodyEnd + 1) : '';
      const cleanBody =
        bodyStart !== -1 && bodyEnd > bodyStart ? clean.slice(bodyStart, bodyEnd + 1) : '';

      const bodyMetrics = extractBodyCallsAndMetrics(
        rawBody,
        cleanBody,
        bodyStart !== -1 ? bodyStart : matchStart,
        src,
        combinedTypes,
        isComposable,
      );

      if (bodyMetrics.throwsNotImplemented) {
        todos.push({
          kind: 'STUB',
          text: `Function ${fnName} calls TODO()`,
          line: startLine,
        });
      }

      if (fnName === 'main' && !ownerType) {
        hasMainMethod = true;
      }
      if (annotations.some((a) => a.includes('@Scheduled'))) {
        isScheduledJob = true;
      }

      const qualifiedName = ownerType ? `${ownerType.name}.${fnName}` : fnName;
      const sig = paramNames.join(',');
      const symKind = ownerType ? 'method' : 'function';

      if (!ownerType && !isPrivate) {
        exports.push({
          name: fnName,
          kind: 'function',
          line: startLine,
          isDefault: false,
        });
      }

      symbols.push({
        key: makeNodeKey(symKind, file.path, qualifiedName, sig),
        kind: symKind,
        name: fnName,
        qualifiedName,
        signature: sig,
        path: file.path,
        startLine,
        endLine,
        exported: !isPrivate,
        isAsync: isSuspend,
        extendsNames: [],
        implementsNames: [],
        annotations,
        ...bodyMetrics,
      });

      allCalls.push(...bodyMetrics.calls);

      // Android Activity entry route
      if (ownerType?.isActivity && fnName === 'onCreate') {
        routes.push({
          method: 'ACTIVITY',
          path: `/${ownerType.name}`,
          fullPath: `/${ownerType.name}`,
          middlewares: [],
          handlerName: qualifiedName,
          filePath: file.path,
          line: startLine,
          framework: 'android',
          hasAuthIndicator: false,
          isMutating: false,
        });
      }

      // Jetpack Compose top-level App / Screen entry composables
      if (isComposable && !ownerType && !isPrivate && /(?:App|Screen)$/.test(fnName)) {
        routes.push({
          method: 'SCREEN',
          path: `/${fnName}`,
          fullPath: `/${fnName}`,
          middlewares: [],
          handlerName: fnName,
          filePath: file.path,
          line: startLine,
          framework: 'android',
          hasAuthIndicator: false,
          isMutating: false,
        });
      }

      // Spring Boot Kotlin Controller mappings
      if (ownerType?.isController) {
        for (const a of annotations) {
          for (const [annName, httpMethod] of Object.entries(SPRING_MAPPING_METHODS)) {
            if (a.includes(`@${annName}`)) {
              const pm = a.match(/["']([^"']+)["']/);
              const subPath = pm ? pm[1]! : '';
              const fullPath = `${ownerType.basePath}/${subPath}`.replace(/\/+/g, '/') || '/';
              routes.push({
                method: httpMethod,
                path: subPath || '/',
                fullPath: fullPath.startsWith('/') ? fullPath : `/${fullPath}`,
                middlewares: [],
                handlerName: qualifiedName,
                filePath: file.path,
                line: startLine,
                framework: 'spring',
                hasAuthIndicator:
                  ownerType.classHasAuth || annotations.some((ma) => AUTH_ANNOTATION_RE.test(ma)),
                isMutating: MUTATING_METHODS.has(httpMethod),
              });
            }
          }
        }
      }
    }

    // 5. Unsafe calls (Runtime.exec, raw SQL string concatenation)
    const execRe = /Runtime\.getRuntime\(\)\.exec\s*\([^)]*\)/g;
    let um: RegExpExecArray | null;
    while ((um = execRe.exec(src)) !== null) {
      unsafeCalls.push({
        kind: 'exec',
        line: lineNumberAt(src, um.index),
        snippet: um[0].slice(0, 120),
      });
    }
    const sqlRe = /["']\s*(?:SELECT|INSERT|UPDATE|DELETE)\b[^"'\n]*\$\{?[^"'\n]+["']/gi;
    while ((um = sqlRe.exec(src)) !== null) {
      unsafeCalls.push({
        kind: 'sql_concat',
        line: lineNumberAt(src, um.index),
        snippet: um[0].slice(0, 140),
      });
    }

    return {
      path: file.path,
      language: 'Kotlin',
      lineCount,
      symbols,
      imports,
      exports,
      calls: allCalls,
      routes,
      models,
      todos,
      diagnostics,
      parseFailed: false,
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
