import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bot, FileText, Users } from 'lucide-react';
import { HOME_AGENTS, HOME_TEAMS, homeAgentById, plainName, TEAM_MAX_SUBAGENTS } from '../../shared/agents';
import type { LocalSubagentProfile } from '../../shared/subagents';
import { useAppStore } from '../store/appStore';

/** Extensions → Agents: the example agents and teams, plus project profiles from .agents/agents (read-only). */
export function AgentsPanel({ activeCwd }: { activeCwd?: string }) {
  const { t } = useTranslation();
  const navigate = useAppStore((s) => s.navigate);
  const setHomeSelection = useAppStore((s) => s.setHomeSelection);
  const [profiles, setProfiles] = useState<LocalSubagentProfile[] | null>(null);

  useEffect(() => {
    let alive = true;
    void window.qoder.subagents
      .listLocal(activeCwd)
      .then((list) => alive && setProfiles(list))
      .catch(() => alive && setProfiles([]));
    return () => {
      alive = false;
    };
  }, [activeCwd]);

  const card: React.CSSProperties = {
    border: '1px solid var(--border-subtle)',
    borderRadius: 10,
    background: 'var(--bg-container)',
    padding: '10px 12px',
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  };

  return (
    <div data-testid="extensions-agents" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <section>
        <h3 style={{ fontSize: 13, margin: '0 0 8px' }}>{t('homeAgents.agents')}</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8 }}>
          {HOME_AGENTS.map((a) => (
            <div key={a.id} style={card} data-testid="extensions-agent" data-agent-id={a.id}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
                <Bot size={14} /> {a.name}
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.description}</span>
              <button
                type="button"
                className="qv-btn"
                style={{ alignSelf: 'flex-start', height: 26, fontSize: 12, marginTop: 4 }}
                data-testid="extensions-agent-use"
                onClick={() => {
                  setHomeSelection({ kind: 'agent', id: a.id, name: a.name, instructions: a.instructions });
                  navigate('new-task');
                }}
              >
                {t('homeAgents.useInNewTask')}
              </button>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h3 style={{ fontSize: 13, margin: '0 0 8px' }}>{t('homeAgents.teams')}</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8 }}>
          {HOME_TEAMS.map((team) => (
            <div key={team.id} style={card} data-testid="extensions-team" data-team-id={team.id}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
                <Users size={14} /> {team.name}
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{team.description}</span>
              <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>
                {t('homeAgents.members', { max: TEAM_MAX_SUBAGENTS })}{' '}
                {team.members.map((m) => plainName(homeAgentById(m)?.name ?? m)).join(', ')}
              </span>
              <button
                type="button"
                className="qv-btn"
                style={{ alignSelf: 'flex-start', height: 26, fontSize: 12, marginTop: 4 }}
                data-testid="extensions-team-use"
                onClick={() => {
                  setHomeSelection({ kind: 'team', id: team.id, name: team.name });
                  navigate('new-task');
                }}
              >
                {t('homeAgents.useInNewTask')}
              </button>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h3 style={{ fontSize: 13, margin: '0 0 4px' }}>{t('homeAgents.projectProfiles')}</h3>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>{t('homeAgents.projectProfilesHint')}</div>
        {profiles === null ? null : profiles.length === 0 ? (
          <div data-testid="extensions-agents-profiles-empty" style={{ fontSize: 12.5, color: 'var(--text-faint)' }}>
            {t('homeAgents.noProfiles')}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8 }}>
            {profiles.map((p) => (
              <div key={p.file} style={card} data-testid="extensions-agent-profile" title={p.file}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
                  <FileText size={14} /> {p.name}
                </span>
                {p.description && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{p.description}</span>}
                <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>
                  {p.origin} · {t('homeAgents.readOnly')}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
