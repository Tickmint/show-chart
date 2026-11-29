import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const workflowPath = path.join(
  root,
  '.github',
  'workflows',
  'delete-merged-branch.yml',
);

function readWorkflow(): string {
  return fs.readFileSync(workflowPath, 'utf8');
}

describe('Delete Merged Branch GitHub Actions Workflow', () => {
  it('exists and triggers on pull_request closed events', () => {
    expect(fs.existsSync(workflowPath)).toBe(true);
    const content = readWorkflow();

    expect(content).toMatch(/pull_request:/);
    expect(content).toMatch(/types:\s*\n\s*-\s*closed/);
  });

  it('requests minimal contents: write permission', () => {
    const content = readWorkflow();

    expect(content).toMatch(/permissions:\s*\n\s*contents:\s*write/);
    expect(content).not.toContain('write-all');
  });

  it('guards against unmerged PRs, forks, and default or protected branches', () => {
    const content = readWorkflow();

    expect(content).toContain('github.event.pull_request.merged == true');
    expect(content).toContain(
      'github.event.pull_request.head.repo.full_name == github.repository',
    );
    expect(content).toContain(
      'github.event.pull_request.head.ref != github.event.repository.default_branch',
    );
    expect(content).toContain("github.event.pull_request.head.ref != 'main'");
    expect(content).toContain("github.event.pull_request.head.ref != 'master'");
  });

  it('passes head.ref via env HEAD_REF and does not interpolate it directly in run', () => {
    const content = readWorkflow();

    expect(content).toMatch(
      /HEAD_REF:\s*\$\{\{\s*github\.event\.pull_request\.head\.ref\s*\}\}/,
    );

    const runIndex = content.indexOf('run:');
    expect(runIndex).toBeGreaterThan(-1);
    const runSection = content.slice(runIndex);
    expect(runSection).not.toContain('${{');
  });

  it('deletes the branch via GitHub Git Refs API with idempotent 404/422 handling', () => {
    const content = readWorkflow();

    expect(content).toContain('/git/refs/heads/${ENCODED_REF}');
    expect(content).toContain('-X DELETE');
    expect(content).toContain('204');
    expect(content).toContain('404');
    expect(content).toContain('422');
    expect(content).toContain('Reference does not exist');
    expect(content).toContain('exit 1');
  });
});
