import { useState } from 'react';
import { GUIDE_AGENT_PROMPT, MEMORY_AGENT_PROMPT } from '../../services/packager/index.ts';
import { CURRENT_SCHEMA_VERSION } from '../../types/index.ts';
import { copyToClipboard } from '../../utils/index.ts';
import { IconCheck, IconCopy } from '../common/Icons.tsx';

export type AgentSpecTab = 'guide' | 'memory';

export interface AgentSpecPanelProps {
  initialTab?: AgentSpecTab;
  tripId?: string;
  onToast: (message: string) => void;
}

/**
 * Displays and copies the single-source-of-truth external Agent prompt templates
 * (`GUIDE_AGENT_PROMPT` & `MEMORY_AGENT_PROMPT`), aligned verbatim with `docs/package-spec.md`.
 */
export function AgentSpecPanel({
  initialTab = 'guide',
  tripId,
  onToast
}: AgentSpecPanelProps) {
  const [activeTab, setActiveTab] = useState<AgentSpecTab>(initialTab);
  const [copiedTab, setCopiedTab] = useState<AgentSpecTab | null>(null);

  const promptText = activeTab === 'guide' ? GUIDE_AGENT_PROMPT : MEMORY_AGENT_PROMPT;

  async function handleCopy() {
    const ok = await copyToClipboard(promptText);
    if (ok) {
      setCopiedTab(activeTab);
      onToast(
        activeTab === 'guide'
          ? '已复制行前导览包生成规范（guide.json）'
          : '已复制事后回忆包整理规范（memory.json）'
      );
      window.setTimeout(() => {
        setCopiedTab((prev) => (prev === activeTab ? null : prev));
      }, 2200);
    } else {
      onToast('复制失败，请手动全选下方规范文本复制');
    }
  }

  return (
    <div className="tg-spec-drawer" data-testid="agent-spec-panel">
      <div className="tg-spec-tabs" role="tablist" aria-label="选择 Agent 规范模板">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'guide'}
          className="tg-spec-tab-btn"
          onClick={() => setActiveTab('guide')}
          data-testid="spec-tab-guide"
        >
          行前导览包 (guide.json)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'memory'}
          className="tg-spec-tab-btn"
          onClick={() => setActiveTab('memory')}
          data-testid="spec-tab-memory"
        >
          事后回忆包 (memory.json)
        </button>
      </div>

      <p className="tg-transfer-card-desc">
        {activeTab === 'guide'
          ? `与 docs/package-spec.md 模板 A 同源（Schema v${CURRENT_SCHEMA_VERSION}）。粘贴给任意外部 AI Agent，让它产出合法的 guide.json（或连同 assets/ 配图打包为 ZIP）。`
          : `与 docs/package-spec.md 模板 B 同源（Schema v${CURRENT_SCHEMA_VERSION}）。将导出的旅行包（含 AGENT_DIGEST.md / trip.json）连同本提示词发给任意外部 Agent${tripId ? `，记得保留 tripId="${tripId}"` : ''}。`}
      </p>

      <pre className="tg-spec-pre" data-testid="agent-spec-text">
        {promptText}
      </pre>

      <div className="tg-transfer-card-actions" style={{ justifyContent: 'flex-end' }}>
        <button
          type="button"
          className="tg-btn tg-btn-primary"
          onClick={() => void handleCopy()}
          data-testid="copy-agent-spec-btn"
        >
          {copiedTab === activeTab ? <IconCheck size={16} /> : <IconCopy size={16} />}
          <span>
            {copiedTab === activeTab
              ? '已复制到剪贴板'
              : activeTab === 'guide'
                ? '复制行前导览规范'
                : '复制回忆整理规范'}
          </span>
        </button>
      </div>
    </div>
  );
}
