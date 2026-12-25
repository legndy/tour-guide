import { THEME_PRESETS } from '../../theme/index.ts';
import type { TripCity } from '../../types/index.ts';
import { cityHasThemeCustomization } from '../../utils/index.ts';

export interface CityFilterBarProps {
  cities: readonly TripCity[];
  activeCityId: string | null;
  onSelectCity: (cityId: string | null) => void;
}

/**
 * Multi-city selector bar. Only renders when the trip defines 2 or more cities,
 * keeping single-city or unsplit trips clean and free of redundant hierarchy.
 */
export function CityFilterBar({ cities, activeCityId, onSelectCity }: CityFilterBarProps) {
  if (cities.length <= 1) {
    return null;
  }

  const activeCity = activeCityId ? cities.find((c) => c.id === activeCityId) : undefined;
  const activeCityThemeName = activeCity?.themeId
    ? THEME_PRESETS[activeCity.themeId].name
    : null;

  return (
    <section className="tg-city-bar" aria-label="按城市筛选" data-testid="city-filter-bar">
      <div className="tg-city-pills" role="group" aria-label="城市切换">
        <button
          type="button"
          className="tg-city-pill"
          aria-pressed={activeCityId === null}
          data-testid="city-tab-all"
          onClick={() => onSelectCity(null)}
        >
          全部城市
        </button>
        {cities.map((city) => {
          const hasTheme = cityHasThemeCustomization(city);
          return (
            <button
              key={city.id}
              type="button"
              className="tg-city-pill"
              aria-pressed={activeCityId === city.id}
              data-testid={`city-tab-${city.id}`}
              onClick={() => onSelectCity(city.id)}
            >
              {hasTheme && (
                <span
                  className="tg-city-theme-dot"
                  aria-hidden="true"
                  title="该城市配置了专属视觉主题"
                />
              )}
              <span>{city.name}</span>
            </button>
          );
        })}
      </div>

      {activeCity && (activeCity.summary || activeCityThemeName || activeCity.themeOverride) && (
        <div className="tg-city-banner" data-testid="active-city-banner">
          <div className="tg-inline-header">
            <strong style={{ fontFamily: 'var(--tg-font-display)' }}>
              {activeCity.name}
              {activeCity.localName ? ` · ${activeCity.localName}` : ''}
            </strong>
            {(activeCityThemeName || activeCity.themeOverride) && (
              <span className="tg-badge tg-badge-mono">
                {activeCityThemeName ? `城市主题：${activeCityThemeName}` : '已应用城市配色覆写'}
              </span>
            )}
          </div>
          {activeCity.summary && <p className="tg-meta-note">{activeCity.summary}</p>}
        </div>
      )}
    </section>
  );
}
