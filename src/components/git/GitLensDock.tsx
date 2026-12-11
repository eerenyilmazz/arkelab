import { AnimatePresence, motion } from 'framer-motion';
import React, { useEffect, useState } from 'react';
import { Braces, CircleDot, ExternalLink, GitBranch, GitCommitHorizontal, GitPullRequest, Radio, RefreshCw, X } from 'lucide-react';
import { useAgentStore } from '../../store/useAgentStore';

type Props = {
  projectId?: string;
  call?: (action: string, values?: Record<string, unknown>) => Promise<any>;
  data?: any;
  onRefresh?: () => void | Promise<void>;
  onOpenGit?: () => void;
};

function relativeTime(value?: string) {
  const timestamp = Date.parse(value || '');
  if (!Number.isFinite(timestamp)) return '';
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60000));
  return minutes < 1 ? 'now' : minutes < 60 ? `${minutes} dk` : minutes < 1440 ? `${Math.round(minutes / 60)} sa` : `${Math.round(minutes / 1440)} days`;
}

export function GitLensDock({ projectId, call, data, onRefresh, onOpenGit }: Props) {
  const open = useAgentStore((state) => state.gitOpen);
  const setOpen = useAgentStore((state) => state.setGitOpen);
  const [diff, setDiff] = useState<{ title: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const commits = (data?.graph || data?.log || []).slice(0, 4);
  const files = data?.files || [];
  const staged = files.filter((file: any) => file.staged).length;
  const conflicts = files.filter((file: any) => /U/.test(file.status || '')).length;
  const [pr, setPr] = useState<any>(null);
  const [prTitle, setPrTitle] = useState('');
  const [prDraft, setPrDraft] = useState(false);
  const [prBusy, setPrBusy] = useState(false);
  const [prNotice, setPrNotice] = useState('');
  const loadPr = async () => {
    if (!call || !projectId) return;
    const status = await call('git:pr-status', { projectId });
    if (status) setPr(status);
  };
  useEffect(() => {
    if (open) void loadPr();
  }, [open, projectId, data?.branch]);
  useEffect(() => {
    if (!prTitle && commits[0]) setPrTitle(commits[0].subject || commits[0].message || '');
  }, [commits[0]?.hash]);
  const createPr = async () => {
    if (!call || !projectId || !prTitle.trim()) return;
    setPrBusy(true);
    setPrNotice('');
    try {
      const result = await call('git:pr-create', { projectId, title: prTitle, draft: prDraft });
      if (result?.pr) setPrNotice(result.created ? 'PR opened.' : 'An open PR already exists for this branch.');
      await loadPr();
    } finally {
      setPrBusy(false);
    }
  };

  const openDiff = async () => {
    const file = files[0];
    if (!file || !call || !projectId) return;
    setBusy(true);
    setDiff({ title: file.path, text: 'Loading diff…' });
    try {
      const text = await call('git:file-diff', { projectId, path: file.path, staged: !!file.staged });
      setDiff({ title: file.path, text: text || 'No diff to show for this file.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.aside className="syn-git-dock syn-glass" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }}>
          <header>
            <div><span className="syn-eyebrow">REPO TELEMETRY // LIVE</span><h2><GitBranch size={15} /> {data?.repository ? data.branch || 'detached HEAD' : 'No Git repository'}</h2></div>
            <span className="syn-sync"><Radio size={11} />{data?.repository ? `${data.ahead ?? '–'}↑ ${data.behind ?? '–'}↓` : 'OFFLINE'}</span>
            <button type="button" aria-label="Refresh Git data" onClick={() => void onRefresh?.()}><RefreshCw size={14} /></button>
            <button type="button" aria-label="Close the Git panel" onClick={() => setOpen(false)}><X size={15} /></button>
          </header>
          <div className="syn-git-summary">
            <span><b>{files.length}</b> changed</span><span><b>{staged}</b> staged</span><span><b>{conflicts}</b> conflicts</span><span><b>{data?.remotes?.length || 0}</b> remote</span>
          </div>
          <div className="syn-commit-stream">
            <div className="syn-graph-rail">{commits.map((_: any, index: number) => <i key={index} />)}</div>
            <div>
              {commits.map((commit: any, index: number) => <article key={commit.hash || `${commit.message}-${index}`}>
                <span className="syn-commit-node">{index === 0 ? <CircleDot size={15} /> : <GitCommitHorizontal size={15} />}</span>
                <div><strong>{commit.subject || commit.message}</strong><small><code>{commit.shortHash || commit.hash}</code>{commit.author ? ` · ${commit.author}` : ''}{commit.date ? ` · ${relativeTime(commit.date)}` : ''}</small></div>
              </article>)}
              {!commits.length && <p className="syn-git-empty">{data ? 'No commit history found.' : 'Loading repository data…'}</p>}
            </div>
          </div>
          {diff && <section className="syn-inline-diff"><header><strong>{diff.title}</strong><button type="button" aria-label="Close diff" onClick={() => setDiff(null)}><X size={12} /></button></header><pre>{diff.text.slice(0, 6000)}</pre></section>}
          {pr && (
            <section className="syn-pr">
              <header><GitPullRequest size={14} /><strong>{pr.branch ? `${pr.branch} → ${pr.base}` : 'Pull request'}</strong></header>
              {pr.pr ? (
                <p>
                  <a href={pr.pr.url} onClick={(event) => { event.preventDefault(); void call?.('terminal:open-url', { url: pr.pr.url }); }}>
                    PR #{pr.pr.number || ''} · {pr.pr.title}
                  </a>
                  <small>{pr.pr.isDraft ? 'draft' : (pr.pr.state || '').toLowerCase()}</small>
                </p>
              ) : pr.available && pr.published ? (
                <div className="syn-pr-form">
                  <input aria-label="PR title" value={prTitle} maxLength={200} onChange={(event) => setPrTitle(event.target.value)} />
                  <label><input type="checkbox" checked={prDraft} onChange={(event) => setPrDraft(event.target.checked)} /> Draft</label>
                  <button type="button" disabled={prBusy || !prTitle.trim()} onClick={() => void createPr()}><GitPullRequest size={13} />{prBusy ? 'Opening…' : 'Open PR'}</button>
                </div>
              ) : (
                <p className="syn-git-empty">{pr.reason}</p>
              )}
              {prNotice && <small role="status">{prNotice}</small>}
              <small>Merging is in the main owner's PR process; ArkeLab does not push the branch by itself.</small>
            </section>
          )}
          <footer>
            <button type="button" disabled={!files.length || busy} onClick={() => void openDiff()}><Braces size={13} />{busy ? 'Loading…' : 'Open the first diff'}</button>
            {onOpenGit && <button type="button" className="syn-review" onClick={onOpenGit}><ExternalLink size={13} />Full Git workspace</button>}
          </footer>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
