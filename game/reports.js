'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KINDS = new Set(['bug', 'feature', 'other']);
const NAME_MAX = 40;
const DESCRIPTION_MAX = 500;

function fail(error) {
  return { ok: false, error };
}

function cleanText(value, max) {
  const text = String(value == null ? '' : value).trim();
  if (!text) {
    return null;
  }
  if (text.length > max) {
    return null;
  }
  return text;
}

function normalizeKind(value) {
  const kind = String(value || '')
    .trim()
    .toLowerCase();
  if (kind === 'feature idea') {
    return 'feature';
  }
  return KINDS.has(kind) ? kind : null;
}

function createReportStore(filePath) {
  const reportsPath = filePath;

  function readAll() {
    if (!fs.existsSync(reportsPath)) {
      return [];
    }
    const raw = fs.readFileSync(reportsPath, 'utf8');
    if (!raw.trim()) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error('Reports file must contain a list');
    }
    return parsed;
  }

  function writeAll(reports) {
    fs.mkdirSync(path.dirname(reportsPath), { recursive: true });
    const tempPath = `${reportsPath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, `${JSON.stringify(reports, null, 2)}\n`);
    fs.renameSync(tempPath, reportsPath);
  }

  function list() {
    return readAll();
  }

  function create(input) {
    const playerName = cleanText(input && input.playerName, NAME_MAX);
    const kind = normalizeKind(input && input.kind);
    const description = cleanText(input && input.description, DESCRIPTION_MAX);
    if (!playerName) {
      return fail('Enter a player name.');
    }
    if (!kind) {
      return fail('Choose bug, feature idea, or other.');
    }
    if (!description) {
      return fail('Enter a short description.');
    }
    const now = new Date().toISOString();
    const report = {
      id: crypto.randomUUID(),
      playerName,
      kind,
      description,
      status: 'open',
      createdAt: now,
      updatedAt: now,
      close: null,
    };
    const reports = readAll();
    reports.push(report);
    writeAll(reports);
    return { ok: true, report };
  }

  function update(id, mutate) {
    const reports = readAll();
    const index = reports.findIndex((report) => report.id === id);
    if (index < 0) {
      return fail('No report found with that id.');
    }
    const result = mutate(reports[index]);
    if (!result.ok) {
      return result;
    }
    reports[index] = result.report;
    writeAll(reports);
    return result;
  }

  function markInProgress(id) {
    return update(id, (report) => {
      if (report.status === 'closed') {
        return fail('That report is already closed.');
      }
      if (report.status === 'in_progress') {
        return { ok: true, report };
      }
      return {
        ok: true,
        report: {
          ...report,
          status: 'in_progress',
          updatedAt: new Date().toISOString(),
        },
      };
    });
  }

  function close(id, input) {
    const pullRequestUrl = cleanText(input && input.pullRequestUrl, 300);
    const mergeCommit = cleanText(input && input.mergeCommit, 80);
    const featureCommit = cleanText(input && input.featureCommit, 80);
    const changedFiles = Array.isArray(input && input.changedFiles)
      ? input.changedFiles.map((file) => String(file).trim()).filter(Boolean)
      : String((input && input.changedFiles) || '')
          .split(/[\n,]/)
          .map((file) => file.trim())
          .filter(Boolean);
    if (!pullRequestUrl || !mergeCommit || !featureCommit || changedFiles.length === 0) {
      return fail('Closing a report needs the pull request link, merge commit, feature commit, and changed files.');
    }
    return update(id, (report) => {
      if (report.status === 'closed') {
        return fail('That report is already closed.');
      }
      return {
        ok: true,
        report: {
          ...report,
          status: 'closed',
          updatedAt: new Date().toISOString(),
          close: {
            pullRequestUrl,
            mergeCommit,
            featureCommit,
            changedFiles,
          },
        },
      };
    });
  }

  return { list, create, markInProgress, close, reportsPath };
}

module.exports = {
  createReportStore,
  KINDS,
};
