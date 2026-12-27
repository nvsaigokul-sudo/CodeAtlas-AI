import type { DependencyInfo, DetectionResult, DiscoveryResult, ParseResult } from './types.js';

function cleanExactVersion(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

export function detectTechnologies(
  discovery: DiscoveryResult,
  parseResults: ParseResult[],
): DetectionResult {
  const frameworks = new Set<string>();
  const packageManagers = new Set<string>();
  const testFrameworks = new Set<string>();
  const dependencies: DependencyInfo[] = [];
  let expressMajorVersion: number | undefined;

  const lockfileVersions = new Map<string, string>();
  for (const lf of discovery.lockfiles) {
    if (lf.path.endsWith('package-lock.json')) {
      packageManagers.add('npm');
      try {
        const parsed = JSON.parse(lf.content) as {
          packages?: Record<string, { version?: string }>;
          dependencies?: Record<string, { version?: string }>;
        };
        if (parsed.packages) {
          for (const [pkgPath, meta] of Object.entries(parsed.packages)) {
            const m = pkgPath.match(/node_modules\/(.+)$/);
            if (m && meta.version && !m[1]!.includes('node_modules/')) {
              lockfileVersions.set(m[1]!, meta.version);
            }
          }
        } else if (parsed.dependencies) {
          for (const [name, meta] of Object.entries(parsed.dependencies)) {
            if (meta.version) lockfileVersions.set(name, meta.version);
          }
        }
      } catch {
        // Ignore malformed lockfile
      }
    } else if (lf.path.endsWith('yarn.lock')) {
      packageManagers.add('yarn');
    } else if (lf.path.endsWith('pnpm-lock.yaml')) {
      packageManagers.add('pnpm');
    }
  }

  for (const manifest of discovery.packageManifests) {
    if (manifest.path.endsWith('package.json')) {
      if (packageManagers.size === 0) packageManagers.add('npm');
      try {
        const pkg = JSON.parse(manifest.content) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        const recordDeps = (deps: Record<string, string> | undefined, dev: boolean) => {
          if (!deps) return;
          for (const [name, version] of Object.entries(deps)) {
            const exact = lockfileVersions.get(name) ?? cleanExactVersion(version);
            dependencies.push({
              name,
              version,
              ...(exact ? { exactVersion: exact } : {}),
              ecosystem: 'npm',
              dev,
              sourceFile: manifest.path,
            });
            if (name === 'express') {
              frameworks.add('Express');
              const majorMatch = (exact ?? version).match(/(\d+)/);
              if (majorMatch) expressMajorVersion = Number(majorMatch[1]);
            }
            if (name === 'react') frameworks.add('React');
            if (name === 'react-router-dom' || name === 'react-router') {
              frameworks.add('React Router');
            }
            if (name === 'next') frameworks.add('Next.js');
            if (name === 'vite') frameworks.add('Vite');
            if (name === 'tailwindcss') frameworks.add('Tailwind CSS');
            if (name === '@tanstack/react-query') frameworks.add('TanStack Query');
            if (name === 'zustand') frameworks.add('Zustand');
            if (name === '@xyflow/react') frameworks.add('React Flow');
            if (name === 'mongoose') frameworks.add('Mongoose');
            if (name === 'prisma' || name === '@prisma/client') frameworks.add('Prisma');
            if (name === '@supabase/supabase-js') frameworks.add('Supabase');
            if (name === 'pg' || name === 'postgres') frameworks.add('PostgreSQL');
            if (name === 'fastify') frameworks.add('Fastify');
            if (name === '@nestjs/core') frameworks.add('NestJS');
            if (name === 'vitest') testFrameworks.add('Vitest');
            if (name === 'jest') testFrameworks.add('Jest');
            if (name === 'mocha') testFrameworks.add('Mocha');
            if (name === '@playwright/test') testFrameworks.add('Playwright');
          }
        };
        recordDeps(pkg.dependencies, false);
        recordDeps(pkg.devDependencies, true);
      } catch {
        // Ignore invalid package.json
      }
    } else if (manifest.path.endsWith('pom.xml')) {
      packageManagers.add('Maven');
      const depRe =
        /<dependency>[\s\S]*?<groupId>([^<]+)<\/groupId>[\s\S]*?<artifactId>([^<]+)<\/artifactId>(?:[\s\S]*?<version>([^<]+)<\/version>)?[\s\S]*?<\/dependency>/g;
      let m: RegExpExecArray | null;
      while ((m = depRe.exec(manifest.content)) !== null) {
        const groupId = m[1]!.trim();
        const artifactId = m[2]!.trim();
        const version = (m[3] ?? '').trim();
        const fullName = `${groupId}:${artifactId}`;
        const exact = cleanExactVersion(version);
        dependencies.push({
          name: fullName,
          version: version || 'managed',
          ...(exact ? { exactVersion: exact } : {}),
          ecosystem: 'Maven',
          dev: artifactId.includes('test'),
          sourceFile: manifest.path,
        });
        if (artifactId.includes('spring-boot')) frameworks.add('Spring Boot');
        if (
          artifactId.includes('spring-boot-starter-data-jpa') ||
          artifactId.includes('spring-data-jpa')
        ) {
          frameworks.add('Spring Data JPA');
        }
        if (artifactId.includes('junit')) testFrameworks.add('JUnit');
      }
    } else if (
      manifest.path.endsWith('build.gradle') ||
      manifest.path.endsWith('build.gradle.kts')
    ) {
      packageManagers.add('Gradle');
      if (manifest.content.includes('org.springframework.boot')) {
        frameworks.add('Spring Boot');
      }
      if (
        manifest.content.includes('android.application') ||
        manifest.content.includes('com.android.application') ||
        /\bandroid\s*\{/.test(manifest.content)
      ) {
        frameworks.add('Android');
      }
      if (
        manifest.content.includes('kotlin.compose') ||
        manifest.content.includes('compose') ||
        manifest.content.includes('androidx.compose')
      ) {
        frameworks.add('Jetpack Compose');
      }
      if (manifest.content.includes('postgresql')) {
        frameworks.add('PostgreSQL');
      }
      if (
        manifest.content.includes('SUPABASE') ||
        manifest.content.toLowerCase().includes('supabase')
      ) {
        frameworks.add('Supabase');
      }
      if (manifest.content.includes('junit')) {
        testFrameworks.add('JUnit');
      }
      // Extract quoted Gradle string dependencies: implementation("group:artifact:version")
      const gradleDepRe =
        /(implementation|api|testImplementation|androidTestImplementation|compileOnly|runtimeOnly)\s*\(\s*["']([^"':]+:[^"':]+)(?::([^"']+))?["']\s*\)/g;
      let gm: RegExpExecArray | null;
      while ((gm = gradleDepRe.exec(manifest.content)) !== null) {
        const cfg = gm[1]!;
        const name = gm[2]!;
        const ver = gm[3] ?? 'managed';
        const exact = cleanExactVersion(ver);
        dependencies.push({
          name,
          version: ver,
          ...(exact ? { exactVersion: exact } : {}),
          ecosystem: 'Gradle',
          dev: cfg.toLowerCase().includes('test'),
          sourceFile: manifest.path,
        });
      }
    } else if (manifest.path.endsWith('libs.versions.toml')) {
      packageManagers.add('Gradle');
      const versions: Record<string, string> = {};
      const verRe = /^\s*([A-Za-z0-9_-]+)\s*=\s*["']([^"']+)["']/gm;
      let vm: RegExpExecArray | null;
      const versionsSection = manifest.content.split('[libraries]')[0] ?? manifest.content;
      while ((vm = verRe.exec(versionsSection)) !== null) {
        versions[vm[1]!] = vm[2]!;
      }
      const libRe =
        /^\s*([A-Za-z0-9_-]+)\s*=\s*\{\s*(?:group\s*=\s*["']([^"']+)["']\s*,\s*name\s*=\s*["']([^"']+)["']|module\s*=\s*["']([^"']+)["'])(?:[^}]*version\.ref\s*=\s*["']([^"']+)["']|[^}]*version\s*=\s*["']([^"']+)["'])?[^}]*\}/gm;
      let lm: RegExpExecArray | null;
      while ((lm = libRe.exec(manifest.content)) !== null) {
        const modName = lm[4] ?? `${lm[2]}:${lm[3]}`;
        const rawVer = (lm[5] ? versions[lm[5]] : lm[6]) ?? 'managed';
        const exact = cleanExactVersion(rawVer);
        dependencies.push({
          name: modName,
          version: rawVer,
          ...(exact ? { exactVersion: exact } : {}),
          ecosystem: 'Gradle',
          dev: /junit|espresso|test/i.test(modName),
          sourceFile: manifest.path,
        });
        if (modName.includes('androidx.compose')) frameworks.add('Jetpack Compose');
        if (modName.includes('postgresql')) frameworks.add('PostgreSQL');
        if (modName.includes('junit')) testFrameworks.add('JUnit');
      }
    } else if (manifest.path.toLowerCase().endsWith('androidmanifest.xml')) {
      frameworks.add('Android');
    }
  }

  // Augment framework detection from parsed AST facts
  const entryPointFiles = new Set<string>();
  for (const pr of parseResults) {
    if (pr.isServerBootstrap || pr.hasMainMethod || pr.isScheduledJob || pr.routes.length > 0) {
      entryPointFiles.add(pr.path);
    }
    for (const r of pr.routes) {
      if (r.framework === 'express') frameworks.add('Express');
      if (r.framework === 'spring') frameworks.add('Spring Boot');
      if (r.framework === 'react-router') frameworks.add('React Router');
      if (r.framework === 'android') frameworks.add('Android');
      if (r.framework === 'ktor') frameworks.add('Ktor');
    }
    for (const s of pr.symbols) {
      if (s.annotations.some((a) => a.includes('@Composable'))) {
        frameworks.add('Jetpack Compose');
      }
    }
    for (const m of pr.models) {
      if (m.framework === 'mongoose') frameworks.add('Mongoose');
      if (m.framework === 'jpa') frameworks.add('Spring Data JPA');
    }
    if (pr.isTestFile) {
      for (const imp of pr.imports) {
        if (imp.externalPackage === 'vitest') testFrameworks.add('Vitest');
        if (imp.externalPackage === 'jest' || imp.specifier.includes('jest')) {
          testFrameworks.add('Jest');
        }
        if (imp.specifier.includes('org.junit')) testFrameworks.add('JUnit');
      }
    }
  }

  return {
    languages: { ...discovery.languageCounts },
    frameworks: Array.from(frameworks).sort(),
    ...(expressMajorVersion !== undefined ? { expressMajorVersion } : {}),
    packageManagers: Array.from(packageManagers).sort(),
    testFrameworks: Array.from(testFrameworks).sort(),
    dependencies,
    entryPointFiles: Array.from(entryPointFiles).sort(),
  };
}
