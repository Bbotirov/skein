import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bot, Check, ChevronDown, FileText, Settings2, Sparkles, Users } from 'lucide-react';
import { HOME_AGENTS, HOME_TEAMS, plainName, type HomeSelection } from '../../shared/agents';
import type { LocalSubagentProfile } from '../../shared/subagents';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { Menu, MenuItem } from './ui/Menu';

/** "Skein" dropdown in the New Task headline: pick an example agent, a project profile or an agent team. */
export function HomeAgentSelector() {
  const { t } = useTranslation();
  const selection = useAppStore((s) => s.homeSelection);
  const setSelection = useAppStore((s) => s.setHomeSelection);
  const navigate = useAppStore((s) => s.navigate);
  const cwd = useSessionStore((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.path);
  const [open, setOpen] = useState(false);
  const [profiles, setProfiles] = useState<LocalSubagentProfile[]>([]);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    void window.qoder.subagents
      .listLocal(cwd)
      .then(setProfiles)
      .catch(() => setProfiles([]));
  }, [open, cwd]);

  const pick = (sel: HomeSelection | null) => {
    setSelection(sel);
    setOpen(false);
    window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('textarea')?.focus(), 30);
  };

  const isSel = (kind: HomeSelection['kind'], id: string) => selection?.kind === kind && selection.id === id;
  const label = selection ? plainName(selection.name) : t('home.roleDefault');

  return (
    <span className="home-agent-wrap">
      <button
        ref={triggerRef}
        type="button"
        className="home-agent-trigger"
        data-testid="home-agent-selector"
        data-selected={selection ? `${selection.kind}:${selection.id}` : 'skein'}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {selection?.kind === 'team' ? <Users size={14} aria-hidden="true" /> : selection ? <Bot size={14} aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
        <span className="home-agent-trigger-label">{label}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && (
        <Menu
          open
          onClose={() => setOpen(false)}
          label={t('home.roleDefault')}
          anchorRef={triggerRef}
          returnFocusRef={triggerRef}
          className="home-agent-menu"
          data-testid="home-agent-menu"
        >
          <button
            type="button"
            role="menuitemradio"
            tabIndex={-1}
            aria-checked={!selection}
            className="menu-item"
            data-testid="home-agent-skein"
            onClick={() => pick(null)}
          >
            <span className="menu-item-left">
              <Sparkles size={14} aria-hidden="true" />
              <span>{t('home.roleDefault')}</span>
            </span>
            {!selection && <Check size={13} aria-hidden="true" />}
          </button>
          <div className="home-agent-section">{t('homeAgents.agents')}</div>
          {HOME_AGENTS.map((a) => (
            <button
              key={a.id}
              type="button"
              role="menuitemradio"
              tabIndex={-1}
              aria-checked={isSel('agent', a.id)}
              className="menu-item"
              data-testid="home-agent-option"
              data-agent-id={a.id}
              onClick={() => pick({ kind: 'agent', id: a.id, name: a.name, instructions: a.instructions })}
            >
              <span className="menu-item-left home-agent-item-left">
                <Bot size={14} className="home-agent-item-icon" aria-hidden="true" />
                <span className="home-agent-item-content">
                  <span>{a.name}</span>
                  <span className="home-agent-desc">{a.description}</span>
                </span>
              </span>
              {isSel('agent', a.id) && <Check size={13} aria-hidden="true" />}
            </button>
          ))}
          {profiles.map((p) => (
            <button
              key={p.file}
              type="button"
              role="menuitemradio"
              tabIndex={-1}
              aria-checked={isSel('agent', `profile:${p.name}`)}
              className="menu-item"
              data-testid="home-agent-profile"
              data-agent-id={`profile:${p.name}`}
              title={p.file}
              onClick={() =>
                pick({
                  kind: 'agent',
                  id: `profile:${p.name}`,
                  name: p.name,
                  instructions: `For every request, delegate the work to the \`${p.name}\` subagent: call the delegate tool with source \`${p.name}\` (profile ${p.file}) and pass the request as its instructions. Then report its result.`,
                })
              }
            >
              <span className="menu-item-left home-agent-item-left">
                <FileText size={14} className="home-agent-item-icon" aria-hidden="true" />
                <span className="home-agent-item-content">
                  <span>{p.name}</span>
                  <span className="home-agent-desc">{p.description || `${p.origin} · ${t('homeAgents.readOnly')}`}</span>
                </span>
              </span>
              {isSel('agent', `profile:${p.name}`) && <Check size={13} aria-hidden="true" />}
            </button>
          ))}
          <MenuItem
            icon={<Settings2 size={14} aria-hidden="true" />}
            data-testid="home-agent-customize"
            onSelect={() => {
              setOpen(false);
              navigate('extensions', { extensionsTab: 'agents' });
            }}
          >
            {t('homeAgents.customize')}
          </MenuItem>
          <div className="home-agent-section">{t('homeAgents.teams')}</div>
          {HOME_TEAMS.map((team) => (
            <button
              key={team.id}
              type="button"
              role="menuitemradio"
              tabIndex={-1}
              aria-checked={isSel('team', team.id)}
              className="menu-item"
              data-testid="home-team-option"
              data-team-id={team.id}
              onClick={() => pick({ kind: 'team', id: team.id, name: team.name })}
            >
              <span className="menu-item-left home-agent-item-left">
                <Users size={14} className="home-agent-item-icon" aria-hidden="true" />
                <span className="home-agent-item-content">
                  <span>{team.name}</span>
                  <span className="home-agent-desc">{team.description}</span>
                </span>
              </span>
              {isSel('team', team.id) && <Check size={13} aria-hidden="true" />}
            </button>
          ))}
        </Menu>
      )}
    </span>
  );
}
