import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const ownerSchema = new Schema(
  {
    type: { type: String, enum: ['user', 'guest'], required: true },
    id: { type: Schema.Types.ObjectId, required: true },
  },
  { _id: false, strict: 'throw' },
);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String },
    googleSub: { type: String },
    emailVerifiedAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' },
);
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ googleSub: 1 }, { unique: true, sparse: true });

const sessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    isGuest: { type: Boolean, required: true, default: true },
    csrfHash: { type: String, required: true },
    googleNonce: { type: String, default: null },
    expiresAt: { type: Date, required: true },
    lastSeenAt: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: true, strict: 'throw' },
);
sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ userId: 1 });

const authTokenSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: ['verify', 'reset'], required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' },
);
authTokenSchema.index({ tokenHash: 1 }, { unique: true });
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const repositorySchema = new Schema(
  {
    githubId: { type: Number, required: true },
    owner: { type: String, required: true },
    name: { type: String, required: true },
    fullName: { type: String, required: true },
    url: { type: String, required: true },
    description: { type: String, default: '' },
    defaultBranch: { type: String, required: true },
    sizeKb: { type: Number, required: true, default: 0 },
    languages: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, strict: 'throw' },
);
repositorySchema.index({ githubId: 1 }, { unique: true });

const stageSchema = new Schema(
  {
    stage: { type: String, required: true },
    status: { type: String, required: true },
    done: { type: Number, required: true, default: 0 },
    total: { type: Number, required: true, default: 0 },
    message: { type: String, default: '' },
    startedAt: { type: Date },
    completedAt: { type: Date },
  },
  { _id: false, strict: 'throw' },
);

const analysisSchema = new Schema(
  {
    owner: { type: ownerSchema, required: true },
    repositoryId: { type: Schema.Types.ObjectId, ref: 'Repository', required: true },
    commitSha: { type: String, required: true },
    analyzerVersion: { type: String, required: true },
    scopePath: { type: String, default: '' },
    status: {
      type: String,
      enum: ['queued', 'running', 'succeeded', 'partial', 'failed', 'cancelled'],
      required: true,
      default: 'queued',
    },
    stages: { type: [stageSchema], default: [] },
    coverage: { type: Schema.Types.Mixed, default: {} },
    detectedTech: { type: Schema.Types.Mixed, default: {} },
    manifestPaths: { type: [String], default: [] },
    limitations: { type: [String], default: [] },
    leaseUntil: { type: Date, default: null },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: () => new Date() },
    idempotencyKey: { type: String, default: null },
    error: {
      type: new Schema(
        {
          code: { type: String, required: true },
          message: { type: String, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' },
);
analysisSchema.index({ status: 1, leaseUntil: 1 });
analysisSchema.index({ repositoryId: 1, commitSha: 1, analyzerVersion: 1, scopePath: 1 });
analysisSchema.index({ 'owner.id': 1, createdAt: -1 });
analysisSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const analysisHistorySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    analysisId: { type: Schema.Types.ObjectId, ref: 'Analysis', required: true },
    title: { type: String, required: true, maxlength: 100 },
    repoFullName: { type: String, required: true },
    searchText: { type: String, required: true, lowercase: true },
  },
  { timestamps: true, strict: 'throw' },
);
analysisHistorySchema.index({ userId: 1, updatedAt: -1 });
analysisHistorySchema.index({ userId: 1, searchText: 1 });
analysisHistorySchema.index({ userId: 1, analysisId: 1 }, { unique: true });

const searchHistorySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    query: { type: String, required: true, maxlength: 100 },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true, strict: 'throw' },
);
searchHistorySchema.index({ userId: 1, createdAt: -1 });
searchHistorySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const fileRelationSchema = new Schema(
  {
    analysisId: { type: Schema.Types.ObjectId, ref: 'Analysis', required: true },
    kind: { type: String, enum: ['node', 'edge'], required: true },
    key: { type: String, required: true },
    nodeKind: { type: String },
    edgeKind: { type: String },
    name: { type: String },
    qualifiedName: { type: String },
    path: { type: String },
    lines: { type: [Number], default: undefined },
    parentKey: { type: String },
    from: { type: String },
    to: { type: String },
    confidence: { type: String },
    label: { type: String },
    count: { type: Number },
    line: { type: Number },
    metrics: { type: Schema.Types.Mixed },
    meta: { type: Schema.Types.Mixed },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' },
);
fileRelationSchema.index({ analysisId: 1, key: 1 }, { unique: true });
fileRelationSchema.index({ analysisId: 1, from: 1 });
fileRelationSchema.index({ analysisId: 1, to: 1 });
fileRelationSchema.index({ analysisId: 1, path: 1 });
fileRelationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const executionFlowSchema = new Schema(
  {
    analysisId: { type: Schema.Types.ObjectId, ref: 'Analysis', required: true },
    entryKey: { type: String, required: true },
    title: { type: String, required: true },
    type: { type: String, required: true },
    pathConfidence: { type: String, required: true },
    nodes: { type: [Schema.Types.Mixed], default: [] },
    edges: { type: [Schema.Types.Mixed], default: [] },
    truncated: { type: Boolean, default: false },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' },
);
executionFlowSchema.index({ analysisId: 1, entryKey: 1 }, { unique: true });
executionFlowSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const evidenceSchema = new Schema(
  {
    analysisId: { type: Schema.Types.ObjectId, ref: 'Analysis', required: true },
    evidenceKey: { type: String, required: true },
    type: { type: String, enum: ['source', 'parser', 'metadata', 'advisory'], required: true },
    path: { type: String, required: true },
    startLine: { type: Number, required: true },
    endLine: { type: Number, required: true },
    excerpt: { type: String, required: true, maxlength: 2200 },
    parserFact: { type: Schema.Types.Mixed, default: {} },
    contentHash: { type: String, required: true },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' },
);
evidenceSchema.index({ analysisId: 1, path: 1 });
evidenceSchema.index({ analysisId: 1, evidenceKey: 1 }, { unique: true });
evidenceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const findingSchema = new Schema(
  {
    analysisId: { type: Schema.Types.ObjectId, ref: 'Analysis', required: true },
    ruleId: { type: String, required: true },
    fingerprint: { type: String, required: true },
    category: { type: String, required: true },
    severity: { type: String, enum: ['critical', 'high', 'medium', 'low'], required: true },
    status: { type: String, enum: ['confirmed', 'potential'], required: true },
    confidence: { type: String, enum: ['high', 'medium', 'low'], default: 'high' },
    analysisMethod: {
      type: String,
      enum: ['deterministic_rule', 'static_analysis', 'ai_interpreted', 'unverified_hypothesis'],
      default: 'deterministic_rule',
    },
    title: { type: String, required: true },
    description: { type: String, required: true },
    suggestedResolution: { type: String, default: '' },
    lineReference: { type: String, default: '' },
    evidenceIds: { type: [String], required: true },
    nodeKeys: { type: [String], default: [] },
    affectedFiles: { type: [String], default: [] },
    affectedSymbols: { type: [String], default: [] },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' },
);
findingSchema.index({ analysisId: 1, severity: 1 });
findingSchema.index({ analysisId: 1, ruleId: 1, fingerprint: 1 }, { unique: true });
findingSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const reportSchema = new Schema(
  {
    analysisId: { type: Schema.Types.ObjectId, ref: 'Analysis', required: true },
    sections: { type: [Schema.Types.Mixed], default: [] },
    charts: { type: Schema.Types.Mixed, default: {} },
    cycles: { type: [Schema.Types.Mixed], default: [] },
    aiStatus: { type: String, enum: ['available', 'unavailable', 'partial'], required: true },
    aiProvider: { type: String, default: 'null' },
    aiModel: { type: String, default: 'none' },
    aiErrors: { type: [String], default: [] },
    droppedAiClaims: { type: Number, default: 0 },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' },
);
reportSchema.index({ analysisId: 1 }, { unique: true });
reportSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const recommendationSchema = new Schema(
  {
    analysisId: { type: Schema.Types.ObjectId, ref: 'Analysis', required: true },
    findingIds: { type: [Schema.Types.ObjectId], default: [] },
    improvementType: {
      type: String,
      enum: ['engineering', 'product_feature'],
      default: 'engineering',
    },
    title: { type: String, required: true },
    explanation: { type: String, required: true },
    problemIdentified: { type: String, default: '' },
    whyItMatters: { type: String, default: '' },
    suggestedSolution: { type: String, default: '' },
    reason: { type: String, required: true },
    category: { type: String, required: true },
    severity: { type: String, enum: ['critical', 'high', 'medium', 'low'], required: true },
    complexity: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    confidence: { type: String, enum: ['high', 'medium', 'low'], required: true },
    priorityRank: { type: Number, required: true },
    evidenceIds: { type: [String], required: true },
    affectedFiles: { type: [String], default: [] },
    affectedSymbols: { type: [String], default: [] },
    graphNodeKeys: { type: [String], default: [] },
    flowNodeIds: { type: [String], default: [] },
    expectedBenefit: { type: String, required: true },
    implementationApproach: { type: String, required: true },
    verificationApproach: { type: String, required: true },
    productDetails: { type: Schema.Types.Mixed, default: null },
    source: {
      type: String,
      enum: ['deterministic', 'ai_enhanced', 'ai_generated'],
      default: 'deterministic',
    },
    state: {
      type: String,
      enum: [
        'Identified',
        'Proposed',
        'Approved',
        'Rejected',
        'Dismissed',
        'Implemented',
        'Tested',
        'TestFailed',
        'Verified',
      ],
      default: 'Identified',
    },
    stateHistory: {
      type: [
        new Schema(
          {
            state: { type: String, required: true },
            at: { type: Date, required: true },
            note: { type: String },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    saved: { type: Boolean, default: false },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' },
);
recommendationSchema.index({ analysisId: 1, priorityRank: 1 });
recommendationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const codeChangeSchema = new Schema(
  {
    recommendationId: { type: Schema.Types.ObjectId, ref: 'Recommendation', required: true },
    analysisId: { type: Schema.Types.ObjectId, ref: 'Analysis', required: true },
    diff: { type: String, required: true, maxlength: 102400 },
    diffHash: { type: String, required: true },
    rationale: { type: String, default: '' },
    files: {
      type: [
        new Schema(
          {
            path: { type: String, required: true },
            before: { type: String, required: true },
            after: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    approval: {
      type: new Schema(
        {
          sessionId: { type: Schema.Types.ObjectId, required: true },
          at: { type: Date, required: true },
          hash: { type: String, required: true },
          decision: { type: String, enum: ['approve', 'reject'], required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    applyResult: {
      type: new Schema(
        {
          appliedAt: { type: Date, required: true },
          syntaxOk: { type: Boolean, required: true },
          diagnostics: { type: [String], default: [] },
          label: { type: String, default: 'Implemented (not tested)' },
        },
        { _id: false },
      ),
      default: null,
    },
    testRun: { type: Schema.Types.Mixed, default: null },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' },
);
codeChangeSchema.index({ recommendationId: 1, createdAt: -1 });
codeChangeSchema.index({ analysisId: 1 });
codeChangeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const jobsUsageSchema = new Schema(
  {
    subjectKey: { type: String, required: true },
    day: { type: String, required: true },
    count: { type: Number, required: true },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true, strict: 'throw' },
);
jobsUsageSchema.index({ subjectKey: 1, day: 1 }, { unique: true });
jobsUsageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

function registerModel<TSchema extends Schema>(
  name: string,
  schema: TSchema,
): mongoose.Model<InferSchemaType<TSchema>> {
  return (
    (mongoose.models[name] as mongoose.Model<InferSchemaType<TSchema>> | undefined) ??
    mongoose.model<InferSchemaType<TSchema>>(name, schema)
  );
}

export const UserModel = registerModel('User', userSchema);
export const SessionModel = registerModel('Session', sessionSchema);
export const AuthTokenModel = registerModel('AuthToken', authTokenSchema);
export const RepositoryModel = registerModel('Repository', repositorySchema);
export const AnalysisModel = registerModel('Analysis', analysisSchema);
export const AnalysisHistoryModel = registerModel('AnalysisHistory', analysisHistorySchema);
export const SearchHistoryModel = registerModel('SearchHistory', searchHistorySchema);
export const FileRelationModel = registerModel('FileRelation', fileRelationSchema);
export const ExecutionFlowModel = registerModel('ExecutionFlow', executionFlowSchema);
export const EvidenceModel = registerModel('Evidence', evidenceSchema);
export const FindingModel = registerModel('Finding', findingSchema);
export const ReportModel = registerModel('Report', reportSchema);
export const RecommendationModel = registerModel('Recommendation', recommendationSchema);
export const CodeChangeModel = registerModel('CodeChange', codeChangeSchema);
export const JobsUsageModel = registerModel('JobsUsage', jobsUsageSchema);

export async function ensureAllIndexes(): Promise<void> {
  const models = [
    UserModel,
    SessionModel,
    AuthTokenModel,
    RepositoryModel,
    AnalysisModel,
    AnalysisHistoryModel,
    SearchHistoryModel,
    FileRelationModel,
    ExecutionFlowModel,
    EvidenceModel,
    FindingModel,
    ReportModel,
    RecommendationModel,
    CodeChangeModel,
    JobsUsageModel,
  ];
  await Promise.all(models.map((m) => m.syncIndexes()));
}

export async function deleteAnalysisCascade(analysisId: mongoose.Types.ObjectId): Promise<void> {
  await Promise.all([
    FileRelationModel.deleteMany({ analysisId }),
    ExecutionFlowModel.deleteMany({ analysisId }),
    EvidenceModel.deleteMany({ analysisId }),
    FindingModel.deleteMany({ analysisId }),
    ReportModel.deleteMany({ analysisId }),
    RecommendationModel.deleteMany({ analysisId }),
    CodeChangeModel.deleteMany({ analysisId }),
    AnalysisHistoryModel.deleteMany({ analysisId }),
    AnalysisModel.deleteOne({ _id: analysisId }),
  ]);
}

export type AnalysisDoc = InferSchemaType<typeof analysisSchema> & {
  _id: mongoose.Types.ObjectId;
};
