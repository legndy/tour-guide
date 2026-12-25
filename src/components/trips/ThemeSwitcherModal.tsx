import { THEME_LIST } from '../../theme/index.ts';
import type { ThemeId } from '../../types/index.ts';
import { IconCheck } from '../common/Icons.tsx';
import { Modal } from '../common/Modal.tsx';

export interface ThemeSwitcherModalProps {
  currentThemeId: ThemeId;
  activeCityName?: string | null;
  onSelectTheme: (themeId: ThemeId) => void;
  onClose: () => void;
}

/** Built-in destination theme gallery using swatches sourced strictly from THEME_PRESETS. */
export function ThemeSwitcherModal({
  currentThemeId,
  activeCityName,
  onSelectTheme,
  onClose
}: ThemeSwitcherModalProps) {
  return (
    <Modal title="切换目的地手账主题" onClose={onClose} testId="theme-switcher-modal">
      <p className="tg-subtitle" style={{ marginBottom: 'var(--tg-space-3)' }}>
        {activeCityName
          ? `当前正在浏览城市「${activeCityName}」；选择新主题将更新整趟行程的默认主题并立即持久化。`
          : '选择最契合本趟旅行气质的手账主题，色彩与字体氛围将立即切换并自动保存。'}
      </p>
      <div className="tg-theme-grid" role="group" aria-label="内置目的地主题列表">
        {THEME_LIST.map((preset) => {
          const active = preset.id === currentThemeId;
          return (
            <button
              key={preset.id}
              type="button"
              className="tg-theme-card"
              aria-pressed={active}
              data-testid={`theme-option-${preset.id}`}
              onClick={() => onSelectTheme(preset.id)}
            >
              <div className="tg-inline-header">
                <div className="tg-theme-swatches" aria-hidden="true">
                  <span
                    className="tg-swatch-dot"
                    style={{ backgroundColor: preset.tokens['--tg-bg-canvas'] }}
                  />
                  <span
                    className="tg-swatch-dot"
                    style={{ backgroundColor: preset.tokens['--tg-accent-primary'] }}
                  />
                  <span
                    className="tg-swatch-dot"
                    style={{ backgroundColor: preset.tokens['--tg-accent-secondary'] }}
                  />
                </div>
                {active && (
                  <span className="tg-badge tg-badge-accent">
                    <IconCheck size={12} />
                    当前
                  </span>
                )}
              </div>
              <span className="tg-theme-name">{preset.name}</span>
              <span className="tg-theme-desc">{preset.description}</span>
            </button>
          );
        })}
      </div>
      <div className="tg-form-actions" style={{ marginTop: 'var(--tg-space-4)' }}>
        <button type="button" className="tg-btn tg-btn-primary" onClick={onClose}>
          完成
        </button>
      </div>
    </Modal>
  );
}
