import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { useSessionStore } from '../store/sessionStore';

const ACTIVITY_PREF_KEY = 'skein.ui.newTask.activityCollapsed';

interface ActivityCell {
  key: string;
  count: number;
  level: number;
  title: string;
}

function readActivityOpen(): boolean {
  try {
    return window.localStorage.getItem(ACTIVITY_PREF_KEY) === '0';
  } catch {
    return false;
  }
}

export function HomeActivity() {
  const { t, i18n } = useTranslation();
  const dailyCounts = useSessionStore((s) => s.dailyCounts);
  const [activityOpen, setActivityOpen] = useState<boolean>(readActivityOpen);

  const monthLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(i18n.language || 'en', { month: 'short' });
    return Array.from({ length: 12 }, (_, i) => fmt.format(new Date(2024, i, 1)));
  }, [i18n.language]);

  // 52 weeks x 7 days heatmap from real persisted session dates
  const activity = useMemo(() => {
    const cols: ActivityCell[][] = [];
    const today = new Date();
    const startDate = new Date(today);
    startDate.setDate(today.getDate() - 52 * 7 + 1);
    const dayFmt = new Intl.DateTimeFormat(i18n.language || 'en', {
      month: 'short',
      day: 'numeric',
    });
    let total = 0;
    let activeDays = 0;

    for (let w = 0; w < 52; w++) {
      const col: ActivityCell[] = [];
      for (let d = 0; d < 7; d++) {
        const cur = new Date(startDate);
        cur.setDate(startDate.getDate() + w * 7 + d);
        const key = cur.toISOString().slice(0, 10);
        const count = dailyCounts[key] ?? 0;
        if (count > 0) {
          total += count;
          activeDays += 1;
        }
        const level = count === 0 ? 0 : count === 1 ? 1 : count <= 2 ? 2 : count <= 4 ? 3 : 4;
        col.push({
          key,
          count,
          level,
          title: t('s28.newTask.activityCell', { date: dayFmt.format(cur), count }),
        });
      }
      cols.push(col);
    }
    return { cols, total, activeDays };
  }, [dailyCounts, i18n.language, t]);

  const toggleActivity = () => {
    setActivityOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ACTIVITY_PREF_KEY, next ? '0' : '1');
      } catch {
        // storage unavailable: keep the in-memory state
      }
      return next;
    });
  };

  return (
    <section className="s28-home-activity" aria-labelledby="s28-activity-title">
      <div className="s28-home-activity-head">
        <div className="s28-home-activity-copy">
          <h2 id="s28-activity-title" className="s28-home-activity-title">
            {t('s28.newTask.activityTitle')}
          </h2>
          <p className="s28-home-activity-summary">
            {t('s28.newTask.activitySummary', { count: activity.total, days: activity.activeDays })}
          </p>
        </div>
        <button
          type="button"
          className="s28-home-activity-toggle"
          data-testid="newtask-activity-toggle"
          aria-expanded={activityOpen}
          aria-controls="s28-activity-body"
          aria-label={t('s28.newTask.activityToggle')}
          title={t('s28.newTask.activityToggle')}
          onClick={toggleActivity}
        >
          <ChevronDown size={15} data-open={activityOpen} aria-hidden="true" />
        </button>
      </div>
      <div id="s28-activity-body" className="s28-activity-body" hidden={!activityOpen}>
        <div className="s28-activity-scroll">
          <div className="s28-activity-frame">
            <div className="s28-activity-months" aria-hidden="true">
              {monthLabels.map((label, idx) => (
                <span key={idx}>{label}</span>
              ))}
            </div>
            <div
              className="s28-activity-grid"
              role="img"
              aria-label={
                t('s28.newTask.activityTitle') +
                ': ' +
                t('s28.newTask.activitySummary', {
                  count: activity.total,
                  days: activity.activeDays,
                })
              }
            >
              {activity.cols.map((col, wIdx) => (
                <div key={wIdx} className="s28-activity-col">
                  {col.map((cell) => (
                    <span
                      key={cell.key}
                      className="s28-activity-cell"
                      data-level={cell.level}
                      title={cell.title}
                      aria-label={cell.title}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="s28-activity-legend" aria-hidden="true">
          <span>{t('home.heatmapLess')}</span>
          {[1, 2, 3, 4].map((level) => (
            <span key={level} className="s28-activity-cell" data-level={level} />
          ))}
          <span>{t('home.heatmapMore')}</span>
        </div>
      </div>
    </section>
  );
}
