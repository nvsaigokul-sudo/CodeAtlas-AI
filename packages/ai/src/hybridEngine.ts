import type { AiProvider, TokenUsage } from './types.js';
import type { PreparedAiContext } from './contextBuilder.js';
import {
  EngineeringAssessmentSchema,
  EngineeringImprovementsOutputSchema,
  ProductFeaturesOutputSchema,
  RepositoryUnderstandingSchema,
  STAGE_PROMPTS,
  type AiCodeImprovement,
  type AiInterpretedFinding,
  type EngineeringAssessmentOutput,
  type ProductFeatureRecommendation,
  type RepositoryUnderstandingOutput,
} from './prompts.js';
import {
  filterValidEvidenceIds,
  filterValidFilePaths,
  hasForbiddenClaim,
  sanitizeAiPlainText,
  type ValidationManifest,
} from './validator.js';

export interface HybridAiAnalysisResult {
  provider: string;
  model: string;
  status: 'available' | 'partial' | 'unavailable';
  understanding: RepositoryUnderstandingOutput | null;
  assessment: EngineeringAssessmentOutput | null;
  aiFindings: AiInterpretedFinding[];
  codeImprovements: AiCodeImprovement[];
  productFeatures: ProductFeatureRecommendation[];
  droppedItems: number;
  stagesCompleted: number;
  totalStages: number;
  usage: TokenUsage;
  errors: string[];
}

export async function runHybridAiAnalysis(options: {
  provider: AiProvider;
  context: PreparedAiContext;
  existingFindingTitles: string[];
  signal: AbortSignal;
  onStageProgress?: (done: number, total: number, message: string) => Promise<void> | void;
}): Promise<HybridAiAnalysisResult> {
  const { provider, context, existingFindingTitles, signal, onStageProgress } = options;
  const totalStages = 4;

  const result: HybridAiAnalysisResult = {
    provider: provider.name,
    model: provider.modelName,
    status: 'unavailable',
    understanding: null,
    assessment: null,
    aiFindings: [],
    codeImprovements: [],
    productFeatures: [],
    droppedItems: 0,
    stagesCompleted: 0,
    totalStages,
    usage: { inputTokens: 0, outputTokens: 0 },
    errors: [],
  };

  if (provider.name === 'null' || context.allEvidenceIds.size === 0) {
    return result;
  }

  const manifest: ValidationManifest = {
    suppliedEvidenceIds: context.allEvidenceIds,
    fileLineCounts: context.fileLineCounts,
    allFilePaths: context.allFilePaths,
    symbolNames: context.symbolNames,
  };

  const fallbackEvidenceId = Array.from(context.allEvidenceIds)[0]!;
  const existingTitlesLower = new Set(existingFindingTitles.map((t) => t.toLowerCase().trim()));

  const addUsage = (u: TokenUsage) => {
    result.usage.inputTokens += u.inputTokens;
    result.usage.outputTokens += u.outputTokens;
  };

  // STAGE 1: Repository Understanding & Architecture
  try {
    await onStageProgress?.(
      0,
      totalStages,
      `Analyzing repository purpose & architecture (${provider.modelName})`,
    );
    const res = await provider.generateStructured({
      task: 'repository_understanding',
      system: STAGE_PROMPTS.repositoryUnderstanding,
      data: context.understandingPayload,
      schema: RepositoryUnderstandingSchema,
      maxOutputTokens: 1800,
      signal,
    });
    addUsage(res.usage);

    const out = res.output;
    const validEv = filterValidEvidenceIds(out.evidenceIds, manifest);
    const cleanedModules = out.moduleResponsibilities
      .map((m) => {
        const validPaths = filterValidFilePaths([m.modulePath], manifest);
        const modEv = filterValidEvidenceIds(m.evidenceIds, manifest);
        if (validPaths.length === 0) {
          result.droppedItems++;
          return null;
        }
        return {
          modulePath: validPaths[0]!,
          responsibility: sanitizeAiPlainText(m.responsibility),
          evidenceIds: modEv.length > 0 ? modEv : validEv.slice(0, 1),
        };
      })
      .filter((m): m is NonNullable<typeof m> => Boolean(m));

    result.understanding = {
      projectSummary: sanitizeAiPlainText(out.projectSummary),
      intendedPurpose: sanitizeAiPlainText(out.intendedPurpose),
      intendedUsers: sanitizeAiPlainText(out.intendedUsers),
      mainWorkflows: out.mainWorkflows.map(sanitizeAiPlainText).filter(Boolean),
      majorCapabilities: out.majorCapabilities.map(sanitizeAiPlainText).filter(Boolean),
      architectureStyle: sanitizeAiPlainText(out.architectureStyle),
      architectureOverview: sanitizeAiPlainText(out.architectureOverview),
      architecturalPatterns: out.architecturalPatterns.map(sanitizeAiPlainText).filter(Boolean),
      moduleResponsibilities: cleanedModules,
      dependencyObservations: sanitizeAiPlainText(out.dependencyObservations),
      evidenceIds: validEv.length > 0 ? validEv : [fallbackEvidenceId],
    };
    result.stagesCompleted++;
    await onStageProgress?.(
      1,
      totalStages,
      'Completed repository understanding & architecture analysis',
    );
  } catch (err) {
    result.errors.push(`Understanding stage: ${err instanceof Error ? err.message : String(err)}`);
  }

  // STAGE 2: Engineering Assessment (Quality, Security, Performance, Technical Debt, AI Findings)
  try {
    const res = await provider.generateStructured({
      task: 'engineering_assessment',
      system: STAGE_PROMPTS.engineeringAssessment,
      data: {
        ...context.assessmentPayload,
        ...(result.understanding
          ? {
              projectPurpose: result.understanding.projectSummary,
              architectureStyle: result.understanding.architectureStyle,
            }
          : {}),
      },
      schema: EngineeringAssessmentSchema,
      maxOutputTokens: 2200,
      signal,
    });
    addUsage(res.usage);

    const out = res.output;
    const validTopEv = filterValidEvidenceIds(out.evidenceIds, manifest);

    const validatedFindings: AiInterpretedFinding[] = [];
    for (const f of out.aiFindings) {
      if (hasForbiddenClaim(f.title) || hasForbiddenClaim(f.explanation)) {
        result.droppedItems++;
        continue;
      }
      const evIds = filterValidEvidenceIds(f.evidenceIds, manifest);
      const files = filterValidFilePaths(f.affectedFiles, manifest);
      if (evIds.length === 0) {
        result.droppedItems++;
        continue;
      }
      if (existingTitlesLower.has(f.title.toLowerCase().trim())) {
        result.droppedItems++;
        continue;
      }
      validatedFindings.push({
        ...f,
        title: sanitizeAiPlainText(f.title),
        explanation: sanitizeAiPlainText(f.explanation),
        suggestedResolution: sanitizeAiPlainText(f.suggestedResolution),
        affectedFiles: files,
        evidenceIds: evIds,
      });
    }

    result.aiFindings = validatedFindings;
    result.assessment = {
      codeQualitySummary: sanitizeAiPlainText(out.codeQualitySummary),
      errorHandlingAndValidation: sanitizeAiPlainText(out.errorHandlingAndValidation),
      securityAssessment: sanitizeAiPlainText(out.securityAssessment),
      performanceAssessment: sanitizeAiPlainText(out.performanceAssessment),
      technicalDebtAssessment: sanitizeAiPlainText(out.technicalDebtAssessment),
      strengths: out.strengths.filter((s) => !hasForbiddenClaim(s)).map(sanitizeAiPlainText),
      weaknesses: out.weaknesses.filter((s) => !hasForbiddenClaim(s)).map(sanitizeAiPlainText),
      prioritizedRoadmap: out.prioritizedRoadmap.map(sanitizeAiPlainText),
      aiFindings: validatedFindings,
      evidenceIds: validTopEv.length > 0 ? validTopEv : [fallbackEvidenceId],
    };
    result.stagesCompleted++;
    await onStageProgress?.(
      2,
      totalStages,
      'Completed engineering quality, security & debt assessment',
    );
  } catch (err) {
    result.errors.push(`Assessment stage: ${err instanceof Error ? err.message : String(err)}`);
  }

  // STAGE 3: Code & Engineering Improvements (Category A)
  try {
    const res = await provider.generateStructured({
      task: 'engineering_improvements',
      system: STAGE_PROMPTS.engineeringImprovements,
      data: {
        ...context.improvementsPayload,
        ...(result.understanding ? { projectPurpose: result.understanding.projectSummary } : {}),
      },
      schema: EngineeringImprovementsOutputSchema,
      maxOutputTokens: 2200,
      signal,
    });
    addUsage(res.usage);

    const seenTitles = new Set(existingTitlesLower);
    for (const imp of res.output.improvements) {
      if (hasForbiddenClaim(imp.title) || hasForbiddenClaim(imp.problemIdentified)) {
        result.droppedItems++;
        continue;
      }
      const evIds = filterValidEvidenceIds(imp.evidenceIds, manifest);
      const files = filterValidFilePaths(imp.affectedFiles, manifest);
      if (evIds.length === 0) {
        result.droppedItems++;
        continue;
      }
      const normTitle = imp.title.toLowerCase().trim();
      if (seenTitles.has(normTitle)) {
        result.droppedItems++;
        continue;
      }
      seenTitles.add(normTitle);
      result.codeImprovements.push({
        ...imp,
        title: sanitizeAiPlainText(imp.title),
        problemIdentified: sanitizeAiPlainText(imp.problemIdentified),
        whyItMatters: sanitizeAiPlainText(imp.whyItMatters),
        suggestedSolution: sanitizeAiPlainText(imp.suggestedSolution),
        implementationApproach: sanitizeAiPlainText(imp.implementationApproach),
        verificationApproach: sanitizeAiPlainText(imp.verificationApproach),
        expectedTechnicalBenefit: sanitizeAiPlainText(imp.expectedTechnicalBenefit),
        affectedFiles: files,
        evidenceIds: evIds,
      });
    }
    result.stagesCompleted++;
    await onStageProgress?.(3, totalStages, 'Generated evidence-grounded engineering improvements');
  } catch (err) {
    result.errors.push(
      `Code improvements stage: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // STAGE 4: Repository-Specific Product Feature Recommendations (Category B)
  try {
    const res = await provider.generateStructured({
      task: 'product_features',
      system: STAGE_PROMPTS.productFeatures,
      data: {
        ...context.productFeaturesPayload,
        ...(result.understanding
          ? {
              understoodPurpose: result.understanding.intendedPurpose,
              intendedUsers: result.understanding.intendedUsers,
              existingCapabilities: result.understanding.majorCapabilities,
              mainWorkflows: result.understanding.mainWorkflows,
            }
          : {}),
      },
      schema: ProductFeaturesOutputSchema,
      maxOutputTokens: 2400,
      signal,
    });
    addUsage(res.usage);

    const seenFeatureNames = new Set<string>();
    for (const feat of res.output.features) {
      if (hasForbiddenClaim(feat.featureName) || hasForbiddenClaim(feat.proposedFunctionality)) {
        result.droppedItems++;
        continue;
      }
      const evIds = filterValidEvidenceIds(feat.evidenceIds, manifest);
      const modules = filterValidFilePaths(feat.relatedExistingModules, manifest);
      const normName = feat.featureName.toLowerCase().trim();
      if (seenFeatureNames.has(normName)) {
        result.droppedItems++;
        continue;
      }
      seenFeatureNames.add(normName);

      result.productFeatures.push({
        ...feat,
        featureName: sanitizeAiPlainText(feat.featureName),
        relevanceToProject: sanitizeAiPlainText(feat.relevanceToProject),
        problemSolved: sanitizeAiPlainText(feat.problemSolved),
        intendedUsers: sanitizeAiPlainText(feat.intendedUsers),
        expectedBenefit: sanitizeAiPlainText(feat.expectedBenefit),
        proposedFunctionality: sanitizeAiPlainText(feat.proposedFunctionality),
        implementationApproach: sanitizeAiPlainText(feat.implementationApproach),
        backendChanges: sanitizeAiPlainText(feat.backendChanges),
        frontendChanges: sanitizeAiPlainText(feat.frontendChanges),
        databaseChanges: sanitizeAiPlainText(feat.databaseChanges),
        externalIntegrations: sanitizeAiPlainText(feat.externalIntegrations),
        relatedExistingModules: modules,
        evidenceIds: evIds.length > 0 ? evIds : [fallbackEvidenceId],
      });
    }
    result.stagesCompleted++;
    await onStageProgress?.(
      4,
      totalStages,
      'Generated repository-specific product feature recommendations',
    );
  } catch (err) {
    result.errors.push(
      `Product features stage: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  result.status =
    result.stagesCompleted === totalStages
      ? 'available'
      : result.stagesCompleted > 0
        ? 'partial'
        : 'unavailable';

  return result;
}
