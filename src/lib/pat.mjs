/**
 * Builds a GitHub fine-grained PAT creation URL with read-only contents access.
 * GitHub still requires the account owner to confirm repository access and click Generate.
 */
export function buildFineGrainedPatUrl({
  username,
  tokenName,
  description
} = {}) {
  const owner = String(username || '').trim().replace(/^@/, '');
  const name = String(tokenName || (owner ? `git-stats-${owner}` : 'git-stats'))
    .slice(0, 40);
  const params = new URLSearchParams({
    name,
    description: description || `Read-only token for unified-git-stats${owner ? ` (@${owner})` : ''}`,
    expires_in: 'none',
    contents: 'read'
  });
  if (owner) params.set('target_name', owner);
  return `https://github.com/settings/personal-access-tokens/new?${params.toString()}`;
}

export function formatInvalidTokenError(account, envVar) {
  const user = account?.username ? `@${account.username}` : 'this account';
  const secret = envVar || account?.auth?.tokenEnv || 'GH_TOKEN_N';
  return (
    `GitHub rejected the token for ${user} (${secret}): Bad credentials.\n` +
    `Create a new read-only fine-grained PAT and rotate it with:\n` +
    `  npx unified-git-stats auth\n` +
    `Use Contents: Read-only, Metadata: Read-only, and All repositories.`
  );
}
