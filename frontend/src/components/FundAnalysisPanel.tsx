'use client';

import { Activity, Bot, Brain, Globe2, LoaderCircle, SendHorizontal, Sparkles, X, type LucideIcon } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { FundAnalysisFollowUpMemory, FundAnalysisFollowUpMessage, FundAnalysisFollowUpResponse, FundAnalysisResponse } from '../types';
import { Button } from './ui/button';

type AnalysisTarget = {
  code: string;
  name: string;
};

type Props = {
  target?: AnalysisTarget;
  analysis?: FundAnalysisResponse;
  loadingCode?: string;
  streamingStatus?: string;
  streamingDraft?: string;
  error?: string;
  followUpMessages?: FundAnalysisFollowUpMessage[];
  followUpLoading?: boolean;
  followUpError?: string;
  followUpMemory?: FundAnalysisFollowUpMemory;
  onAskFollowUp?: (question: string) => Promise<void> | void;
  onClose: () => void;
};

function probabilityLabel(probability: 'low' | 'medium' | 'high') {
  if (probability === 'high') return '高概率';
  if (probability === 'low') return '低概率';
  return '中性情景';
}

type ToolName = FundAnalysisFollowUpResponse['tools'][number]['name'];

const toolMeta: Record<ToolName, { label: string; caption: string; Icon: LucideIcon }> = {
  memory: { label: '记忆', caption: '延续本只基金的追问上下文', Icon: Brain },
  sandbox: { label: 'Sandbox', caption: '重算收益、回撤和波动指标', Icon: Activity },
  web_search: { label: 'Web Search', caption: '读取公开基金材料和网页摘要', Icon: Globe2 },
};

function compactMemory(summary?: string) {
  return (summary ?? '')
    .replace(/既有记忆：/g, '')
    .replace(/用户刚问：/g, '最近提问：')
    .replace(/\s+/g, ' ')
    .slice(0, 180);
}

export function FundAnalysisPanel({ target, analysis, loadingCode, streamingStatus, streamingDraft, error, followUpMessages = [], followUpLoading, followUpError, followUpMemory, onAskFollowUp, onClose }: Props) {
  const [followUpQuestion, setFollowUpQuestion] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);
  const suggestions = useMemo(() => [
    '现在适合加仓吗？',
    '最大风险是什么？',
    '接下来重点看哪些信号？',
  ], []);
  const latestToolResults = useMemo(() => {
    for (let index = followUpMessages.length - 1; index >= 0; index -= 1) {
      const message = followUpMessages[index];
      if (message.role === 'assistant' && message.tools?.length) return message.tools;
    }
    return [];
  }, [followUpMessages]);
  const memorySummary = useMemo(() => compactMemory(followUpMemory?.summary), [followUpMemory?.summary]);
  const memoryFacts = useMemo(() => (followUpMemory?.facts ?? []).slice(-3), [followUpMemory?.facts]);
  const agentTools = useMemo(() => (Object.entries(toolMeta) as Array<[ToolName, typeof toolMeta[ToolName]]>).map(([name, meta]) => {
    const result = latestToolResults.find((tool) => tool.name === name);
    return { name, ...meta, status: result?.status ?? 'ready', summary: result?.summary ?? meta.caption };
  }), [latestToolResults]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView?.({ block: 'end' });
  }, [followUpLoading, followUpMessages.length]);

  if (!target) return null;

  function submitFollowUp(question = followUpQuestion) {
    const normalized = question.trim();
    if (!normalized || followUpLoading) return;
    setFollowUpQuestion('');
    void onAskFollowUp?.(normalized);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitFollowUp();
  }

  const drawer = (
    <>
      <button className="fund-ai-drawer-scrim" type="button" aria-label="关闭智能分析抽屉" onClick={onClose} />
      <aside className="fund-ai-panel is-drawer" aria-label={`${target.name} 智能分析抽屉`}>
        <div className="fund-ai-panel-head">
          <div>
            <span><Bot className="h-4 w-4" /> Deepseek Agent</span>
            <strong>{target.name} 走势智能分析</strong>
            <small>{target.code} · 右侧抽屉 · 完整走势研判{analysis ? ` · ${analysis.agent.model}` : ''}</small>
          </div>
          <div className="fund-ai-panel-actions">
            <button type="button" onClick={onClose} aria-label="关闭智能分析">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="fund-ai-scroll">
          {loadingCode === target.code && (
            <div className="fund-ai-loading">
              <LoaderCircle className="h-5 w-5 animate-spin" />
              {streamingStatus || '正在联网读取公开材料并生成分析…'}
            </div>
          )}
          {error && <p className="fund-ai-error">{error}</p>}
          {streamingDraft && (loadingCode === target.code || !analysis) && (
            <div className="fund-ai-stream">
              <h4>流式草稿</h4>
              <pre>{streamingDraft}</pre>
            </div>
          )}
          {analysis && (
            <div className="fund-ai-body">
              <section className="fund-ai-agent-card" aria-label="智能体上下文">
                <div className="fund-ai-agent-card-head">
                  <span><Sparkles className="h-4 w-4" /> Agent Context</span>
                  <p>{memorySummary || `${target.name} 的行情、报告和后续追问会在当前抽屉内连续承接。`}</p>
                </div>
                <div className="fund-ai-agent-tools" aria-label="工具状态">
                  {agentTools.map((tool) => {
                    const Icon = tool.Icon;
                    return (
                      <div className={`fund-ai-agent-tool is-${tool.status}`} key={tool.name} title={tool.summary}>
                        <Icon className="h-4 w-4" />
                        <span>{tool.label}</span>
                        <small>{tool.status === 'used' ? 'used' : tool.status === 'skipped' ? 'skipped' : 'ready'}</small>
                      </div>
                    );
                  })}
                </div>
              </section>
              <section className="fund-ai-summary-card">
                <h4>核心判断</h4>
                <p>{analysis.report.summary}</p>
              </section>
              <section className="fund-ai-grid">
                <div>
                  <h4>走势</h4>
                  <p>{analysis.report.trend}</p>
                </div>
                <div>
                  <h4>驱动</h4>
                  <p>{analysis.report.marketDrivers}</p>
                </div>
                <div>
                  <h4>后续</h4>
                  <p>{analysis.report.outlook}</p>
                </div>
                <div>
                  <h4>风险</h4>
                  <p>{analysis.report.risk}</p>
                </div>
              </section>
              {analysis.report.watchPoints.length > 0 && (
                <section>
                  <h4>关注点</h4>
                  <div className="fund-ai-tags">
                    {analysis.report.watchPoints.map((point) => <span key={point}>{point}</span>)}
                  </div>
                </section>
              )}
              {analysis.report.scenarios.length > 0 && (
                <section>
                  <h4>情景</h4>
                  <ul className="fund-ai-scenario-list">
                    {analysis.report.scenarios.map((scenario) => (
                      <li key={scenario.name}>
                        <strong>{scenario.name}</strong>
                        <em>{probabilityLabel(scenario.probability)}</em>
                        <span>{scenario.description}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {analysis.report.sourceNotes.length > 0 && (
                <section>
                  <h4>分析依据</h4>
                  <ul className="fund-ai-source-note-list">
                    {analysis.report.sourceNotes.map((note) => <li key={note}>{note}</li>)}
                  </ul>
                </section>
              )}
              <section>
                <h4>来源</h4>
                {analysis.researchSources.length > 0 ? (
                  <div className="fund-ai-links">
                    {analysis.researchSources.map((source) => (
                      <a key={source.url} href={source.url} target="_blank" rel="noreferrer">
                        {source.title}
                      </a>
                    ))}
                  </div>
                ) : (
                  <p>本次未读取到可用公开网页材料，分析主要依据行情接口与历史净值。</p>
                )}
              </section>
              <p className="fund-ai-footnote">{analysis.report.disclaimer}</p>
              <section className="fund-ai-chat" aria-label="继续追问智能分析">
                <div className="fund-ai-chat-head">
                  <div>
                    <h4>继续追问</h4>
                    <p>{followUpMessages.length > 0 ? '多轮内容会按时间连续保留。' : '可以围绕仓位、风险和观察信号继续问。'}</p>
                  </div>
                  {followUpLoading && <LoaderCircle className="h-4 w-4 animate-spin" />}
                </div>
                <div className="fund-ai-chat-log" aria-live="polite">
                  {followUpMessages.length > 0 ? (
                    <>
                      {followUpMessages.map((message, index) => (
                        <div className={`fund-ai-chat-row is-${message.role}`} key={`${message.role}-${index}-${message.content.slice(0, 12)}`}>
                          <span className="fund-ai-chat-avatar" aria-hidden="true">{message.role === 'user' ? '你' : <Bot className="h-4 w-4" />}</span>
                          <div className={`fund-ai-chat-bubble is-${message.role}`}>
                            <strong>{message.role === 'user' ? '你' : message.model ? `DeepSeek · ${message.model}` : 'DeepSeek'}</strong>
                            <p>{message.content}</p>
                            {message.tools && message.tools.length > 0 && (
                              <details className="fund-ai-tool-trace">
                                <summary>工具记录 · {message.tools.filter((tool) => tool.status === 'used').length}/{message.tools.length}</summary>
                                <div>
                                  {message.tools.map((tool) => {
                                    const Icon = toolMeta[tool.name].Icon;
                                    return (
                                      <span className={tool.status === 'used' ? 'is-used' : 'is-skipped'} key={`${tool.name}-${tool.summary}`} title={tool.summary}>
                                        <Icon className="h-3.5 w-3.5" />
                                        <em>{toolMeta[tool.name].label}</em>
                                        <small>{tool.summary}</small>
                                      </span>
                                    );
                                  })}
                                </div>
                              </details>
                            )}
                          </div>
                        </div>
                      ))}
                    </>
                  ) : (
                    <p className="fund-ai-chat-empty">继续问一句后，这里会像常见 chat bot 一样保留上下文和每轮回答。</p>
                  )}
                  {followUpLoading && (
                    <div className="fund-ai-chat-row is-assistant">
                      <span className="fund-ai-chat-avatar" aria-hidden="true"><Bot className="h-4 w-4" /></span>
                      <div className="fund-ai-chat-bubble is-assistant is-thinking">
                        <strong>DeepSeek</strong>
                        <p>正在结合记忆、指标沙盒和公开材料生成回答…</p>
                        <div className="fund-ai-thinking-dots" aria-hidden="true"><i /><i /><i /></div>
                      </div>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>
                {followUpError && <p className="fund-ai-chat-error">{followUpError}</p>}
                {memoryFacts.length > 0 && (
                  <div className="fund-ai-memory-line">
                    <strong>记忆</strong>
                    <span>{memoryFacts.join(' · ')}</span>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
        {analysis && (
          <div className="fund-ai-chat-composer" aria-label="固定追问输入区">
            {followUpMessages.length === 0 && (
              <div className="fund-ai-chat-suggestions" aria-label="追问建议">
                {suggestions.map((item) => (
                  <button key={item} type="button" onClick={() => submitFollowUp(item)} disabled={followUpLoading || !onAskFollowUp}>{item}</button>
                ))}
              </div>
            )}
            <form className="fund-ai-chat-form" onSubmit={handleSubmit}>
              <textarea
                aria-label="继续追问 DeepSeek"
                value={followUpQuestion}
                onChange={(event) => setFollowUpQuestion(event.target.value)}
                placeholder="继续追问，例如：现在适合加仓还是先观察？"
                maxLength={500}
                disabled={!onAskFollowUp || followUpLoading}
              />
              <Button type="submit" size="sm" disabled={!followUpQuestion.trim() || !onAskFollowUp || followUpLoading}>
                {followUpLoading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
                发送
              </Button>
            </form>
          </div>
        )}
      </aside>
    </>
  );

  return typeof document === 'undefined' ? null : createPortal(drawer, document.body);
}
