import { buildBeginnerGuide, buildResearchPrompt, buildStreamingResearchPrompt, computeFundIndicators, normalizeAnalysisReport, normalizeChartAnnotations, type FundResearchSource } from '../../backend/fundAnalysis';
import { HttpError } from '../../lib/http';
import type { FundHistoryPoint, FundQuote, IndexQuote } from '../../shared/types';
import type { MarketService } from '../market/service';

export type AnalyzeFundRequest = {
  code: string;
};

export type AnalyzeFundFollowUpRequest = {
  code: string;
  question: string;
  context?: {
    summary?: string;
    trend?: string;
    marketDrivers?: string;
    outlook?: string;
    risk?: string;
  };
  conversation?: Array<{ role: 'user' | 'assistant'; content: string }>;
  memory?: AnalyzeFundFollowUpMemory;
  tools?: {
    memory?: boolean;
    sandbox?: boolean;
    webSearch?: boolean;
  };
};

export type AnalyzeFundFollowUpMemory = {
  summary: string;
  facts: string[];
  updatedAt: string;
};

type WorkspaceSignalTone = 'positive' | 'warning' | 'danger' | 'neutral';

export type AnalyzeWorkspaceRequest = {
  summary: {
    totalCost: number;
    totalMarketValue: number;
    totalProfit: number;
    totalReturnRate: number;
    estimatedDailyProfit: number;
    dailyProfitAvailable: boolean;
    dailyProfitDate?: string;
    dailyProfitIsCurrent: boolean;
    liveQuoteRatio: number;
    riskSignals: Array<{ title: string; detail: string; tone: WorkspaceSignalTone }>;
    reportSignals: Array<{ title: string; detail: string; tone: WorkspaceSignalTone }>;
    actionSignals: Array<{ title: string; detail: string; tone: WorkspaceSignalTone }>;
    items: Array<{
      fundCode: string;
      fundName: string;
      marketValue: number;
      costAmount: number;
      profit: number;
      returnRate: number;
      weight: number;
      estimatedDailyProfit: number;
      dailyProfitAvailable: boolean;
      dailyProfitDate?: string;
      holdingDays?: number;
      quoteStatus: 'ok' | 'missing';
      targetWeight?: number;
      alertPercent?: number;
      note?: string;
      quote?: Pick<FundQuote, 'code' | 'name' | 'assetType' | 'market' | 'netValue' | 'dailyChangePercent' | 'quoteDate' | 'quoteType' | 'source'>;
    }>;
  };
  watchlist: Array<{ fundCode: string; fundName: string; createdAt?: string }>;
  indices: Array<Pick<IndexQuote, 'code' | 'name' | 'value' | 'change' | 'changePercent' | 'quoteTime'>>;
};

export type AnalyzeWorkspaceResponse = {
  model: string;
  generatedAt: string;
  discipline: {
    framework: 'ai-berkshire-adapted';
    dataFreshness: string;
    informationGrade: 'A' | 'B' | 'C';
    confidence: 'high' | 'medium' | 'low';
    sourceNotes: string[];
    uncertainty: string[];
  };
  verdict: {
    decision: '通过' | '观察' | '回避' | '需补充信息';
    reason: string;
    actionPath: string[];
  };
  sections: Array<{
    name: 'portfolio_review' | 'quality_screen' | 'buy_checklist' | 'thesis_tracker' | 'news_pulse';
    title: string;
    summary: string;
    findings: Array<{ title: string; detail: string; tone: WorkspaceSignalTone }>;
  }>;
  redFlags: string[];
  watchPoints: string[];
  nextReview: string[];
  disclaimer: string;
};

export type AnalyzeFundToolResult = {
  name: 'memory' | 'sandbox' | 'web_search';
  title: string;
  status: 'used' | 'skipped';
  summary: string;
  details?: string[];
};

export type AnalyzeFundFollowUpResponse = {
  answer: string;
  model: string;
  sourceNotes: string[];
  tools: AnalyzeFundToolResult[];
  memory: AnalyzeFundFollowUpMemory;
};

export type AnalyzeFundResponse = {
  fund: FundQuote;
  agent: {
    model: string;
    steps: Array<{ name: string; status: 'done'; summary: string }>;
    indicators: ReturnType<typeof computeFundIndicators>;
  };
  report: ReturnType<typeof normalizeAnalysisReport>;
  chartAnnotations: Array<{ date?: string; label: string; description: string; tone: 'positive' | 'negative' | 'neutral' }>;
  researchSources: FundResearchSource[];
  analysis: string;
};

type AnalyzeFundDependencies = {
  marketService: Pick<MarketService, 'getFund' | 'getFundHistory' | 'getIndices'>;
  deepSeekApiKey?: string;
  deepSeekFetch?: typeof fetch;
  webResearchFetch?: typeof fetch;
};

type AnalyzeWorkspaceDependencies = {
  deepSeekApiKey?: string;
  deepSeekFetch?: typeof fetch;
};

export type AnalyzeFundStreamCallbacks = {
  onStatus?: (message: string) => void;
  onDelta?: (delta: string) => void;
};

const RESEARCH_TIMEOUT_MS = 5000;

function stripHtml(input: string) {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickRelevantSnippet(text: string, keywords: string[]) {
  const normalized = text.slice(0, 20_000);
  const index = keywords
    .map((keyword) => normalized.indexOf(keyword))
    .filter((position) => position >= 0)
    .sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, index - 240);
  return normalized.slice(start, start + 900);
}

async function fetchText(fetcher: typeof fetch, url: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RESEARCH_TIMEOUT_MS);
  try {
    const response = await fetcher(url, {
      headers: {
        'user-agent': 'GG-Fund research agent/1.0',
        accept: 'text/html,application/json,text/plain,*/*',
      },
      signal: controller.signal,
    });
    if (!response.ok) return '';
    return await response.text();
  } catch {
    return '';
  } finally {
    clearTimeout(timeout);
  }
}

async function collectResearchSources(fund: Pick<FundQuote, 'code' | 'name'>, fetcher: typeof fetch): Promise<FundResearchSource[]> {
  const targets = [
    { title: '东方财富基金概况', url: `https://fundf10.eastmoney.com/jbgk_${fund.code}.html` },
    { title: '东方财富基金持仓', url: `https://fundf10.eastmoney.com/ccmx_${fund.code}.html` },
    { title: '东方财富基金经理', url: `https://fundf10.eastmoney.com/jjjl_${fund.code}.html` },
    { title: '东方财富搜索结果', url: `https://so.eastmoney.com/web/s?keyword=${encodeURIComponent(`${fund.code} ${fund.name}`)}` },
  ];
  const pages = await Promise.all(targets.map(async (target) => {
    const raw = await fetchText(fetcher, target.url);
    const summary = pickRelevantSnippet(stripHtml(raw), [fund.code, fund.name, '基金经理', '持仓', '规模', '业绩']);
    return summary ? { ...target, summary } : undefined;
  }));
  return pages.filter((source): source is FundResearchSource => Boolean(source));
}

export function normalizeAnalyzeFundRequest(body: unknown): AnalyzeFundRequest {
  const code = typeof body === 'object' && body !== null ? String((body as { code?: unknown }).code ?? '') : '';
  if (!/^\d{6}$/.test(code)) {
    throw new HttpError(400, 'FUND_CODE_INVALID', '基金代码格式不正确');
  }
  return { code };
}

function normalizeChatMessages(input: unknown): AnalyzeFundFollowUpRequest['conversation'] {
  if (!Array.isArray(input)) return [];
  return input.slice(-12).map((item) => {
    const message = typeof item === 'object' && item !== null ? item as { role?: unknown; content?: unknown } : {};
    const role = message.role === 'assistant' ? 'assistant' : 'user';
    const content = String(message.content ?? '').trim().slice(0, 1200);
    return content ? { role, content } : undefined;
  }).filter((item): item is { role: 'user' | 'assistant'; content: string } => Boolean(item));
}

function normalizeFollowUpMemory(input: unknown): AnalyzeFundFollowUpMemory | undefined {
  if (typeof input !== 'object' || input === null) return undefined;
  const raw = input as { summary?: unknown; facts?: unknown; updatedAt?: unknown };
  const summary = String(raw.summary ?? '').trim().slice(0, 1200);
  const facts = Array.isArray(raw.facts)
    ? raw.facts.map((fact) => String(fact).trim()).filter(Boolean).slice(-8).map((fact) => fact.slice(0, 220))
    : [];
  const updatedAt = String(raw.updatedAt ?? '').trim() || new Date().toISOString();
  return summary || facts.length ? { summary, facts, updatedAt } : undefined;
}

export function normalizeAnalyzeFundFollowUpRequest(body: unknown): AnalyzeFundFollowUpRequest {
  const payload = typeof body === 'object' && body !== null ? body as { code?: unknown; question?: unknown; context?: unknown; conversation?: unknown; memory?: unknown; tools?: unknown } : {};
  const code = String(payload.code ?? '').trim();
  if (!/^\d{6}$/.test(code)) {
    throw new HttpError(400, 'FUND_CODE_INVALID', '基金代码格式不正确');
  }
  const question = String(payload.question ?? '').trim();
  if (question.length < 2 || question.length > 500) {
    throw new HttpError(400, 'FOLLOW_UP_QUESTION_INVALID', '追问内容需为 2-500 个字符');
  }
  const rawContext = typeof payload.context === 'object' && payload.context !== null ? payload.context as Record<string, unknown> : {};
  const context = Object.fromEntries(
    ['summary', 'trend', 'marketDrivers', 'outlook', 'risk']
      .map((key) => [key, typeof rawContext[key] === 'string' ? String(rawContext[key]).slice(0, 900) : undefined])
      .filter(([, value]) => value),
  ) as AnalyzeFundFollowUpRequest['context'];
  const rawTools = typeof payload.tools === 'object' && payload.tools !== null ? payload.tools as Record<string, unknown> : {};
  return {
    code,
    question,
    context,
    conversation: normalizeChatMessages(payload.conversation),
    memory: normalizeFollowUpMemory(payload.memory),
    tools: {
      memory: rawTools.memory !== false,
      sandbox: rawTools.sandbox !== false,
      webSearch: rawTools.webSearch !== false,
    },
  };
}

function asFiniteNumber(value: unknown, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function asWorkspaceTone(value: unknown): WorkspaceSignalTone {
  return value === 'positive' || value === 'warning' || value === 'danger' || value === 'neutral' ? value : 'neutral';
}

function normalizeWorkspaceSignals(input: unknown): AnalyzeWorkspaceRequest['summary']['riskSignals'] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 12).map((item) => {
    const signal = typeof item === 'object' && item !== null ? item as { title?: unknown; detail?: unknown; tone?: unknown } : {};
    const title = String(signal.title ?? '').trim().slice(0, 80);
    const detail = String(signal.detail ?? '').trim().slice(0, 240);
    if (!title && !detail) return undefined;
    return { title: title || '组合信号', detail, tone: asWorkspaceTone(signal.tone) };
  }).filter((item): item is AnalyzeWorkspaceRequest['summary']['riskSignals'][number] => Boolean(item));
}

function normalizeWorkspaceItems(input: unknown): AnalyzeWorkspaceRequest['summary']['items'] {
  if (!Array.isArray(input)) return [];
  const items: AnalyzeWorkspaceRequest['summary']['items'] = [];
  input.slice(0, 60).forEach((item) => {
    const raw = typeof item === 'object' && item !== null ? item as Record<string, unknown> : {};
    const fundCode = String(raw.fundCode ?? '').trim().slice(0, 24);
    const fundName = String(raw.fundName ?? '').trim().slice(0, 120);
    if (!fundCode && !fundName) return;
    const quote = typeof raw.quote === 'object' && raw.quote !== null ? raw.quote as Record<string, unknown> : undefined;
    items.push({
      fundCode,
      fundName: fundName || fundCode,
      marketValue: asFiniteNumber(raw.marketValue),
      costAmount: asFiniteNumber(raw.costAmount),
      profit: asFiniteNumber(raw.profit),
      returnRate: asFiniteNumber(raw.returnRate),
      weight: asFiniteNumber(raw.weight),
      estimatedDailyProfit: asFiniteNumber(raw.estimatedDailyProfit),
      dailyProfitAvailable: raw.dailyProfitAvailable === true,
      dailyProfitDate: typeof raw.dailyProfitDate === 'string' ? raw.dailyProfitDate.slice(0, 32) : undefined,
      holdingDays: raw.holdingDays === undefined ? undefined : asFiniteNumber(raw.holdingDays),
      quoteStatus: raw.quoteStatus === 'ok' ? 'ok' : 'missing',
      targetWeight: raw.targetWeight === undefined ? undefined : asFiniteNumber(raw.targetWeight),
      alertPercent: raw.alertPercent === undefined ? undefined : asFiniteNumber(raw.alertPercent),
      note: typeof raw.note === 'string' ? raw.note.slice(0, 240) : undefined,
      quote: quote ? {
        code: String(quote.code ?? fundCode).slice(0, 24),
        name: String(quote.name ?? fundName).slice(0, 120),
        assetType: quote.assetType === 'stock' || quote.assetType === 'index' ? quote.assetType : 'fund',
        market: quote.market === 'SH' || quote.market === 'SZ' || quote.market === 'BJ' || quote.market === 'HK' || quote.market === 'US' ? quote.market : undefined,
        netValue: asFiniteNumber(quote.netValue),
        dailyChangePercent: quote.dailyChangePercent === undefined ? undefined : asFiniteNumber(quote.dailyChangePercent),
        quoteDate: String(quote.quoteDate ?? '').slice(0, 64),
        quoteType: quote.quoteType === 'estimate' || quote.quoteType === 'fallback' ? quote.quoteType : 'official',
        source: String(quote.source ?? '').slice(0, 120),
      } : undefined,
    });
  });
  return items;
}

export function normalizeAnalyzeWorkspaceRequest(body: unknown): AnalyzeWorkspaceRequest {
  const payload = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  const summary = typeof payload.summary === 'object' && payload.summary !== null ? payload.summary as Record<string, unknown> : {};
  const watchlist: AnalyzeWorkspaceRequest['watchlist'] = [];
  if (Array.isArray(payload.watchlist)) {
    payload.watchlist.slice(0, 80).forEach((item) => {
      const raw = typeof item === 'object' && item !== null ? item as Record<string, unknown> : {};
      const fundCode = String(raw.fundCode ?? '').trim().slice(0, 24);
      const fundName = String(raw.fundName ?? '').trim().slice(0, 120);
      if (fundCode || fundName) {
        watchlist.push({ fundCode, fundName: fundName || fundCode, createdAt: typeof raw.createdAt === 'string' ? raw.createdAt.slice(0, 64) : undefined });
      }
    });
  }
  const indices = Array.isArray(payload.indices)
    ? payload.indices.slice(0, 24).map((item) => {
      const raw = typeof item === 'object' && item !== null ? item as Record<string, unknown> : {};
      const code = String(raw.code ?? '').trim().slice(0, 32);
      const name = String(raw.name ?? '').trim().slice(0, 80);
      return code || name ? {
        code,
        name: name || code,
        value: asFiniteNumber(raw.value),
        change: asFiniteNumber(raw.change),
        changePercent: asFiniteNumber(raw.changePercent),
        quoteTime: String(raw.quoteTime ?? '').slice(0, 64),
      } : undefined;
    }).filter((item): item is AnalyzeWorkspaceRequest['indices'][number] => Boolean(item))
    : [];

  return {
    summary: {
      totalCost: asFiniteNumber(summary.totalCost),
      totalMarketValue: asFiniteNumber(summary.totalMarketValue),
      totalProfit: asFiniteNumber(summary.totalProfit),
      totalReturnRate: asFiniteNumber(summary.totalReturnRate),
      estimatedDailyProfit: asFiniteNumber(summary.estimatedDailyProfit),
      dailyProfitAvailable: summary.dailyProfitAvailable === true,
      dailyProfitDate: typeof summary.dailyProfitDate === 'string' ? summary.dailyProfitDate.slice(0, 32) : undefined,
      dailyProfitIsCurrent: summary.dailyProfitIsCurrent === true,
      liveQuoteRatio: asFiniteNumber(summary.liveQuoteRatio),
      riskSignals: normalizeWorkspaceSignals(summary.riskSignals),
      reportSignals: normalizeWorkspaceSignals(summary.reportSignals),
      actionSignals: normalizeWorkspaceSignals(summary.actionSignals),
      items: normalizeWorkspaceItems(summary.items),
    },
    watchlist,
    indices,
  };
}

function buildLocalReport(fund: Pick<FundQuote, 'name' | 'code' | 'netValue' | 'officialNetValue' | 'quoteType'>, indicators: ReturnType<typeof computeFundIndicators>) {
  const trendVerb = indicators.shortMomentum >= 1 ? '近 5 期净值走强' : indicators.shortMomentum <= -1 ? '近 5 期净值走弱' : '近 5 期净值震荡';
  const riskVerb = indicators.maxDrawdown <= -10 ? '历史最大回撤偏深，需关注下行风险' : indicators.maxDrawdown <= -5 ? '历史最大回撤中等，建议设置止损线' : '历史最大回撤可控';
  const probability: 'low' | 'medium' | 'high' = indicators.volatility > 2 ? 'low' : indicators.volatility > 1 ? 'medium' : 'high';
  return {
    summary: `${fund.name}(${fund.code}) 一年区间收益 ${indicators.totalReturn.toFixed(2)}%，${trendVerb}，最大回撤 ${indicators.maxDrawdown.toFixed(2)}%。`,
    trend: `区间收益 ${indicators.totalReturn.toFixed(2)}%、短期动量 ${indicators.shortMomentum.toFixed(2)}%、趋势斜率 ${indicators.trendSlope.toFixed(2)}，${trendVerb}。`,
    marketDrivers: `本地降级模式未联网归因，当前主要依据净值走势和指数联动判断：${trendVerb}，短期涨跌更可能来自基金持仓方向与大盘风格共同影响。`,
    outlook: `未来走势需重点观察短期动量是否延续、最大回撤是否扩大，以及主要指数是否继续支撑该基金持仓方向。`,
    risk: `波动率 ${indicators.volatility.toFixed(2)}，${riskVerb}。`,
    beginnerGuide: buildBeginnerGuide(fund, indicators),
    scenarios: [
      { name: '乐观情景', probability, description: '若净值持续突破近期高点，区间收益有望延续。' },
      { name: '中性情景', probability: 'medium' as const, description: '若市场维持震荡，净值围绕当前水平波动。' },
      { name: '压力情景', probability: 'low' as const, description: '若回撤再度逼近历史最大值，需关注止损。' },
    ],
    watchPoints: ['净值突破近期高点', '最大回撤是否扩大', '主要指数与板块的联动'],
    sourceNotes: ['未配置 DeepSeek key 或 AI 不可用时使用本地确定性指标报告；联网材料不参与降级结论。'],
    disclaimer: '本分析为本地指标推算，仅供学习参考，不构成投资建议。',
  };
}

type AnalyzeFundPrepared = {
  fund: FundQuote;
  history: FundHistoryPoint[];
  indices: IndexQuote[];
  indicators: ReturnType<typeof computeFundIndicators>;
  researchSources: FundResearchSource[];
  steps: AnalyzeFundResponse['agent']['steps'];
};

async function prepareAnalyzeFund(
  request: AnalyzeFundRequest,
  dependencies: AnalyzeFundDependencies,
  callbacks?: AnalyzeFundStreamCallbacks,
  options: { webResearch?: boolean } = {},
): Promise<AnalyzeFundPrepared> {
  callbacks?.onStatus?.('正在读取基金净值与历史走势...');
  const fund = await dependencies.marketService.getFund(request.code) as FundQuote;
  const history = await dependencies.marketService.getFundHistory(request.code, '1y') as FundHistoryPoint[];
  const indices = await dependencies.marketService.getIndices() as IndexQuote[];
  callbacks?.onStatus?.(options.webResearch === false ? '已按本轮工具设置跳过公开网页检索。' : '正在联网抓取公开材料...');
  const researchSources = options.webResearch === false ? [] : await collectResearchSources(fund, dependencies.webResearchFetch ?? fetch);
  const indicators = computeFundIndicators(history);
  const steps: AnalyzeFundResponse['agent']['steps'] = [
    { name: 'collect_fund_quote', status: 'done', summary: `读取 ${fund.name} 当前净值 ${fund.netValue}` },
    { name: 'collect_history', status: 'done', summary: `读取 ${history.length} 条历史净值` },
    { name: 'collect_market_context', status: 'done', summary: `读取 ${indices.length} 个主要指数` },
    { name: 'collect_web_research', status: 'done', summary: `联网读取 ${researchSources.length} 条公开基金材料` },
    { name: 'compute_indicators', status: 'done', summary: `区间收益 ${indicators.totalReturn.toFixed(2)}%，最大回撤 ${indicators.maxDrawdown.toFixed(2)}%` },
  ];
  return { fund, history, indices, indicators, researchSources, steps };
}

function buildFallbackAnalyzeFundResponse(prepared: AnalyzeFundPrepared): AnalyzeFundResponse {
  const report = buildLocalReport(prepared.fund, prepared.indicators);
  const steps = [
    ...prepared.steps,
    { name: 'build_research_prompt', status: 'done' as const, summary: '构建包含指标、行情和输出契约的研究提示' },
    { name: 'call_deepseek', status: 'done' as const, summary: '未配置 DeepSeek key，使用本地确定性报告作为降级输出' },
    { name: 'normalize_report', status: 'done' as const, summary: '基于指标生成离线趋势/风险/情景报告' },
  ];
  return {
    fund: prepared.fund,
    agent: { model: 'local-fallback', steps, indicators: prepared.indicators },
    report,
    chartAnnotations: [{ label: '本地降级', description: report.summary, tone: 'neutral' }],
    researchSources: prepared.researchSources,
    analysis: report.summary,
  };
}

function workspaceDecision(score: number, missing: number): AnalyzeWorkspaceResponse['verdict']['decision'] {
  if (missing > 0) return '需补充信息';
  if (score >= 75) return '通过';
  if (score >= 45) return '观察';
  return '回避';
}

function workspaceInformationGrade(request: AnalyzeWorkspaceRequest): AnalyzeWorkspaceResponse['discipline']['informationGrade'] {
  const hasHoldings = request.summary.items.length > 0;
  const liveCoverage = request.summary.liveQuoteRatio;
  const indexCount = request.indices.length;
  if (hasHoldings && liveCoverage >= 80 && indexCount >= 3) return 'A';
  if (hasHoldings && liveCoverage >= 50) return 'B';
  return 'C';
}

function workspaceConfidence(grade: AnalyzeWorkspaceResponse['discipline']['informationGrade'], redFlagCount: number): AnalyzeWorkspaceResponse['discipline']['confidence'] {
  if (grade === 'A' && redFlagCount === 0) return 'high';
  if (grade === 'C' || redFlagCount >= 3) return 'low';
  return 'medium';
}

function topWeightedItems(request: AnalyzeWorkspaceRequest) {
  return [...request.summary.items].sort((a, b) => b.weight - a.weight);
}

function buildWorkspaceFallback(request: AnalyzeWorkspaceRequest, model: string): AnalyzeWorkspaceResponse {
  const now = new Date().toISOString();
  const items = request.summary.items;
  const topItems = topWeightedItems(request);
  const largest = topItems[0];
  const missingItems = items.filter((item) => item.quoteStatus === 'missing');
  const concentrated = largest?.weight !== undefined && largest.weight >= 30;
  const heavyLosses = items.filter((item) => item.returnRate <= -12);
  const dailyMovers = items.filter((item) => item.dailyProfitAvailable && Math.abs(item.estimatedDailyProfit) >= Math.max(50, request.summary.totalMarketValue * 0.003));
  const weightedReturn = request.summary.totalReturnRate;
  const hasHoldings = items.length > 0;
  const redFlags = [
    !hasHoldings ? '当前组合没有持仓，无法执行组合体检。' : '',
    concentrated && largest ? `${largest.fundName} 权重 ${largest.weight.toFixed(1)}%，单只集中度需要先通过持有论文确认。` : '',
    missingItems.length ? `${missingItems.length} 只持仓缺少实时净值，估值和收益判断置信度下降。` : '',
    heavyLosses.length ? `${heavyLosses.length} 只持仓累计收益率低于 -12%，需要检查买入论文是否破裂。` : '',
    request.summary.liveQuoteRatio < 70 ? `实时行情覆盖 ${request.summary.liveQuoteRatio.toFixed(0)}%，低于全局诊断建议阈值。` : '',
  ].filter(Boolean);
  const qualityFindings = [
    {
      title: '资料完整度',
      detail: `持仓 ${items.length} 只，自选 ${request.watchlist.length} 只，实时覆盖 ${request.summary.liveQuoteRatio.toFixed(0)}%。`,
      tone: request.summary.liveQuoteRatio >= 80 ? 'positive' as const : request.summary.liveQuoteRatio >= 50 ? 'warning' as const : 'danger' as const,
    },
    {
      title: '集中度排雷',
      detail: largest ? `第一大持仓 ${largest.fundName} 占比 ${largest.weight.toFixed(1)}%。${largest.weight >= 30 ? '需要防止单一风格主导组合。' : '单只集中度暂未越线。'}` : '暂无持仓，无法检查集中度。',
      tone: largest && largest.weight >= 45 ? 'danger' as const : largest && largest.weight >= 30 ? 'warning' as const : hasHoldings ? 'positive' as const : 'neutral' as const,
    },
    {
      title: '回撤与亏损',
      detail: heavyLosses.length ? `重点复核 ${heavyLosses.slice(0, 3).map((item) => item.fundName).join('、')} 的持有理由。` : `组合累计收益率 ${weightedReturn.toFixed(2)}%，暂无明显深亏持仓。`,
      tone: heavyLosses.length ? 'warning' as const : 'positive' as const,
    },
  ];
  const portfolioFindings = [
    ...request.summary.riskSignals.slice(0, 3),
    {
      title: '机会成本排序',
      detail: topItems.length ? `优先复盘权重最高的 ${topItems.slice(0, 3).map((item) => `${item.fundName}(${item.weight.toFixed(1)}%)`).join('、')}。` : '添加持仓后才能排序机会成本。',
      tone: topItems.length ? 'neutral' as const : 'warning' as const,
    },
  ];
  const buyFindings = [
    {
      title: '买入前六关',
      detail: '先确认产品类型、历史风格、基金经理、最大回撤、组合角色和分批纪律，六关未过不做一次性加仓。',
      tone: 'neutral' as const,
    },
    {
      title: '分批动作',
      detail: concentrated ? '新增资金优先补低相关方向，不继续推高第一大持仓。' : '若要加仓，优先用定投或分批，不用短期涨跌做单次判断。',
      tone: concentrated ? 'warning' as const : 'positive' as const,
    },
  ];
  const thesisFindings = [
    {
      title: '持有论文',
      detail: largest ? `先为 ${largest.fundName} 写清买入理由、核心假设和卖出红线。` : '暂无可追踪持仓。',
      tone: largest ? 'warning' as const : 'neutral' as const,
    },
    {
      title: '红线条件',
      detail: '基金经理变更、风格漂移、连续深度跑输同类、单只权重超目标 8 个点，均触发重新评估。',
      tone: 'neutral' as const,
    },
  ];
  const pulseFindings = [
    {
      title: '异动归因',
      detail: dailyMovers.length ? `今日贡献波动集中在 ${dailyMovers.slice(0, 3).map((item) => item.fundName).join('、')}，建议按基金持仓和同类指数拆解。` : '当前没有显著单日贡献异动。',
      tone: dailyMovers.length ? 'warning' as const : 'positive' as const,
    },
    {
      title: '市场背景',
      detail: request.indices.length ? request.indices.slice(0, 3).map((index) => `${index.name} ${index.changePercent >= 0 ? '+' : ''}${index.changePercent.toFixed(2)}%`).join('；') : '未提供主要指数，无法判断市场 beta。',
      tone: 'neutral' as const,
    },
  ];
  const score = 100 - redFlags.length * 18 - (concentrated ? 24 : 0) + (request.summary.totalReturnRate > 0 ? 6 : 0);
  const decision = workspaceDecision(score, missingItems.length);
  const grade = workspaceInformationGrade(request);
  return {
    model,
    generatedAt: now,
    discipline: {
      framework: 'ai-berkshire-adapted',
      dataFreshness: request.summary.dailyProfitDate ? `收益口径截至 ${request.summary.dailyProfitDate}${request.summary.dailyProfitIsCurrent ? '，为当前交易日。' : '，可能不是当前交易日。'}` : '未提供日收益日期。',
      informationGrade: grade,
      confidence: workspaceConfidence(grade, redFlags.length),
      sourceNotes: [
        '本轮使用当前浏览器组合、持仓行情、自选基金和主要指数快照。',
        '第一版采用 AI Berkshire 投研纪律改写为基金组合场景：组合体检、去劣筛选、买入检查、论文追踪、异动脉搏。',
      ],
      uncertainty: [
        missingItems.length ? '部分持仓缺少实时净值。' : '',
        request.watchlist.length === 0 ? '暂无自选基金作为替代机会池。' : '',
        '基金持仓披露存在滞后，无法等同实时股票组合。',
      ].filter(Boolean),
    },
    verdict: {
      decision,
      reason: decision === '通过'
        ? '组合数据较完整且未触发明显硬红线，可以进入常规复盘。'
        : decision === '需补充信息'
          ? '部分关键行情缺失，先补齐净值和持仓代码，再做加减仓判断。'
          : decision === '回避'
            ? '当前红线较多，不建议基于这份快照继续加仓。'
            : '组合需要观察，先处理集中度、亏损持仓和论文红线。',
      actionPath: [
        '先补齐缺失代码和实时净值，确认本轮数据口径。',
        '按权重从高到低复盘每只核心基金的买入理由。',
        '新增资金优先分批执行，并避免继续放大已过高的单一风格暴露。',
      ],
    },
    sections: [
      { name: 'portfolio_review', title: '组合体检', summary: '从集中度、机会成本和账户收益看全局是否健康。', findings: portfolioFindings },
      { name: 'quality_screen', title: '去劣排雷', summary: '用硬指标先排除明显不适合继续加仓的情况。', findings: qualityFindings },
      { name: 'buy_checklist', title: '买入检查', summary: '把 ai-berkshire 的买入前 Checklist 改成基金版分批纪律。', findings: buyFindings },
      { name: 'thesis_tracker', title: '持有论文追踪', summary: '把“为什么持有”写成可验证假设，触发红线时重审。', findings: thesisFindings },
      { name: 'news_pulse', title: '异动脉搏', summary: '快速识别是否有单日贡献、市场 beta 或事件驱动。', findings: pulseFindings },
    ],
    redFlags,
    watchPoints: [
      largest ? `${largest.fundName} 权重是否继续扩大。` : '',
      '主要指数是否出现连续风格切换。',
      '持仓基金经理、规模和重仓方向是否发生变化。',
      '日收益贡献最大的基金是否连续三次成为主要拖累。',
    ].filter(Boolean),
    nextReview: [
      '每周复盘一次组合集中度和当周贡献。',
      '每月检查一次持仓基金是否偏离原始买入理由。',
      '任何单只基金权重超过 35% 或亏损超过 12% 时立即重审。',
    ],
    disclaimer: '本分析仅用于学习和复盘，不构成投资建议、收益承诺或交易依据。',
  };
}

function buildWorkspacePrompt(request: AnalyzeWorkspaceRequest) {
  return `你是谨慎的基金组合研究 Agent。请借鉴 AI Berkshire 的投研纪律，但必须改写为中国基金/组合场景，不要输出股票深研套话。

当前日期：${new Date().toISOString()}
组合快照 JSON：${JSON.stringify(request)}

必须覆盖五个模块：
1. portfolio_review：组合体检，检查集中度、机会成本、现金/亏损/收益结构。
2. quality_screen：去劣排雷，检查净值缺失、单只过重、深亏、实时覆盖不足、资料不足。
3. buy_checklist：基金买入前检查，回答看得懂、产品质量、经理/风格、风险边界、组合角色、分批纪律。
4. thesis_tracker：持有论文追踪，给出核心假设和卖出/重审红线。
5. news_pulse：异动脉搏，基于今日收益贡献和主要指数判断是否需要归因。

严格按 JSON 输出，不要 markdown：
{
  "discipline": {
    "dataFreshness": "数据截止与口径",
    "informationGrade": "A|B|C",
    "confidence": "high|medium|low",
    "sourceNotes": ["用了哪些本地/行情/指数信息"],
    "uncertainty": ["哪些不知道或需要补资料"]
  },
  "verdict": {
    "decision": "通过|观察|回避|需补充信息",
    "reason": "一句话总判断",
    "actionPath": ["下一步动作"]
  },
  "sections": [
    {
      "name": "portfolio_review|quality_screen|buy_checklist|thesis_tracker|news_pulse",
      "title": "模块标题",
      "summary": "模块摘要",
      "findings": [
        {"title":"发现", "detail":"证据和判断", "tone":"positive|warning|danger|neutral"}
      ]
    }
  ],
  "redFlags": ["红线"],
  "watchPoints": ["观察点"],
  "nextReview": ["复盘计划"],
  "disclaimer": "不构成投资建议"
}

规则：
- 不得编造未给出的基金经理、重仓股、财报或新闻。
- 数据不足时明确写“需补充信息”。
- 买卖问题只给观察条件、分批动作和风险边界。
- 输出要具体引用组合里的基金名称、权重、收益或指数变化。`;
}

function normalizeWorkspaceSectionName(input: unknown): AnalyzeWorkspaceResponse['sections'][number]['name'] {
  if (input === 'portfolio_review' || input === 'quality_screen' || input === 'buy_checklist' || input === 'thesis_tracker' || input === 'news_pulse') return input;
  return 'portfolio_review';
}

function normalizeWorkspaceResponse(content: string, fallback: AnalyzeWorkspaceResponse): AnalyzeWorkspaceResponse {
  try {
    const parsed = JSON.parse(content) as Partial<AnalyzeWorkspaceResponse>;
    const sections = Array.isArray(parsed.sections) ? parsed.sections.map((section) => {
      const raw = typeof section === 'object' && section !== null ? section as Record<string, unknown> : {};
      const findings = Array.isArray(raw.findings) ? raw.findings.map((finding) => {
        const item = typeof finding === 'object' && finding !== null ? finding as Record<string, unknown> : {};
        return {
          title: String(item.title ?? '研究发现').slice(0, 80),
          detail: String(item.detail ?? '').slice(0, 320),
          tone: asWorkspaceTone(item.tone),
        };
      }).filter((finding) => finding.detail) : [];
      return {
        name: normalizeWorkspaceSectionName(raw.name),
        title: String(raw.title ?? '全局分析').slice(0, 80),
        summary: String(raw.summary ?? '').slice(0, 320),
        findings: findings.length ? findings : [{ title: '补充信息', detail: '模型没有返回该模块的结构化发现。', tone: 'neutral' as const }],
      };
    }) : fallback.sections;
    const discipline = typeof parsed.discipline === 'object' && parsed.discipline !== null ? parsed.discipline as Record<string, unknown> : {};
    const verdict = typeof parsed.verdict === 'object' && parsed.verdict !== null ? parsed.verdict as Record<string, unknown> : {};
    return {
      model: fallback.model,
      generatedAt: fallback.generatedAt,
      discipline: {
        framework: 'ai-berkshire-adapted',
        dataFreshness: String(discipline.dataFreshness ?? fallback.discipline.dataFreshness),
        informationGrade: discipline.informationGrade === 'A' || discipline.informationGrade === 'B' || discipline.informationGrade === 'C' ? discipline.informationGrade : fallback.discipline.informationGrade,
        confidence: discipline.confidence === 'high' || discipline.confidence === 'medium' || discipline.confidence === 'low' ? discipline.confidence : fallback.discipline.confidence,
        sourceNotes: Array.isArray(discipline.sourceNotes) ? discipline.sourceNotes.map(String).slice(0, 8) : fallback.discipline.sourceNotes,
        uncertainty: Array.isArray(discipline.uncertainty) ? discipline.uncertainty.map(String).slice(0, 8) : fallback.discipline.uncertainty,
      },
      verdict: {
        decision: verdict.decision === '通过' || verdict.decision === '观察' || verdict.decision === '回避' || verdict.decision === '需补充信息' ? verdict.decision : fallback.verdict.decision,
        reason: String(verdict.reason ?? fallback.verdict.reason),
        actionPath: Array.isArray(verdict.actionPath) ? verdict.actionPath.map(String).slice(0, 6) : fallback.verdict.actionPath,
      },
      sections,
      redFlags: Array.isArray(parsed.redFlags) ? parsed.redFlags.map(String).slice(0, 8) : fallback.redFlags,
      watchPoints: Array.isArray(parsed.watchPoints) ? parsed.watchPoints.map(String).slice(0, 8) : fallback.watchPoints,
      nextReview: Array.isArray(parsed.nextReview) ? parsed.nextReview.map(String).slice(0, 6) : fallback.nextReview,
      disclaimer: parsed.disclaimer || fallback.disclaimer,
    };
  } catch {
    return {
      ...fallback,
      discipline: {
        ...fallback.discipline,
        uncertainty: [...fallback.discipline.uncertainty, 'AI 输出不是合法 JSON，已使用本地确定性全局诊断。'],
      },
    };
  }
}

function buildFallbackFollowUpAnswer(
  request: AnalyzeFundFollowUpRequest,
  prepared: AnalyzeFundPrepared,
  toolContext = buildFollowUpToolContext(request, prepared),
): AnalyzeFundFollowUpResponse {
  const { fund, indicators } = prepared;
  const trendTone = indicators.shortMomentum >= 1 ? '短期动量偏强' : indicators.shortMomentum <= -1 ? '短期动量偏弱' : '短期动量震荡';
  const memoryHint = toolContext.memory.summary ? `我记得前面讨论的重点是：${toolContext.memory.summary}。` : '';
  const answer = `${fund.name}(${fund.code}) 当前只能基于本地行情指标回答：近一年区间收益 ${indicators.totalReturn.toFixed(2)}%，最大回撤 ${indicators.maxDrawdown.toFixed(2)}%，${trendTone}。${memoryHint}针对“${request.question}”，建议先把问题拆成三点观察：1）这笔资金的使用期限是否能覆盖波动周期；2）该基金在组合中的占比是否过高；3）后续净值是否继续扩大回撤或突破近期高点。未配置 DeepSeek key 时无法进行新的联网推理，因此这不是投资建议。`;
  return {
    answer,
    model: 'local-fallback',
    sourceNotes: ['未配置 DeepSeek key 或 AI 不可用时使用本地确定性指标回答；不构成投资建议。'],
    tools: toolContext.tools,
    memory: toolContext.memory,
  };
}

function buildMemorySummary(request: AnalyzeFundFollowUpRequest) {
  const facts = request.memory?.facts?.slice(-4).join('；') ?? '';
  const conversation = (request.conversation ?? [])
    .slice(-6)
    .map((message) => `${message.role === 'user' ? '用户' : '助手'}：${message.content.slice(0, 180)}`)
    .join('；');
  const current = `最近提问：${request.question}`;
  return [
    facts ? `已知事实：${facts}` : '',
    conversation,
    current,
  ].filter(Boolean).join('；').slice(0, 700);
}

function buildFollowUpToolContext(request: AnalyzeFundFollowUpRequest, prepared: AnalyzeFundPrepared) {
  const tools: AnalyzeFundToolResult[] = [];
  const memoryEnabled = request.tools?.memory !== false;
  const memorySummary = memoryEnabled ? buildMemorySummary(request) : (request.memory?.summary ?? '');
  const memoryFacts = memoryEnabled
    ? [
      ...(request.memory?.facts ?? []),
      `关注基金：${prepared.fund.name}(${prepared.fund.code})`,
      `最新问题：${request.question}`,
    ].filter(Boolean).slice(-8)
    : (request.memory?.facts ?? []).slice(-8);
  const memory: AnalyzeFundFollowUpMemory = {
    summary: memorySummary,
    facts: Array.from(new Set(memoryFacts)),
    updatedAt: new Date().toISOString(),
  };

  tools.push(!memoryEnabled
    ? { name: 'memory', title: '对话记忆', status: 'skipped', summary: '用户关闭了记忆工具，本轮不读取历史对话。' }
    : { name: 'memory', title: '对话记忆', status: 'used', summary: `读取 ${request.conversation?.length ?? 0} 条对话并更新基金讨论摘要。`, details: memory.facts });

  const sample = prepared.history.slice(-60);
  const latest = sample.at(-1)?.netValue ?? prepared.fund.netValue;
  const previous = sample.at(-6)?.netValue ?? sample.at(0)?.netValue ?? latest;
  const recentReturn = previous ? ((latest - previous) / previous) * 100 : 0;
  tools.push(request.tools?.sandbox === false
    ? { name: 'sandbox', title: '指标沙盒', status: 'skipped', summary: '用户关闭了沙盒工具，本轮未重新计算行情指标。' }
    : {
      name: 'sandbox',
      title: '指标沙盒',
      status: 'used',
      summary: `重新计算近 ${sample.length} 个净值点：近 5 期约 ${recentReturn.toFixed(2)}%，最大回撤 ${prepared.indicators.maxDrawdown.toFixed(2)}%。`,
      details: [
        `样本数 ${prepared.indicators.sampleSize}`,
        `区间收益 ${prepared.indicators.totalReturn.toFixed(2)}%`,
        `波动率 ${prepared.indicators.volatility.toFixed(2)}`,
        `趋势斜率 ${prepared.indicators.trendSlope.toFixed(2)}`,
      ],
    });

  tools.push(request.tools?.webSearch === false
    ? { name: 'web_search', title: 'Web Search', status: 'skipped', summary: '用户关闭了 Web Search，本轮只使用已有行情与报告上下文。' }
    : {
      name: 'web_search',
      title: 'Web Search',
      status: prepared.researchSources.length > 0 ? 'used' : 'skipped',
      summary: prepared.researchSources.length > 0 ? `读取 ${prepared.researchSources.length} 条公开网页/搜索材料。` : '未检索到可用网页材料，回退到行情与历史净值。',
      details: prepared.researchSources.map((source) => `${source.title}：${source.summary.slice(0, 140)}`),
    });
  return { tools, memory };
}

function buildFollowUpPrompt(
  request: AnalyzeFundFollowUpRequest,
  prepared: AnalyzeFundPrepared,
  toolContext = buildFollowUpToolContext(request, prepared),
) {
  return `你是谨慎的中国公募基金研究助理。用户已经看过一份初始基金分析报告，现在在报告后继续追问。请直接回答追问，保持简洁、可执行、基于证据，不构成投资建议。

基金：${prepared.fund.name} (${prepared.fund.code})
当前净值/估算：${prepared.fund.netValue}
报价日期：${prepared.fund.quoteDate}
指标 JSON：${JSON.stringify(prepared.indicators)}
最近历史净值：${JSON.stringify(prepared.history.slice(-30))}
主要指数：${JSON.stringify(prepared.indices.slice(0, 12))}
公开材料摘要：${JSON.stringify(prepared.researchSources)}
上一轮分析摘要：${JSON.stringify(request.context ?? {})}
对话记忆：${JSON.stringify(toolContext.memory)}
最近多轮对话：${JSON.stringify(request.conversation ?? [])}
工具调用结果：${JSON.stringify(toolContext.tools)}

用户追问：${request.question}

回答要求：
1. 用中文回答，最多 4 段；
2. 如果用户问买卖决策，给“观察条件/分批动作/风险边界”，不要承诺收益；
3. 如果证据不足，明确说明证据不足；
4. 可以自然引用记忆、Web Search、指标沙盒的结果，但不要编造工具没有给出的事实；
5. 结尾保留“不构成投资建议”的风险提示。`;
}

async function readDeepSeekStream(
  response: Response,
  callbacks?: AnalyzeFundStreamCallbacks,
) {
  if (!response.body) throw new HttpError(502, 'DEEPSEEK_UPSTREAM_ERROR', 'DeepSeek 流式响应不可用');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    let eventBoundary = buffer.indexOf('\n\n');
    while (eventBoundary >= 0) {
      const eventChunk = buffer.slice(0, eventBoundary);
      buffer = buffer.slice(eventBoundary + 2);
      const data = eventChunk
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice('data:'.length).trim())
        .join('');
      if (data && data !== '[DONE]') {
        const payload = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
        const delta = payload.choices?.[0]?.delta?.content ?? '';
        if (delta) {
          fullText += delta;
          callbacks?.onDelta?.(delta);
        }
      }
      eventBoundary = buffer.indexOf('\n\n');
    }
    if (done) break;
  }

  return fullText.trim();
}

export async function buildAnalyzeFundResponse(
  request: AnalyzeFundRequest,
  dependencies: AnalyzeFundDependencies,
): Promise<AnalyzeFundResponse> {
  const deepSeekFetch = dependencies.deepSeekFetch ?? fetch;
  const prepared = await prepareAnalyzeFund(request, dependencies);
  const prompt = buildResearchPrompt({
    fund: prepared.fund,
    history: prepared.history,
    indices: prepared.indices,
    indicators: prepared.indicators,
    researchSources: prepared.researchSources,
  });
  const steps = [...prepared.steps, { name: 'build_research_prompt', status: 'done' as const, summary: '构建包含指标、行情和输出契约的研究提示' }];

  if (!dependencies.deepSeekApiKey) {
    return buildFallbackAnalyzeFundResponse(prepared);
  }

  const response = await deepSeekFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${dependencies.deepSeekApiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'deepseek-v4-flash',
      messages: [
        { role: 'system', content: '你是谨慎的基金研究助理。必须输出结构化 JSON，必须强调不构成投资建议。' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.25,
    }),
  });
  if (!response.ok) {
    throw new HttpError(502, 'DEEPSEEK_UPSTREAM_ERROR', 'DeepSeek 分析服务暂不可用');
  }
  steps.push({ name: 'call_deepseek', status: 'done', summary: 'DeepSeek v4 Flash 返回结构化研究内容' });

  const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = data.choices?.[0]?.message?.content ?? '暂无分析结果';
  const report = normalizeAnalysisReport(content);
  const chartAnnotations = normalizeChartAnnotations(content, report.summary);
  steps.push({ name: 'normalize_report', status: 'done', summary: '规范化研究报告、情景和图表标注' });

  return {
    fund: prepared.fund,
    agent: { model: 'deepseek-v4-flash', steps, indicators: prepared.indicators },
    report,
    chartAnnotations,
    researchSources: prepared.researchSources,
    analysis: report.summary,
  };
}

export async function streamAnalyzeFundResponse(
  request: AnalyzeFundRequest,
  dependencies: AnalyzeFundDependencies,
  callbacks?: AnalyzeFundStreamCallbacks,
): Promise<AnalyzeFundResponse> {
  const deepSeekFetch = dependencies.deepSeekFetch ?? fetch;
  const prepared = await prepareAnalyzeFund(request, dependencies, callbacks);
  if (!dependencies.deepSeekApiKey) {
    callbacks?.onStatus?.('未检测到 DeepSeek key，已切换到本地降级分析。');
    const fallback = buildFallbackAnalyzeFundResponse(prepared);
    callbacks?.onDelta?.(fallback.report.summary);
    return fallback;
  }

  callbacks?.onStatus?.('正在连接 DeepSeek 并开始流式生成...');
  const prompt = buildStreamingResearchPrompt({
    fund: prepared.fund,
    history: prepared.history,
    indices: prepared.indices,
    indicators: prepared.indicators,
    researchSources: prepared.researchSources,
  });
  const steps = [...prepared.steps, { name: 'build_research_prompt', status: 'done' as const, summary: '构建流式研究提示并等待模型输出' }];

  const response = await deepSeekFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${dependencies.deepSeekApiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'deepseek-v4-flash',
      stream: true,
      messages: [
        { role: 'system', content: '你是谨慎的基金研究助理。输出必须简洁、可读、基于证据，并强调不构成投资建议。' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.25,
    }),
  });

  if (!response.ok) {
    throw new HttpError(502, 'DEEPSEEK_UPSTREAM_ERROR', 'DeepSeek 流式分析服务暂不可用');
  }

  callbacks?.onStatus?.('DeepSeek 正在逐段生成分析...');
  const content = await readDeepSeekStream(response, callbacks);
  const report = normalizeAnalysisReport(content || '暂无分析结果');
  const chartAnnotations = normalizeChartAnnotations(content || '', report.summary);
  steps.push({ name: 'call_deepseek', status: 'done', summary: 'DeepSeek v4 Flash 已流式返回研究内容' });
  steps.push({ name: 'normalize_report', status: 'done', summary: '规范化研究报告、情景和图表标注' });
  callbacks?.onStatus?.('分析完成，已整理成结构化结论。');

  return {
    fund: prepared.fund,
    agent: { model: 'deepseek-v4-flash', steps, indicators: prepared.indicators },
    report,
    chartAnnotations,
    researchSources: prepared.researchSources,
    analysis: report.summary,
  };
}

export async function buildAnalyzeWorkspaceResponse(
  request: AnalyzeWorkspaceRequest,
  dependencies: AnalyzeWorkspaceDependencies,
): Promise<AnalyzeWorkspaceResponse> {
  const fallback = buildWorkspaceFallback(request, dependencies.deepSeekApiKey ? 'deepseek-v4-flash-fallback' : 'local-fallback');
  if (!dependencies.deepSeekApiKey) return fallback;

  const deepSeekFetch = dependencies.deepSeekFetch ?? fetch;
  const response = await deepSeekFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${dependencies.deepSeekApiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'deepseek-v4-flash',
      messages: [
        { role: 'system', content: '你是谨慎的基金组合研究助理。必须输出合法 JSON，必须标明不构成投资建议。' },
        { role: 'user', content: buildWorkspacePrompt(request) },
      ],
      temperature: 0.2,
    }),
  });
  if (!response.ok) {
    return fallback;
  }
  const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = data.choices?.[0]?.message?.content?.trim();
  return content ? normalizeWorkspaceResponse(content, { ...fallback, model: 'deepseek-v4-flash' }) : fallback;
}

export async function buildAnalyzeFundFollowUpResponse(
  request: AnalyzeFundFollowUpRequest,
  dependencies: AnalyzeFundDependencies,
): Promise<AnalyzeFundFollowUpResponse> {
  const deepSeekFetch = dependencies.deepSeekFetch ?? fetch;
  const prepared = await prepareAnalyzeFund(request, dependencies, undefined, { webResearch: request.tools?.webSearch !== false });
  const toolContext = buildFollowUpToolContext(request, prepared);
  if (!dependencies.deepSeekApiKey) {
    return buildFallbackFollowUpAnswer(request, prepared, toolContext);
  }

  const response = await deepSeekFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${dependencies.deepSeekApiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'deepseek-v4-flash',
      messages: [
        { role: 'system', content: '你是谨慎的基金研究助理，回答必须基于数据，不构成投资建议。' },
        { role: 'user', content: buildFollowUpPrompt(request, prepared, toolContext) },
      ],
      temperature: 0.22,
    }),
  });
  if (!response.ok) {
    throw new HttpError(502, 'DEEPSEEK_UPSTREAM_ERROR', 'DeepSeek 追问服务暂不可用');
  }
  const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const answer = data.choices?.[0]?.message?.content?.trim() || '暂时没有生成有效回答，请换个问题重试。';
  return {
    answer,
    model: 'deepseek-v4-flash',
    sourceNotes: ['结合当前行情、历史净值、主要指数和上一轮分析上下文生成；不构成投资建议。'],
    tools: toolContext.tools,
    memory: toolContext.memory,
  };
}
