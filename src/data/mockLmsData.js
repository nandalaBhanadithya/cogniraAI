// src/data/mockLmsData.js

export const initialVideos = [
  {
    id: 'vid-1',
    title: 'Module 4: Neural Network Optimization & Backpropagation Dynamics',
    course: 'Deep Learning Systems & Scalable AI (CS-482)',
    code: 'CS-482 / Mod 4',
    duration: 840, // 14 mins
    currentTime: 522, // 08:42
    instructor: 'Dr. Aris Thorne (Stanford AI Lab)',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120&auto=format&fit=crop&q=80',
    tags: ['Deep Learning', 'Optimization', 'Gradients', 'Core Curriculum'],
    level: 'Advanced',
    chapters: [
      { id: 'ch-1', time: 0, formatted: '00:00', title: 'Introduction & Loss Landscape Topology' },
      { id: 'ch-2', time: 195, formatted: '03:15', title: 'Gradient Descent Mechanics & Saddle Points' },
      { id: 'ch-3', time: 400, formatted: '06:40', title: 'Vectorized Backpropagation & Chain Rule' },
      { id: 'ch-4', time: 522, formatted: '08:42', title: 'Weight Decay, Momentum & Adaptive Rates' },
      { id: 'ch-5', time: 680, formatted: '11:20', title: 'Adam vs. RMSprop Empirical Performance' },
    ],
    transcriptPreview: `[08:15] When we observe the Hessian matrix eigenvalues in high-dimensional deep nets...
[08:42] Notice how weight decay prevents arbitrary parameter divergence along ill-conditioned ravines. By constraining the L2 norm, gradient updates remain stable.
[09:10] In Quiz #2, many struggled with chain-rule tensor shapes across fully connected batch matrices. Always verify outer product dimensions before computing Jacobian inverses.`,
    summary: 'A deep architectural dive into stochastic gradient dynamics, Jacobian tensor contraction, and momentum physics in multi-layer perceptrons and transformers.'
  },
  {
    id: 'vid-2',
    title: 'Mastering Left vs. Inner Joins Visually',
    course: 'Database Systems & High-Throughput SQL (DB-201)',
    code: 'DB-201 / Remedial',
    duration: 255, // 4m 15s
    currentTime: 0,
    instructor: 'Elena Rostova (Principal Data Architect)',
    avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=120&auto=format&fit=crop&q=80',
    tags: ['AI Recommended', 'Weak Area Remediation', 'SQL', 'Fast-Track'],
    level: 'Intermediate Remedial',
    chapters: [
      { id: 'ch-21', time: 0, formatted: '00:00', title: 'Visual Venn & Hash Join Foundations' },
      { id: 'ch-22', time: 70, formatted: '01:10', title: 'B-Tree Index Scans vs Seq Scans' },
      { id: 'ch-23', time: 150, formatted: '02:30', title: 'Diagnosing Cartesian Explosion in Left Joins' },
      { id: 'ch-24', time: 210, formatted: '03:30', title: 'EXPLAIN ANALYZE Real-World Query Plans' },
    ],
    transcriptPreview: `[00:15] Why do so many engineers confuse LEFT JOIN null preservation with INNER JOIN predicate filtering? Let's trace memory buffers.
[01:10] When an unindexed foreign key is joined, the query optimizer defaults to a nested loop or full hash spill.
[02:30] Notice in Quiz #3 where the query output duplicated records: that was caused by 1-to-many non-unique keys without grouping.`,
    summary: 'Targeted visual remediation explaining relational algebra join mechanics, index hits, and query execution plans for high-throughput Postgres databases.'
  },
  {
    id: 'vid-3',
    title: 'Interactive Backpropagation Computation Graphs',
    course: 'Deep Learning Foundations (CS-310)',
    code: 'CS-310 / Diagnostic Remedial',
    duration: 390, // 6m 30s
    currentTime: 0,
    instructor: 'Prof. Michael Chen (MIT CSAIL)',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=120&auto=format&fit=crop&q=80',
    tags: ['AI Recommended', 'Weak Area Remediation', 'Calculus', 'Autograd'],
    level: 'Advanced Visualizer',
    chapters: [
      { id: 'ch-31', time: 0, formatted: '00:00', title: 'Forward DAG Evaluation & Tape Recording' },
      { id: 'ch-32', time: 120, formatted: '02:00', title: 'Reverse Accumulation Adjoints Step-by-Step' },
      { id: 'ch-33', time: 260, formatted: '04:20', title: 'Jacobian-Vector Products & PyTorch Autograd' },
    ],
    transcriptPreview: `[00:45] Autograd isn't magic: it builds a dynamic directed acyclic graph during the forward pass.
[02:00] During reverse pass, each primitive node multiplies the incoming upstream gradient by its local derivative.
[04:20] Reviewing Quiz #2 questions: remember that element-wise operations keep the gradient diagonal, saving massive compute.`,
    summary: 'Visual computation graphs breaking down automatic differentiation and vector-Jacobian products for students who scored below 60% on Quiz #2.'
  }
];

export const initialStudentProgress = {
  courseName: 'Deep Learning Systems & Scalable AI',
  completionPercentage: 68,
  totalModules: 24,
  completedModules: 16,
  hoursLogged: '42.5 hrs',
  quizMastery: '4 / 6 Passed',
  averageScore: '82%',
  streakDays: 14,
  milestones: [
    { id: 'm-1', name: 'Linear Algebra & Tensors', status: 'Mastered', score: '96%', date: 'Nov 12', unlocked: true },
    { id: 'm-2', name: 'Loss Functions & Convexity', status: 'Mastered', score: '88%', date: 'Nov 18', unlocked: true },
    { id: 'm-3', name: 'Backprop & Vector Calculus', status: 'In Review', score: '48%', date: 'Current Focus', unlocked: false, needsFocus: true },
    { id: 'm-4', name: 'Convolutional & Recurrent Nets', status: 'Locked', score: '--', date: 'Next Up', unlocked: false }
  ]
};

export const initialTestScorecard = [
  {
    id: 'test-1',
    quizTitle: 'Quiz #2: Gradient Flow & Calculus',
    topic: 'Backpropagation & Chain Rule',
    score: 48,
    status: 'Needs Focus',
    badgeVariant: 'amber',
    diagnosticDetail: 'Missed 3/6 questions on Jacobian matrix sizing and multivariable chain rule application.',
    recommendationId: 'rec-2'
  },
  {
    id: 'test-2',
    quizTitle: 'Quiz #3: Relational Execution & SQL',
    topic: 'SQL Joins & Indexing',
    score: 52,
    status: 'Needs Focus',
    badgeVariant: 'amber',
    diagnosticDetail: 'Missed 3/5 indexing questions in Quiz #3. Conflated Left Join null-suppression with WHERE clause filtering.',
    recommendationId: 'rec-1'
  },
  {
    id: 'test-3',
    quizTitle: 'Quiz #4: Vector Databases & HNSW',
    topic: 'Vector Similarity & Clustering',
    score: 84,
    status: 'Proficient',
    badgeVariant: 'indigo',
    diagnosticDetail: 'Solid grasp of Euclidean vs Cosine distance; minor timing slip on quantization parameters.',
    recommendationId: null
  },
  {
    id: 'test-4',
    quizTitle: 'Quiz #1: Neural Network Foundations',
    topic: 'Activation Functions & Non-Linearities',
    score: 95,
    status: 'Mastered',
    badgeVariant: 'emerald',
    diagnosticDetail: 'Perfect score on ReLU, GELU, Swish and dying ReLU detection benchmarks.',
    recommendationId: null
  }
];

export const initialAiRecommendations = [
  {
    id: 'rec-1',
    targetVideoId: 'vid-2',
    triggerQuiz: 'Quiz #3: Relational Execution (52%)',
    badgeText: 'Weak Area Detected',
    badgeColor: 'amber',
    title: 'Mastering Left vs. Inner Joins Visually (4m 15s)',
    reason: 'Missed 3/5 indexing questions in Quiz #3',
    details: 'Visual explanation of hash-join memory footprints, preventing Cartesian explosions, and index coverage.',
    duration: '4m 15s',
    estimatedLift: '+22% on Quiz #3 Retake',
    actionLabel: 'Load in Player'
  },
  {
    id: 'rec-2',
    targetVideoId: 'vid-3',
    triggerQuiz: 'Quiz #2: Gradient Flow (48%)',
    badgeText: 'Critical Concept Gap',
    badgeColor: 'rose',
    title: 'Interactive Backpropagation Computation Graphs (6m 30s)',
    reason: 'Struggled with multi-variable Jacobian dimensions in Module 4',
    details: 'Step-by-step forward tape animation and backward adjoint trace to master chain-rule tensor dimensions.',
    duration: '6m 30s',
    estimatedLift: '+28% on Midterm Prep',
    actionLabel: 'Load in Player'
  }
];

export const initialScheduledClasses = [
  {
    id: 'cls-1',
    title: 'Live Lab: Scaling Transformers with DeepSpeed & PyTorch FSDP',
    course: 'CS-482 / Distributed ML',
    instructor: 'Dr. Aris Thorne',
    dateTime: 'Wednesday, Dec 03 • 2:00 PM EST',
    format: 'Live Interactive Lab',
    enrolledCount: 168,
    reschedulingWindow: '±2 Hours Buffer Window',
    gracePeriod: '24h Notification Grace Period',
    autoReminders: true,
    status: 'Confirmed',
    tags: ['GPU Compute', 'Hands-On', 'Interactive Q&A']
  },
  {
    id: 'cls-2',
    title: 'Async Masterclass: Quantization Deep Dive (AWQ, GPTQ & BitsAndBytes)',
    course: 'CS-482 / Model Compression',
    instructor: 'Elena Rostova',
    dateTime: 'Friday, Dec 05 • Async Drop',
    format: 'Asynchronous On-Demand',
    enrolledCount: 312,
    reschedulingWindow: 'Flexible 72h Access Window',
    gracePeriod: 'Self-Paced with AI TA Support',
    autoReminders: true,
    status: 'Scheduled',
    tags: ['On-Demand', 'AI Auto-Transcribed', 'Colab Provided']
  },
  {
    id: 'cls-3',
    title: 'Weekly Office Hours: Debugging CUDA OOMs & Loss Divergence',
    course: 'CS-482 / Office Hours',
    instructor: 'Dr. Aris Thorne & TAs',
    dateTime: 'Monday, Dec 08 • 5:00 PM EST',
    format: 'Live Office Hours',
    enrolledCount: 84,
    reschedulingWindow: '±1 Hour Buffer Window',
    gracePeriod: '12h Notification Grace Period',
    autoReminders: false,
    status: 'Open for Booking',
    tags: ['Office Hours', 'Live Code Review', 'Troubleshooting']
  }
];

export const initialTeacherUploads = [
  {
    id: 'upl-1',
    filename: 'Lecture_08_FlashAttention_v2_v3.mp4',
    size: '1.2 GB',
    duration: '48m 10s',
    status: 'AI Processed',
    dateUploaded: 'Today, 11:20 AM',
    aiGeneratedChapters: 6,
    aiGeneratedQuizzes: 8,
    transcriptSnippets: 'FlashAttention-3 utilizes asynchronous tensor core memory pipelines...',
    tags: ['CUDA Kernels', 'Memory Hierarchy']
  },
  {
    id: 'upl-2',
    filename: 'SlideDeck_Distributed_FSDP_ZeRO3.pdf',
    size: '42 MB',
    pages: 64,
    status: 'AI Processed',
    dateUploaded: 'Yesterday, 4:15 PM',
    aiGeneratedChapters: 4,
    aiGeneratedQuizzes: 12,
    transcriptSnippets: 'ZeRO-Stage 3 partitions optimizer states, gradients, and model parameters across nodes...',
    tags: ['Distributed Training', 'Slide Deck']
  }
];

export const initialAdminKpis = {
  activeLearners: '14,820',
  activeLearnersGrowth: '+18.4% MoM',
  completionRate: '78.4%',
  completionRateGrowth: '+5.2% vs Benchmark',
  avgScoreLift: '+24%',
  avgScoreLiftDetail: 'After AI Remedial Video Intervention',
  upcomingSeminars: '12',
  upcomingSeminarsDetail: 'Across 4 Global Cohorts'
};

export const initialAdminSeminars = [
  {
    id: 'sem-1',
    title: 'GenAI in Production: High-Throughput Serving & vLLM Architecture',
    datetime: 'Tomorrow, 4:00 PM EST',
    speaker: 'Dr. Sarah Lin (Chief ML Scientist, ScaleAI)',
    cohort: 'Cohort 2026-Fall (Advanced Track)',
    enrolledCount: 340,
    status: 'Scheduled',
    remindersDispatched: false,
    dispatchedDetails: null,
    format: 'Virtual Executive Seminar & Live Q&A'
  },
  {
    id: 'sem-2',
    title: 'Multi-Modal Reasoning: Vision-Language Alignment in Edge Devices',
    datetime: 'Dec 08, 2026 — 2:00 PM EST',
    speaker: 'Alex Rivera (Staff Research Scientist, DeepMind)',
    cohort: 'Global Enterprise Track',
    enrolledCount: 420,
    status: 'Scheduled',
    remindersDispatched: false,
    dispatchedDetails: null,
    format: 'Keynote & Breakout Case Studies'
  }
];

export const initialHistoricalRecords = [
  {
    id: 'hist-1',
    title: 'RAG Architecture Bootcamp: Hybrid Dense-Sparse Indexing & Evaluation',
    date: 'Aug 14, 2026',
    attendance: '91% Attendance (312/343)',
    rating: '4.8 ★ (188 Reviews)',
    tags: ['RAG', 'AI Workshop', 'Vector DB', 'Information Retrieval', 'Hybrid Search'],
    curriculumSummary: 'Comprehensive 4-part architecture covering chunking strategies, ColBERT late-interaction rerankers, BM25 hybrid reciprocal rank fusion, and automated eval with RAGAS.',
    inviteCount: 343,
    speakers: 'Dr. Sarah Lin & Marcus Vance',
    completionRate: '94%',
    materialsArchived: 'Video (4K), 12 Colab Notebooks, 84 Slide Master'
  },
  {
    id: 'hist-2',
    title: 'Enterprise LLM Fine-Tuning: LoRA, QLoRA & DPO Alignment Workflows',
    date: 'June 22, 2026',
    attendance: '94% Attendance (410/435)',
    rating: '4.9 ★ (260 Reviews)',
    tags: ['LLM', 'AI Workshop', 'Fine-Tuning', 'Alignment', 'LoRA', 'RAG'],
    curriculumSummary: 'Industrial-grade instruction tuning workflow: synthetic data pruning with LLM-as-a-judge, Unsloth GPU acceleration, and Direct Preference Optimization.',
    inviteCount: 435,
    speakers: 'Prof. Michael Chen & Dr. Aris Thorne',
    completionRate: '97%',
    materialsArchived: 'Video, Weights & Biases Report, 5 Reproducible Notebooks'
  },
  {
    id: 'hist-3',
    title: 'Agentic Workflows & Multi-Agent Orchestration in Complex SaaS',
    date: 'Oct 09, 2026',
    attendance: '89% Attendance (285/320)',
    rating: '4.7 ★ (140 Reviews)',
    tags: ['Agents', 'AI Workshop', 'LangGraph', 'Tool Calling', 'Workflows'],
    curriculumSummary: 'Patterns for reliable multi-agent systems: state machine coordination, cyclical validation checks, fallback tools, and subagent sandboxing.',
    inviteCount: 320,
    speakers: 'Dr. Aris Thorne',
    completionRate: '92%',
    materialsArchived: 'Live Coding Recordings, Docker Containers, Architecture Blueprints'
  },
  {
    id: 'hist-4',
    title: 'Production Evaluation & Red-Teaming for Enterprise GenAI Systems',
    date: 'May 11, 2026',
    attendance: '93% Attendance (375/402)',
    rating: '4.9 ★ (215 Reviews)',
    tags: ['Evaluation', 'Safety', 'Red Teaming', 'AI Governance', 'AI Workshop'],
    curriculumSummary: 'Automated adversarial testing, jailbreak mitigation, safety guardrail inference filters, and production monitoring for hallucinations.',
    inviteCount: 402,
    speakers: 'Elena Rostova',
    completionRate: '95%',
    materialsArchived: 'Security Runbooks, Automated Eval Framework, Slide Deck'
  }
];

export const sampleNotes = `# Module 4: Neural Network Optimization Notes

## Key Takeaways:
- [03:15] Gradient descent struggles in ill-conditioned quadratic ravines; eigenvalues of the Hessian determine oscillation frequency.
- [06:40] Vectorized chain rule requires keeping track of tensor contraction indices. Outer products must match batch dimensions.
- [08:42] Weight decay effectively applies an L2 penalty to the parameters, keeping weights within a stable hypersphere.

## Action Items:
- Re-run Quiz #2 after reviewing the recommended visual module.
- Implement AdamW with decoupled weight decay in PyTorch lab.
`;
