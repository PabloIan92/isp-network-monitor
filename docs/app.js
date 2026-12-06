import { auditRouterOS, formatMarkdownReport, SAMPLES } from './mikrotik-engine.js';

const rscInput = document.getElementById('rscInput');
const fileInput = document.getElementById('fileInput');
const dropzone = document.getElementById('dropzone');
const scoreValue = document.getElementById('scoreValue');
const gradeBadge = document.getElementById('gradeBadge');
const fileLabel = document.getElementById('fileLabel');
const statCrit = document.getElementById('statCrit');
const statHigh = document.getElementById('statHigh');
const statMed = document.getElementById('statMed');
const statRules = document.getElementById('statRules');
const findingsList = document.getElementById('findingsList');
const fixOutput = document.getElementById('fixOutput');
const toast = document.getElementById('toast');

let currentFilename = 'leaky-wisp-tower.rsc';
let lastResult = null;

function showToast(msg) {
  toast.textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.add('hidden'), 2400);
}

function render(result) {
  lastResult = result;
  scoreValue.textContent = String(result.score);
  gradeBadge.textContent = `Grade ${result.grade}`;
  gradeBadge.className = `grade-badge grade-${result.grade.replace('+', 'plus')}`;
  fileLabel.textContent = result.filename;
  statCrit.textContent = String(result.stats.critical);
  statHigh.textContent = String(result.stats.high);
  statMed.textContent = String(result.stats.medium);
  statRules.textContent = String(result.stats.firewallRules);
  fixOutput.textContent = result.combinedFixRsc;

  findingsList.textContent = '';
  if (result.findings.length === 0) {
    const ok = document.createElement('div');
    ok.className = 'finding-card sev-PASS';
    const title = document.createElement('strong');
    title.textContent = 'PASS — All 10 RouterOS security & WISP reliability checks passed.';
    const desc = document.createElement('p');
    desc.textContent = 'No exposed management services, open DNS resolvers, weak SNMP communities, or cleartext secrets detected.';
    ok.append(title, desc);
    findingsList.appendChild(ok);
    return;
  }

  for (const f of result.findings) {
    const card = document.createElement('article');
    card.className = `finding-card sev-${f.severity}`;

    const head = document.createElement('div');
    head.className = 'finding-head';
    const badge = document.createElement('span');
    badge.className = `sev-badge sev-${f.severity}`;
    badge.textContent = `${f.severity} · ${f.ruleId}`;
    const loc = document.createElement('span');
    loc.className = 'muted';
    loc.textContent = `${f.section} · line ${f.line}`;
    head.append(badge, loc);

    const h3 = document.createElement('h4');
    h3.textContent = f.title;

    const code = document.createElement('code');
    code.className = 'excerpt';
    code.textContent = f.excerpt;

    const p = document.createElement('p');
    p.textContent = f.explanation;

    card.append(head, h3, code, p);
    findingsList.appendChild(card);
  }
}

function runAudit() {
  render(auditRouterOS(rscInput.value, currentFilename));
}

document.querySelectorAll('[data-sample]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.getAttribute('data-sample');
    if (!SAMPLES[key]) return;
    currentFilename = `${key}.rsc`;
    rscInput.value = SAMPLES[key];
    runAudit();
  });
});

document.getElementById('btnAudit').addEventListener('click', runAudit);
document.getElementById('btnClear').addEventListener('click', () => {
  rscInput.value = '';
  currentFilename = 'custom.rsc';
  runAudit();
});

document.getElementById('btnCopyFix').addEventListener('click', async () => {
  if (!lastResult) return;
  try {
    await navigator.clipboard.writeText(lastResult.combinedFixRsc);
    showToast('Hardening .rsc script copied');
  } catch {
    showToast('Select and copy from the patch panel');
  }
});

document.getElementById('btnCopyMd').addEventListener('click', async () => {
  if (!lastResult) return;
  try {
    await navigator.clipboard.writeText(formatMarkdownReport(lastResult));
    showToast('Markdown audit report copied');
  } catch {
    showToast('Clipboard unavailable');
  }
});

fileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  currentFilename = file.name;
  rscInput.value = await file.text();
  runAudit();
});

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', async (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  currentFilename = file.name;
  rscInput.value = await file.text();
  runAudit();
});

rscInput.addEventListener('input', () => {
  clearTimeout(rscInput._t);
  rscInput._t = setTimeout(runAudit, 180);
});

// Boot with realistic leaky WISP tower sample
rscInput.value = SAMPLES.leakyWispTower;
runAudit();
