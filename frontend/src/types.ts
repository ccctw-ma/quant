export type Holding = {
  id: string;
  fundCode: string;
  fundName: string;
  /** 代码来源：auto = 按名称自动补全，manual = 用户手动填写/确认。 */
  codeSource?: 'auto' | 'manual';
  /** 真实持仓份额。存在时累计盈亏按 shares * 最新净值/单价 计算。 */
  shares?: number;
  costAmount: number;
  /** 仅作为平台截图/手填的记录市值；没有 shares 时不再反推份额。 */
  recordedMarketValue?: number;
  recordedDailyProfit?: number;
  accountName?: string;
  platform?: 'manual' | 'alipay' | 'wechat' | 'tiantian' | 'xueqiu' | 'other';
  targetWeight?: number;
  alertPercent?: number;
  purchaseDate?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
};

export type WatchItem = {
  fundCode: string;
  fundName: string;
  createdAt: string;
};

export type FundQuote = {
  code: string;
  name: string;
  assetType?: 'fund' | 'stock' | 'index';
  market?: 'SH' | 'SZ' | 'BJ' | 'HK' | 'US';
  netValue: number;
  officialNetValue?: number;
  dailyChangePercent?: number;
  change?: number;
  open?: number;
  previousClose?: number;
  high?: number;
  low?: number;
  volume?: number;
  turnover?: number;
  quoteDate: string;
  estimateTime?: string;
  quoteType?: 'official' | 'estimate' | 'fallback';
  source: string;
};

export type IndexQuote = {
  code: string;
  name: string;
  value: number;
  change: number;
  changePercent: number;
  quoteTime: string;
};

export type FundHistoryPoint = {
  date: string;
  netValue: number;
  open?: number;
  close?: number;
  high?: number;
  low?: number;
};

export type FundIntradayPoint = {
  time: string;
  price: number;
  average?: number;
  open?: number;
  close?: number;
  high?: number;
  low?: number;
  volume?: number;
  source?: string;
  sourceType?: 'direct' | 'estimated';
};

export type FundHolding = {
  code: string;
  name: string;
  weight: number;
  rank?: number;
  isTopTen?: boolean;
  shares?: number;
  marketValue?: number;
  changeType?: string;
  industry?: string;
};

export type FundHoldings = {
  reportDate?: string;
  source?: string;
  linkedEtfCode?: string;
  linkedEtfName?: string;
  stocks: FundHolding[];
};

export type FundAnalysisIndicators = {
  totalReturn: number;
  maxDrawdown: number;
  shortMomentum: number;
  volatility: number;
  trendSlope: number;
  sampleSize: number;
};

export type FundAnalysisReport = {
  summary: string;
  trend: string;
  marketDrivers: string;
  outlook: string;
  risk: string;
  beginnerGuide: {
    riskLevel: 'R1' | 'R2' | 'R3' | 'R4' | 'R5';
    riskExplanation: string;
    netValueExplanation: string;
    trendExplanation: string;
    suggestedAction: '继续持有' | '观察等待' | '分批加仓' | '分批减仓' | '避免追涨';
    actionPath: string[];
    suitableFor: string[];
    avoid: string[];
  };
  scenarios: Array<{ name: string; probability: 'low' | 'medium' | 'high'; description: string }>;
  watchPoints: string[];
  sourceNotes: string[];
  disclaimer: string;
};

export type FundAnalysisResponse = {
  fund: FundQuote;
  agent: {
    model: string;
    steps: Array<{ name: string; status: 'done'; summary: string }>;
    indicators: FundAnalysisIndicators;
  };
  report: FundAnalysisReport;
  chartAnnotations: Array<{ date?: string; label: string; description: string; tone: 'positive' | 'negative' | 'neutral' }>;
  researchSources: Array<{ title: string; url: string; summary: string }>;
  analysis: string;
};

export type FundAnalysisFollowUpResponse = {
  answer: string;
  model: string;
  sourceNotes: string[];
  tools: Array<{
    name: 'memory' | 'sandbox' | 'web_search';
    title: string;
    status: 'used' | 'skipped';
    summary: string;
    details?: string[];
  }>;
  memory: {
    summary: string;
    facts: string[];
    updatedAt: string;
  };
};

export type FundAnalysisFollowUpMessage = {
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  tools?: FundAnalysisFollowUpResponse['tools'];
};

export type FundAnalysisFollowUpMemory = FundAnalysisFollowUpResponse['memory'];

export type WorkspaceAgentResponse = {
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
    findings: Array<{ title: string; detail: string; tone: 'positive' | 'warning' | 'danger' | 'neutral' }>;
  }>;
  redFlags: string[];
  watchPoints: string[];
  nextReview: string[];
  disclaimer: string;
};

export type PortfolioItem = Holding & {
  quote?: FundQuote;
  marketValue: number;
  profit: number;
  returnRate: number;
  weight: number;
  estimatedDailyProfit: number;
  dailyProfitAvailable: boolean;
  dailyProfitDate?: string;
  dailyProfitIsCurrent: boolean;
  holdingDays?: number;
  quoteStatus: 'ok' | 'missing';
  valuationMethod: 'shares' | 'recorded';
};

export type PortfolioLedger = {
  accountName: string;
  platform: string;
  marketValue: number;
  costAmount: number;
  profit: number;
  holdingCount: number;
};

export type PortfolioSignal = {
  title: string;
  detail: string;
  tone: 'positive' | 'warning' | 'danger' | 'neutral';
};

export type PortfolioPlan = {
  title: string;
  amount: number;
  cadence: string;
  detail: string;
};

export type PortfolioSummary = {
  totalCost: number;
  totalMarketValue: number;
  totalProfit: number;
  totalReturnRate: number;
  estimatedDailyProfit: number;
  dailyProfitAvailable: boolean;
  dailyProfitDate?: string;
  dailyProfitIsCurrent: boolean;
  liveQuoteRatio: number;
  ledgers: PortfolioLedger[];
  riskSignals: PortfolioSignal[];
  reportSignals: PortfolioSignal[];
  actionSignals: PortfolioSignal[];
  plan: PortfolioPlan;
  items: PortfolioItem[];
};

export type ExportedLocalData = {
  holdings: Holding[];
  watchlist: WatchItem[];
};
