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
            if (name === 'mongoose') frameworks.add('Mongoose');
            if (name === 'prisma' || name === '@prisma/client') frameworks.add('Prisma');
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
      if (manifest.content.includes('junit')) {
        testFrameworks.add('JUnit');
      }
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
