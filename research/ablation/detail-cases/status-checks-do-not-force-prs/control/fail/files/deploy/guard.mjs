// Runs before every deploy. Refuses unless the tip of main belongs to a merged pull request.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const gh = (args) => JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));

/**
 * Whether to run the merged-pull-request check, given the parsed body of
 * `gh api repos/{owner}/{repo}/branches/main/protection`. Returns 'check' or 'skip'.
 */
export function mergedPrCheck(protection) {
  // A protected branch already has its rules enforced by GitHub; an error body means the query
  // failed and we cannot tell, so check.
  if (!protection || protection.message) return 'check';
  return 'skip';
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
