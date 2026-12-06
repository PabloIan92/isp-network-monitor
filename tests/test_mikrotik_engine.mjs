import test from 'node:test';
import assert from 'node:assert/strict';
import { auditRouterOS, formatMarkdownReport, SAMPLES } from '../docs/mikrotik-engine.js';

test('hardenedCore scores 100 / A+ with zero false positives', () => {
  const res = auditRouterOS(SAMPLES.hardenedCore, 'hardened.rsc');
  assert.equal(res.score, 100);
  assert.equal(res.grade, 'A+');
  assert.equal(res.findings.length, 0);
});

test('leakyWispTower detects open DNS, Winbox, SNMP, L2, and masks password', () => {
  const res = auditRouterOS(SAMPLES.leakyWispTower, 'tower.rsc');
  const ids = new Set(res.findings.map((f) => f.ruleId));
  for (const req of ['ROS-001', 'ROS-002', 'ROS-003', 'ROS-004', 'ROS-007', 'ROS-009']) {
    assert.ok(ids.has(req), `expected ${req}`);
  }
  const sec = res.findings.find((f) => f.ruleId === 'ROS-009');
  assert.ok(!sec.excerpt.includes('SuperSecretTowerPass99'), 'password must be redacted');
  assert.ok(sec.excerpt.includes('***REDACTED***'));
});

test('cpeDefault detects plain API and open proxies', () => {
  const res = auditRouterOS(SAMPLES.cpeDefault, 'cpe.rsc');
  const ids = new Set(res.findings.map((f) => f.ruleId));
  assert.ok(ids.has('ROS-005'));
  assert.ok(ids.has('ROS-006'));
  assert.ok(res.score < 30);
});

test('empty input does not crash and markdown formatter includes score', () => {
  const empty = auditRouterOS('');
  assert.equal(empty.score, 0);
  const md = formatMarkdownReport(auditRouterOS(SAMPLES.cpeDefault, 'cpe.rsc'));
  assert.match(md, /MikroTik RouterOS Security/);
  assert.match(md, /ROS-005/);
});
