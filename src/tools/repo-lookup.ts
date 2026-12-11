import { isApiError } from '#vendor/api-client';
import {
  InstallationRequiredDetailsSchema,
  PAGE_LIMIT_MAX,
  parseRepoUrl,
  repositoryHtmlUrl,
  type RepoProvider,
  type Repository,
} from '#vendor/shared';
import { z } from 'zod';

import { ToolInputError } from '../errors.js';
import { sanitizeLine } from '../format.js';

import type { VetkitApi } from './context.js';

const REPO_SCAN_MAX_PAGES = 50;

/** Input schema for tools that act on an already connected repository (never auto-connects). */
export const ConnectedRepoRef = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .describe(
    'Connected repository: vetkit repository id (UUID), "owner/name", or a GitHub/Bitbucket/GitLab URL',
  );

/** Resolves a repository id, "owner/name" or URL to the id of a connected repository, or fails with guidance. */
export async function resolveRepoId(
  api: Pick<VetkitApi, 'listRepos'>,
  orgId: string,
  repo: string,
  signal?: AbortSignal,
): Promise<string> {
  if (z.uuid().safeParse(repo).success) return repo;
  const parsed = parseRepoUrl(repo);
  if (!parsed) {
    throw new ToolInputError(
      `"${repo}" is not a repository id, "owner/name" or a GitHub/Bitbucket Cloud/GitLab.com URL. Use vetkit_list_repos to see connected repositories.`,
    );
  }
  const hit = await findRepoByFullName(api, orgId, parsed.fullName, parsed.provider, signal);
  if (!hit) {
    throw new ToolInputError(
      `"${sanitizeLine(parsed.fullName)}" is not connected to this organization. Connect it with vetkit_connect_repo first.`,
    );
  }
  return hit.id;
}

export interface InstallRequiredInfo {
  installUrl: string | null;
  owner: string | null;
  /** The organization already has this repository connected (without the App, or under its new name). */
  repositoryId: string | null;
}

export const installRequired = (err: unknown): InstallRequiredInfo | null => {
  if (!isApiError(err, 'INSTALLATION_REQUIRED')) return null;
  const d = InstallationRequiredDetailsSchema.safeParse(err.problem.details);
  return d.success
    ? { installUrl: d.data.installUrl, owner: d.data.owner, repositoryId: d.data.repositoryId ?? null }
    : { installUrl: null, owner: null, repositoryId: null };
};
export const installText = (
  appUrl: string,
  target: string,
  info: { installUrl: string | null; owner: string | null },
): string =>
  [
    `vetkit cannot read ${sanitizeLine(target)} without access: it is private, does not exist, or the name is wrong. Public GitHub repositories connect without the vetkit GitHub App, so check the name first.`,
    `For a private repository, ${
      info.installUrl
        ? `ask the user to install the vetkit GitHub App on ${info.owner ? `"${sanitizeLine(info.owner)}"` : "the repository's owner"} with access to the repository: ${sanitizeLine(info.installUrl)}`
        : `ask the user to install the vetkit GitHub App from ${appUrl}/repos`
    }, then call this tool again.`,
    'Alternatively, connect it with vetkit_connect_repo and a GitHub accessToken that can read its code (fine-grained token with Contents read-only).',
  ].join('\n');

/**
 * After the GitHub App path refused a repository with INSTALLATION_REQUIRED, connects it without the App the
 * way the web "connect repository" form does: with `access: 'manual'` and no token, the server verifies the
 * repository on GitHub anonymously and connects it only if it is public (an installation that covers it still
 * wins). Returns null when the repository is private or does not exist, so the caller shows the install link.
 */
export async function connectPublicGithubRepo(
  api: Pick<VetkitApi, 'connectRepo'>,
  orgId: string,
  fullName: string,
): Promise<Repository | null> {
  try {
    return await api.connectRepo(orgId, { url: repositoryHtmlUrl('GITHUB', fullName), access: 'manual' });
  } catch (err) {
    if (isApiError(err, 'REPO_ACCESS_TOKEN_REQUIRED') || isApiError(err, 'INSTALLATION_REQUIRED'))
      return null;
    throw err;
  }
}

export async function findRepoByFullName(
  api: Pick<VetkitApi, 'listRepos'>,
  orgId: string,
  fullName: string,
  provider: RepoProvider,
  signal?: AbortSignal,
): Promise<Repository | null> {
  const wanted = fullName.toLowerCase();
  let cursor: string | undefined;
  for (let i = 0; i < REPO_SCAN_MAX_PAGES; i++) {
    const page = await api.listRepos(orgId, { limit: PAGE_LIMIT_MAX, ...(cursor ? { cursor } : {}) }, signal);
    const hit = page.items.find((r) => r.provider === provider && r.fullName.toLowerCase() === wanted);
    if (hit) return hit;
    if (!page.nextCursor) return null;
    cursor = page.nextCursor;
  }
  return null;
}
