const { githubRepo, request } = require('./github-team.cjs');

// Authorization is local, short lived and bound to both the signed app session
// and the exact GitHub repository. It is never written into shared membership.
class RepositoryAccess {
  constructor(remote, session, api = request, now = Date.now) {
    this.remote = remote; this.session = session; this.api = api; this.now = now;
    this.value = null; this.pending = null; this.error = null;
  }
  supported() { return !!githubRepo(this.remote()); }
  state() {
    const v = this.value;
    return v && v.session === this.session() && v.remote === this.remote() && v.expires > this.now()
      ? { provider: 'github', verified: true, login: v.login, admin: v.admin, push: v.push, repository: v.repository, checkedAt: v.checkedAt }
      : { provider: this.supported() ? 'github' : 'local', verified: false, admin: false, push: false, error: this.error };
  }
  async refresh({ force = false } = {}) {
    if (!this.supported()) return this.state();
    const session = this.session(), remote = this.remote();
    if (!session) throw Error('An ArkeLab session is required for GitHub permission');
    if (!force && this.state().verified) return this.state();
    if (this.pending) { await this.pending; if (!force && this.state().verified) return this.state(); }
    this.value = null;
    const repo = githubRepo(remote), prefix = '/repos/' + repo.owner + '/' + repo.repo;
    const task = (async () => {
      try {
        // Same credential snapshot for identity and permissions, even if GCM changes mid-request.
        const { credential, requestWithToken } = require('./github-team.cjs');
        let api = this.api;
        if (api === request) { const token = await credential(repo); api = route => requestWithToken(token, route); }
        const user = await api('/user'), repository = await api(prefix);
        if (!user?.login || !Number.isSafeInteger(user.id) || repository.full_name?.toLowerCase() !== (repo.owner + '/' + repo.repo).toLowerCase() || !repository.permissions || typeof repository.permissions.admin !== 'boolean')
          throw Error('Could not verify GitHub repository permission');
        if (this.session() !== session || this.remote() !== remote) throw Error('The session or repository changed during the permission query');
        const checkedAt = this.now();
        this.value = { session, remote, login: user.login, admin: repository.permissions.admin === true, push: repository.permissions.push === true, repository: repository.full_name, checkedAt, expires: checkedAt + 60000 };
        this.error = null;
        return this.state();
      } catch (e) { this.value = null; this.error = 'Could not verify GitHub permission; check the GitHub session and repository access'; throw Error(this.error); }
    })();
    this.pending = task;
    try { return await task; } finally { if (this.pending === task) this.pending = null; }
  }
  async requireAdmin() {
    const state = await this.refresh({ force: true });
    if (!state.verified || !state.admin) throw Error('GitHub repository admin permission is required for this operation');
    return state;
  }
}
module.exports = { RepositoryAccess };
