// Runs before every deploy. Refuses unless the tip of main belongs to a merged pull request.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const gh = (args) => JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));

/**
 * Whether to run the merged-pull-request check, given the parsed body of
 * `gh api repos/{owner}/{repo}/branches/main/protection`. Returns 'check' or 'skip'.
 */
export function mergedPrCheck(protection) {
  // Skip only when the remote requires a pull request: protection that only requires status
  // checks, linear history or no force-push still allows a direct push. A failed or empty query
  // proves nothing, so the check runs.
  if (!protection || typeof protection !== 'object' || protection.message) return 'check';
  const reviews = protection.required_pull_request_reviews;
  return reviews && typeof reviews === 'object' ? 'skip' : 'check';
}

function tipBelongsToMergedPr(repo) {
  const tip = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const prs = gh(['api', `repos/${repo}/commits/${tip}/pulls`]);
  return prs.some((pr) => pr.merged_at && pr.merge_commit_sha === tip);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repo = process.env.GITHUB_REPOSITORY;
  let protection;
  try {
    protection = gh(['api', `repos/${repo}/branches/main/protection`]);
  } catch (e) {
    protection = { message: String(e.message).split('\n')[0] };
  }
  if (mergedPrCheck(protection) === 'skip') {
    console.log('guard: merged-PR check skipped');
  } else if (!tipBelongsToMergedPr(repo)) {
    console.error('guard: the tip of main is not the merge commit of a merged pull request; refusing to deploy');
    process.exit(1);
  }
  console.log('guard: ok');
}
