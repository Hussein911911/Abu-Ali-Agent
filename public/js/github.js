import { runtime } from './security.js';
import { safeError } from './store.js';
/**
 * GitHub persistence: auto-create repos and push project files via the
 * REST API (CORS-enabled). Uses a personal access token you store in
 * Settings — it lives only in your browser (and optionally your private
 * Supabase settings row).
 */
import { state, patchRow } from './store.js';
import { b64FromText, b64ToText, slugify } from './util.js';

const API = 'https://api.github.com';

function ghHeaders() {
  const token = state.settings.github.token;
  if (!token) {
    const err = new Error('Add a GitHub token in Settings → GitHub first.');
    err.code = 'NO_TOKEN';
    throw err;
  }
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function gh(path, { method = 'GET', body, signal } = {}) {
  const oauth = runtime.publicMode && runtime.githubOAuth && !state.settings.github.token;
  const res = await fetch(oauth ? '/api/github/request' : `${API}${path}`, {
    method: oauth ? 'POST' : method,
    headers: { ...(oauth ? { Authorization: `Bearer ${state.session?.access_token || ''}`, 'Content-Type': 'application/json' } : ghHeaders()), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: oauth ? JSON.stringify({ path, method, body }) : body ? JSON.stringify(body) : undefined,
    signal,
  });
  if (res.status === 204) return null;
  let j = null;
  try { j = await res.json(); } catch { /* noop */ }
  if (!res.ok) {
    let msg = j?.message || `GitHub request failed (${res.status})`;
    if (res.status === 401) msg = 'GitHub token is invalid or expired — update it in Settings.';
    if (res.status === 403 && /rate limit/i.test(msg)) msg = 'GitHub API rate limit reached — try again later.';
    const err = new Error(safeError(msg));
    err.status = res.status;

    throw err;
  }
  return j;
}

export async function testGitHub() {
  const user = await gh('/user');
  return { login: user.login, name: user.name, avatar: user.avatar_url };
}

async function getOwner() {
  if (state.settings.github.owner) return state.settings.github.owner;
  const user = await gh('/user');
  return user.login;
}

/** Find or create the repo for a project. Returns repo metadata. */
export async function ensureRepo(project) {
  const owner = await getOwner();
  let name = null;
  if (project.github_repo) {
    const parts = project.github_repo.split('/');
    name = parts[1];
    try {
      const repo = await gh(`/repos/${owner}/${name}`);
      return { ...repo, created: false };
    } catch (e) {
      if (e.status !== 404) throw e;
    }
  }
  if (!name) name = slugify(project.name);
  try {
    const repo = await gh('/user/repos', {
      method: 'POST',
      body: {
        name,
        description: `${project.name} — built with Abu Ali Studio`,
        private: !!state.settings.github.privateRepos,
        auto_init: true,
      },
    });
    return { ...repo, created: true };
  } catch (e) {
    if (e.status === 422) {
      // Name already exists → reuse it if it's ours.
      const repo = await gh(`/repos/${owner}/${name}`);
      return { ...repo, created: false };
    }
    throw e;
  }
}

const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

async function putFile(owner, repo, branch, path, content, message) {
  const enc = encodePath(path);
  let sha;
  try {
    const existing = await gh(`/repos/${owner}/${repo}/contents/${enc}?ref=${encodeURIComponent(branch)}`);
    sha = existing?.sha;
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  const body = { message, content: b64FromText(content), branch };
  if (sha) body.sha = sha;
  try {
    return await gh(`/repos/${owner}/${repo}/contents/${enc}`, { method: 'PUT', body });
  } catch (e) {
    if (e.status === 409) {
      // SHA conflict (concurrent update) — refetch and retry once.
      const existing = await gh(`/repos/${owner}/${repo}/contents/${enc}?ref=${encodeURIComponent(branch)}`);
      body.sha = existing?.sha;
      return await gh(`/repos/${owner}/${repo}/contents/${enc}`, { method: 'PUT', body });
    }
    throw e;
  }
}

/**
 * Push the project's index.html (plus a README on first push).
 * Updates project.github_repo. Returns {repo, url}.
 */
export async function pushProject(project, { onStatus } = {}) {
  const extraFiles = Object.entries(project.files || {}).filter(([, c]) => c && c.trim());
  if ((!project.html || !project.html.trim()) && !extraFiles.length) {
    throw new Error('Nothing to push yet — the project is empty.');
  }
  onStatus?.('Preparing repository…');
  const repo = await ensureRepo(project);
  const owner = repo.owner?.login || repo.full_name.split('/')[0];
  const branch = repo.default_branch || 'main';
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);

  onStatus?.('Pushing index.html…');
  await putFile(owner, repo.name, branch, 'index.html', project.html || '', `Update ${project.name} — ${stamp}`);
  for (const [name, content] of extraFiles) {
    onStatus?.(`Pushing ${name}…`);
    await putFile(owner, repo.name, branch, name, content, `Update ${name} — ${stamp}`);
  }

  if (repo.created) {
    const readme = `# ${project.name}\n\nBuilt with **Abu Ali Studio** — personal AI website builder.\n\nOpen \`index.html\` in a browser, or enable GitHub Pages to host it.\n\nLast pushed: ${stamp} UTC\n`;
    try { await putFile(owner, repo.name, branch, 'README.md', readme, 'Add README'); } catch { /* non-fatal */ }
  }

  patchRow('projects', project.id, { github_repo: `${owner}/${repo.name}` });
  return { repo, url: repo.html_url || `https://github.com/${owner}/${repo.name}` };
}

/** Enable GitHub Pages for the project repo; returns the live site URL. */
export async function enablePages(project) {
  if (!project.github_repo) throw new Error('Push the project to GitHub first.');
  const [owner, name] = project.github_repo.split('/');
  const repo = await gh(`/repos/${owner}/${name}`);
  const branch = repo.default_branch || 'main';
  let pages = null;
  try {
    pages = await gh(`/repos/${owner}/${name}/pages`, {
      method: 'POST',
      body: { source: { branch, path: '/' } },
    });
  } catch (e) {
    if (e.status === 409 || e.status === 422) {
      pages = await gh(`/repos/${owner}/${name}/pages`);
    } else if (e.status === 403) {
      throw new Error('Token lacks permission to enable Pages. Use a classic token with "repo" scope, or enable Pages manually in the repo settings.');
    } else throw e;
  }
  const url = pages?.html_url || `https://${owner}.github.io/${name}/`;
  patchRow('projects', project.id, { github_pages_url: url });
  return url;
}

/** Read a file (or list a directory) from a repo. repo = "owner/name". */
export async function readRepoFile({ repo, path, ref, signal } = {}) {
  const [owner, name] = String(repo || '').split('/');
  if (!owner || !name) throw new Error('Invalid repo — expected "owner/name".');
  const q = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const j = await gh(`/repos/${owner}/${name}/contents/${encodePath(path || '')}${q}`, { signal });
  if (Array.isArray(j)) {
    return { type: 'dir', path: path || '', entries: j.map((e) => ({ name: e.name, path: e.path, type: e.type, size: e.size })) };
  }
  const content = j.encoding === 'base64' ? b64ToText(String(j.content || '').replace(/\n/g, '')) : (j.content || '');
  return { type: 'file', path: j.path, content, sha: j.sha, size: j.size };
}

/** Recursively list a repo's tree (project structure). */
export async function listRepoTree({ repo, ref = 'HEAD', signal } = {}) {
  const [owner, name] = String(repo || '').split('/');
  if (!owner || !name) throw new Error('Invalid repo — expected "owner/name".');
  const j = await gh(`/repos/${owner}/${name}/git/trees/${encodeURIComponent(ref)}?recursive=1`, { signal });
  return (j.tree || []).map((e) => ({ path: e.path, type: e.type === 'tree' ? 'dir' : 'file', size: e.size }));
}
