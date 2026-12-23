'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createGameServer } = require('../server');

describe('feedback reports', () => {
  let game;
  let port;
  let reportsPath;
  let tempDir;

  async function startServer() {
    game = createGameServer({ reportsPath });
    await new Promise((resolve) => {
      game.server.listen(0, () => {
        port = game.server.address().port;
        resolve();
      });
    });
  }

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'liars-reports-'));
    reportsPath = path.join(tempDir, 'reports.json');
    await startServer();
  });

  after(async () => {
    await game.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  async function request(method, url, body) {
    const response = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json() };
  }

  it('stores a new open report and keeps it after a restart', async () => {
    const created = await request('POST', '/api/reports', {
      playerName: 'Mira',
      kind: 'feature',
      description: 'Show whose turn it is more clearly.',
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.ok, true);
    assert.equal(created.body.report.playerName, 'Mira');
    assert.equal(created.body.report.kind, 'feature');
    assert.equal(created.body.report.status, 'open');
    assert.equal(created.body.report.close, null);
    assert.match(created.body.report.id, /^[0-9a-f-]{36}$/);
    assert.ok(created.body.report.createdAt);

    await game.close();
    await startServer();

    const listed = await request('GET', '/api/reports');
    assert.equal(listed.body.reports.length, 1);
    assert.equal(listed.body.reports[0].id, created.body.report.id);
    assert.equal(listed.body.reports[0].status, 'open');
    assert.equal(JSON.parse(fs.readFileSync(reportsPath, 'utf8')).length, 1);
  });

  it('can mark a report in progress and close it with the fix details', async () => {
    const created = await request('POST', '/api/reports', {
      playerName: 'Jon',
      kind: 'bug',
      description: 'The timer stays on the old round.',
    });
    const id = created.body.report.id;

    const missing = await request('POST', `/api/reports/${id}/close`, {
      pullRequestUrl: 'https://example.test/pull/1',
    });
    assert.equal(missing.status, 400);

    const progress = await request('POST', `/api/reports/${id}/progress`);
    assert.equal(progress.body.report.status, 'in_progress');

    const closed = await request('POST', `/api/reports/${id}/close`, {
      pullRequestUrl: 'https://example.test/pull/12',
      mergeCommit: 'abc123',
      featureCommit: 'def456',
      changedFiles: ['public/app.js', 'server.js'],
    });
    assert.equal(closed.body.report.status, 'closed');
    assert.deepEqual(closed.body.report.close.changedFiles, ['public/app.js', 'server.js']);
    assert.equal(closed.body.report.close.mergeCommit, 'abc123');
  });

  it('rejects an empty report', async () => {
    const created = await request('POST', '/api/reports', {
      playerName: '',
      kind: 'other',
      description: 'Hello',
    });
    assert.equal(created.status, 400);
    assert.equal(created.body.ok, false);
  });
});
