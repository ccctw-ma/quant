'use client';

import { Bot, BrainCircuit, CheckCircle2, ClipboardCheck, Compass, LoaderCircle, Newspaper, Radar, ShieldAlert, Target, X, type LucideIcon } from 'lucide-react';
import { createPortal } from 'react-dom';
import type { WorkspaceAgentResponse } from '../types';

type Props = {
  analysis?: WorkspaceAgentResponse;
  loading?: boolean;
  error?: string;
  onClose: () => void;
};

const sectionIcon: Record<WorkspaceAgentResponse['sections'][number]['name'], LucideIcon> = {
  portfolio_review: Radar,
  quality_screen: ShieldAlert,
  buy_checklist: ClipboardCheck,
  thesis_tracker: BrainCircuit,
  news_pulse: Newspaper,
};

function confidenceLabel(value?: WorkspaceAgentResponse['discipline']['confidence']) {
  if (value === 'high') return '高置信';
  if (value === 'low') return '低置信';
  return '中置信';
}

function decisionClass(decision?: WorkspaceAgentResponse['verdict']['decision']) {
  if (decision === '通过') return 'is-positive';
  if (decision === '回避') return 'is-danger';
  if (decision === '需补充信息') return 'is-warning';
  return 'is-neutral';
}

export function WorkspaceAgentPanel({ analysis, loading, error, onClose }: Props) {
  const drawer = (
    <>
      <button className="fund-ai-drawer-scrim" type="button" aria-label="关闭全局 Agent 分析抽屉" onClick={onClose} />
      <aside className="fund-ai-panel workspace-agent-panel is-drawer" aria-label="全局 Agent 分析面板">
        <div className="fund-ai-panel-head">
          <div>
            <span><Bot className="h-4 w-4" /> Berkshire Agent</span>
            <strong>全局投研分析</strong>
            <small>{analysis ? `${analysis.model} · ${analysis.discipline.informationGrade} 级资料 · ${confidenceLabel(analysis.discipline.confidence)}` : '组合、持仓、自选、市场指数统一分析'}</small>
          </div>
          <div className="fund-ai-panel-actions">
            <button type="button" onClick={onClose} aria-label="关闭全局 Agent 分析">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="fund-ai-scroll">
          {loading && (
            <div className="fund-ai-loading">
              <LoaderCircle className="h-5 w-5 animate-spin" />
              正在结合组合、持仓、自选和市场指数生成全局诊断...
            </div>
          )}
          {error && <p className="fund-ai-error">{error}</p>}
          {analysis && (
            <div className="fund-ai-body workspace-agent-body">
              <section className={`workspace-verdict ${decisionClass(analysis.verdict.decision)}`}>
                <div>
                  <span><Target className="h-4 w-4" /> 综合判定</span>
                  <strong>{analysis.verdict.decision}</strong>
                  <p>{analysis.verdict.reason}</p>
                </div>
                <div className="workspace-evidence-strip">
                  <span>资料 {analysis.discipline.informationGrade}</span>
                  <span>{confidenceLabel(analysis.discipline.confidence)}</span>
                  <span>{analysis.discipline.dataFreshness}</span>
                </div>
              </section>

              <section>
                <h4><Compass className="h-4 w-4" /> 下一步动作</h4>
                <ul className="workspace-action-list">
                  {analysis.verdict.actionPath.map((action) => (
                    <li key={action}><CheckCircle2 className="h-4 w-4" /><span>{action}</span></li>
                  ))}
                </ul>
              </section>

              {analysis.sections.map((section) => {
                const Icon = sectionIcon[section.name];
                return (
                  <section className="workspace-agent-section" key={section.name}>
                    <h4><Icon className="h-4 w-4" /> {section.title}</h4>
                    <p>{section.summary}</p>
                    <div className="workspace-finding-grid">
                      {section.findings.map((finding) => (
                        <article className={`workspace-finding is-${finding.tone}`} key={`${section.name}-${finding.title}-${finding.detail}`}>
                          <strong>{finding.title}</strong>
                          <span>{finding.detail}</span>
                        </article>
                      ))}
                    </div>
                  </section>
                );
              })}

              <section className="workspace-agent-two-col">
                <div>
                  <h4>红线</h4>
                  {analysis.redFlags.length ? (
                    <ul>{analysis.redFlags.map((item) => <li key={item}>{item}</li>)}</ul>
                  ) : (
                    <p>当前未触发明显硬红线。</p>
                  )}
                </div>
                <div>
                  <h4>观察点</h4>
                  <ul>{analysis.watchPoints.map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
              </section>

              <section>
                <h4>复盘计划</h4>
                <div className="fund-ai-tags">
                  {analysis.nextReview.map((item) => <span key={item}>{item}</span>)}
                </div>
              </section>

              <section>
                <h4>证据与不确定性</h4>
                <ul className="fund-ai-source-note-list">
                  {[...analysis.discipline.sourceNotes, ...analysis.discipline.uncertainty].map((note) => <li key={note}>{note}</li>)}
                </ul>
              </section>
              <p className="fund-ai-footnote">{analysis.disclaimer}</p>
            </div>
          )}
        </div>
      </aside>
    </>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(drawer, document.body);
}
