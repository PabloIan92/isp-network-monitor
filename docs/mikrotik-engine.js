// mikrotik-engine.js
// Zero-dependency ES module auditing MikroTik RouterOS (.rsc) exports 100% locally.
// Runs identically in browsers (strict CSP connect-src 'none') and Node.js v20+.

export const RULES = Object.freeze([
  { id: 'ROS-001', severity: 'CRITICAL', deduction: 22, title: 'Open DNS resolver exposed to WAN (DDoS amplification)', description: 'allow-remote-requests=yes without a WAN UDP/TCP 53 drop rule turns the router into a DNS amplification reflector.' },
  { id: 'ROS-002', severity: 'CRITICAL', deduction: 20, title: 'Insecure or unrestricted management services', description: 'Telnet/FTP/HTTP enabled or Winbox/SSH exposed without management address= ACL.' },
  { id: 'ROS-003', severity: 'CRITICAL', deduction: 20, title: 'Missing default WAN input drop firewall rule', description: 'Firewall lacks a default chain=input action=drop rule protecting the router control plane.' },
  { id: 'ROS-004', severity: 'HIGH', deduction: 14, title: 'Weak or unrestricted SNMP community', description: 'SNMP uses default public/private community or lacks management addresses= ACL.' },
  { id: 'ROS-005', severity: 'HIGH', deduction: 15, title: 'Open Web Proxy, SOCKS Proxy, or unauthenticated BTest server', description: 'Exposed proxy/BTest services allow unauthorized relay abuse and bandwidth exhaustion.' },
  { id: 'ROS-006', severity: 'HIGH', deduction: 12, title: 'Plaintext RouterOS API (8728) exposed', description: 'Unencrypted API transmits credentials in cleartext; migrate to api-ssl (8729) with address= ACL.' },
  { id: 'ROS-007', severity: 'HIGH', deduction: 12, title: 'Neighbor Discovery or MAC Server exposed on all interfaces', description: 'MNDP/CDP/LLDP or MAC-Winbox/MAC-Telnet on all interfaces leaks topology and allows L2 access.' },
  { id: 'ROS-008', severity: 'MEDIUM', deduction: 8, title: 'Missing invalid-state drop or FastTrack rule', description: 'Dropping connection-state=invalid and enabling fasttrack-connection protects CPU and throughput.' },
  { id: 'ROS-009', severity: 'CRITICAL', deduction: 18, title: 'Cleartext secrets or passwords found in .rsc export', description: 'Export contains plaintext passwords/preshared keys; use export hide-sensitive before sharing.' },
  { id: 'ROS-010', severity: 'MEDIUM', deduction: 6, title: 'Missing WISP operational reliability baseline (NTP / Watchdog / Syslog)', description: 'Production towers require synchronized NTP, watchdog recovery, and remote syslog.' }
]);

function gradeFor(score) {
  if (score >= 95) return 'A+';
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 35) return 'D';
  return 'F';
}

function parseStatements(rscText) {
  const rawLines = String(rscText ?? '').replace(/\r\n/g, '\n').split('\n');
  const statements = [];
  let currentSection = '/';
  let buf = '';
  let startLine = 1;

  const flush = () => {
    const trimmed = buf.trim();
    if (!trimmed) {
      buf = '';
      return;
    }
    if (trimmed.startsWith('/')) {
      const firstSpace = trimmed.search(/\s+(set|add|remove|enable|disable|print)\b/);
      if (firstSpace > 0) {
        currentSection = trimmed.slice(0, firstSpace).trim();
        statements.push({ line: startLine, section: currentSection, text: trimmed.slice(firstSpace).trim(), full: trimmed });
      } else {
        currentSection = trimmed.split(/\s+#/)[0].trim();
        statements.push({ line: startLine, section: currentSection, text: '', full: trimmed, isHeader: true });
      }
    } else {
      statements.push({ line: startLine, section: currentSection, text: trimmed, full: `${currentSection} ${trimmed}` });
    }
    buf = '';
  };

  for (let i = 0; i < rawLines.length; i++) {
    const lineNo = i + 1;
    const raw = rawLines[i];
    const trimmed = raw.trim();
    if (!buf && (!trimmed || trimmed.startsWith('#'))) continue;
    if (!buf) startLine = lineNo;
    if (trimmed.endsWith('\\')) {
      buf += (buf ? ' ' : '') + trimmed.slice(0, -1).trim();
    } else {
      buf += (buf ? ' ' : '') + trimmed;
      flush();
    }
  }
  flush();
  return statements;
}

function maskSecrets(line) {
  return String(line).replace(
    /\b(password|preshared-key|secret|wpa2-pre-shared-key|passphrase|key|community)\s*=\s*("[^"]*"|[^\s]+)/gi,
    (_, k) => `${k}=***REDACTED***`
  );
}

export function auditRouterOS(rscText, filename = 'router.rsc') {
  const raw = String(rscText ?? '');
  if (!raw.trim()) {
    return {
      filename,
      score: 0,
      grade: 'F',
      stats: { sectionsFound: 0, firewallRules: 0, servicesChecked: 0, critical: 0, high: 0, medium: 0, totalFindings: 0 },
      findings: [],
      combinedFixRsc: '# Paste a MikroTik RouterOS .rsc export to generate a hardening script.\n',
      limitations: ['Static .rsc inspection does not query live BGP sessions, hardware CPU, or RouterOS CVE patch levels.']
    };
  }

  const statements = parseStatements(raw);
  const sections = new Set(statements.map((s) => s.section));
  const findings = [];
  const fixes = [
    '# ==========================================================',
    `# MikroTik RouterOS Hardening Patch — generated for ${filename}`,
    '# TIP: Press Ctrl+X in terminal to enter SAFE MODE before applying!',
    '# Replace 10.10.0.0/24 with your real NOC management subnet.',
    '# ==========================================================',
    ''
  ];

  const addFinding = (ruleId, line, section, excerpt, explanation, fixRsc) => {
    const rule = RULES.find((r) => r.id === ruleId);
    findings.push({
      id: `${ruleId}-${findings.length + 1}`,
      ruleId,
      severity: rule.severity,
      title: rule.title,
      line,
      section,
      excerpt: excerpt.slice(0, 140),
      explanation,
      fixRsc
    });
    if (fixRsc) fixes.push(`# [${ruleId}] ${rule.title}`, fixRsc, '');
  };

  const fwFilter = statements.filter((s) => s.section === '/ip firewall filter' && !s.isHeader);
  const ipServices = statements.filter((s) => s.section === '/ip service' && !s.isHeader);
  const dnsStmts = statements.filter((s) => s.section === '/ip dns' && !s.isHeader);
  const snmpStmts = statements.filter((s) => (s.section === '/snmp' || s.section === '/snmp community') && !s.isHeader);

  // ROS-001: Open DNS resolver
  const openDns = dnsStmts.find((s) => /allow-remote-requests\s*=\s*yes/i.test(s.text));
  const hasWanDnsDrop = fwFilter.some(
    (s) =>
      /chain\s*=\s*input/i.test(s.text) &&
      /action\s*=\s*drop/i.test(s.text) &&
      (/(dst-port\s*=\s*[^;\s]*53|in-interface-list\s*=\s*!?LAN|in-interface-list\s*=\s*WAN)/i.test(s.text)) &&
      !/connection-state\s*=\s*invalid/i.test(s.text) &&
      !/disabled\s*=\s*yes/i.test(s.text)
  );
  if (openDns && !hasWanDnsDrop) {
    addFinding(
      'ROS-001',
      openDns.line,
      '/ip dns',
      openDns.text,
      'Remote DNS requests are enabled without a WAN input drop policy, exposing UDP/53 to DNS amplification DDoS attacks.',
      '/ip firewall filter add chain=input protocol=udp dst-port=53 in-interface-list=WAN action=drop comment="Drop WAN DNS"\n/ip firewall filter add chain=input protocol=tcp dst-port=53 in-interface-list=WAN action=drop comment="Drop WAN DNS TCP"'
    );
  }

  // ROS-002 & ROS-006: Management Services
  const insecureSvcs = [];
  let plainApiStmt = null;
  for (const s of ipServices) {
    const isDisabled = /disabled\s*=\s*yes/i.test(s.text);
    const hasAddressAcl = /\baddress\s*=\s*[^\s]+/i.test(s.text) && !/\baddress\s*=\s*0\.0\.0\.0\/0/i.test(s.text);
    if (!isDisabled && /\b(telnet|ftp|www)\b/i.test(s.text) && !/\bwww-ssl\b/i.test(s.text)) {
      insecureSvcs.push(s);
    }
    if (!isDisabled && /\b(winbox|ssh)\b/i.test(s.text) && !hasAddressAcl) {
      insecureSvcs.push(s);
    }
    if (!isDisabled && /\bapi\b/i.test(s.text) && !/\bapi-ssl\b/i.test(s.text)) {
      plainApiStmt = s;
    }
  }
  if (insecureSvcs.length > 0) {
    addFinding(
      'ROS-002',
      insecureSvcs[0].line,
      '/ip service',
      insecureSvcs.map((s) => s.text).join(' | '),
      'Legacy cleartext services (telnet/ftp/http) are active or Winbox/SSH lack management subnet address= ACLs.',
      '/ip service set telnet disabled=yes\n/ip service set ftp disabled=yes\n/ip service set www disabled=yes\n/ip service set winbox address=10.10.0.0/24\n/ip service set ssh address=10.10.0.0/24'
    );
  }
  if (plainApiStmt) {
    addFinding(
      'ROS-006',
      plainApiStmt.line,
      '/ip service',
      plainApiStmt.text,
      'Plaintext RouterOS API (port 8728) is enabled. Use api-ssl (8729) restricted to your NOC management CIDR.',
      '/ip service set api disabled=yes\n/ip service set api-ssl disabled=no address=10.10.0.0/24'
    );
  }

  // ROS-003: Default WAN input drop rule
  const hasDefaultInputDrop = fwFilter.some(
    (s) =>
      /chain\s*=\s*input/i.test(s.text) &&
      /action\s*=\s*drop/i.test(s.text) &&
      !/disabled\s*=\s*yes/i.test(s.text) &&
      !/connection-state\s*=\s*invalid/i.test(s.text) &&
      !/dst-port\s*=/i.test(s.text) &&
      (/in-interface-list\s*=\s*(!LAN|WAN)/i.test(s.text) || !/in-interface/i.test(s.text))
  );
  if (!hasDefaultInputDrop) {
    addFinding(
      'ROS-003',
      fwFilter[0]?.line || 1,
      '/ip firewall filter',
      fwFilter.length ? 'No default chain=input action=drop rule found' : 'No /ip firewall filter rules present',
      'Without a catch-all WAN input drop rule, any newly enabled RouterOS service is exposed directly to the internet.',
      '/ip firewall filter add chain=input connection-state=established,related action=accept comment="Accept established"\n/ip firewall filter add chain=input in-interface-list=!LAN action=drop comment="Drop all non-LAN input"'
    );
  }

  // ROS-004: Weak or open SNMP
  const snmpEnabled = snmpStmts.find((s) => s.section === '/snmp' && /enabled\s*=\s*yes/i.test(s.text));
  const weakSnmpComm = snmpStmts.find(
    (s) =>
      s.section === '/snmp community' &&
      (/\bname\s*=\s*"?(public|private)"?/i.test(s.text) ||
        !/\baddresses\s*=\s*[^\s]+/i.test(s.text) ||
        /\baddresses\s*=\s*0\.0\.0\.0\/0/i.test(s.text))
  );
  if (weakSnmpComm || (snmpEnabled && !snmpStmts.some((s) => s.section === '/snmp community' && /\baddresses\s*=\s*(?!0\.0\.0\.0\/0)/i.test(s.text)))) {
    const ref = weakSnmpComm || snmpEnabled;
    addFinding(
      'ROS-004',
      ref.line,
      ref.section,
      maskSecrets(ref.text),
      'SNMP uses a default community string (public/private) or lacks a restricted monitoring-server addresses= ACL.',
      '/snmp community set [find default=yes] name=noc_ro_v3_replace_me addresses=10.10.0.10/32 security=private'
    );
  }

  // ROS-005: Open Proxy / SOCKS / BTest
  const openProxy = statements.find(
    (s) =>
      !s.isHeader &&
      (s.section === '/ip proxy' || s.section === '/ip socks' || s.section === '/tool bandwidth-server') &&
      /enabled\s*=\s*yes/i.test(s.text) &&
      !(s.section === '/tool bandwidth-server' && /authenticate\s*=\s*yes/i.test(s.text))
  );
  if (openProxy) {
    addFinding(
      'ROS-005',
      openProxy.line,
      openProxy.section,
      openProxy.text,
      'Web Proxy, SOCKS Proxy, or unauthenticated Bandwidth Test server is enabled, creating an abuse and traffic amplification vector.',
      '/ip proxy set enabled=no\n/ip socks set enabled=no\n/tool bandwidth-server set enabled=no'
    );
  }

  // ROS-007: Neighbor discovery / MAC server on all
  const openL2 = statements.find(
    (s) =>
      !s.isHeader &&
      (s.section === '/ip neighbor discovery-settings' ||
        s.section === '/tool mac-server' ||
        s.section === '/tool mac-server mac-winbox') &&
      /(discover-interface-list|allowed-interface-list)\s*=\s*(all|WAN)/i.test(s.text)
  );
  if (openL2) {
    addFinding(
      'ROS-007',
      openL2.line,
      openL2.section,
      openL2.text,
      'Neighbor discovery or MAC-Winbox/MAC-Telnet is allowed on all interfaces, exposing device model/version and L2 management on WAN.',
      '/ip neighbor discovery-settings set discover-interface-list=LAN\n/tool mac-server set allowed-interface-list=LAN\n/tool mac-server mac-winbox set allowed-interface-list=LAN'
    );
  }

  // ROS-008: Invalid state drop & fasttrack
  const hasInvalidDrop = fwFilter.some((s) => /connection-state\s*=\s*invalid/i.test(s.text) && /action\s*=\s*drop/i.test(s.text));
  const hasFastTrack = fwFilter.some((s) => /action\s*=\s*fasttrack-connection/i.test(s.text));
  if (!hasInvalidDrop || !hasFastTrack) {
    addFinding(
      'ROS-008',
      fwFilter[0]?.line || 1,
      '/ip firewall filter',
      `invalidDrop=${hasInvalidDrop}, fasttrack=${hasFastTrack}`,
      'Missing connection-state=invalid drop rule or fasttrack-connection rule reduces forwarding efficiency and leaves malformed packets unfiltered.',
      '/ip firewall filter add chain=forward connection-state=established,related action=fasttrack-connection comment="FastTrack"\n/ip firewall filter add chain=forward connection-state=invalid action=drop comment="Drop invalid forward"'
    );
  }

  // ROS-009: Cleartext secrets in export
  const secretStmt = statements.find(
    (s) =>
      !s.isHeader &&
      /\b(password|preshared-key|secret|wpa2-pre-shared-key|passphrase)\s*=\s*(?!"?\*+"?)(?!"?REDACTED"?)(?!"?\s*")([^\s]+)/i.test(s.text)
  );
  if (secretStmt) {
    addFinding(
      'ROS-009',
      secretStmt.line,
      secretStmt.section,
      maskSecrets(secretStmt.text),
      'Plaintext credentials are embedded in this .rsc export. Always run `/export hide-sensitive` before storing configs in Git or sharing with vendors.',
      '# Re-export safely on RouterOS v6/v7:\n/export hide-sensitive file=clean-audit-export'
    );
  }

  // ROS-010: WISP reliability essentials (NTP + Watchdog or Logging)
  const hasNtp = statements.some((s) => s.section.startsWith('/system ntp client') && /enabled\s*=\s*yes/i.test(s.text));
  const hasWatchdogOrLog = statements.some(
    (s) =>
      (s.section === '/system watchdog' && /watch-address\s*=/i.test(s.text)) ||
      (s.section === '/system logging action' && /target\s*=\s*remote/i.test(s.text))
  );
  if (!hasNtp || !hasWatchdogOrLog) {
    addFinding(
      'ROS-010',
      1,
      '/system',
      `ntpEnabled=${hasNtp}, watchdogOrRemoteSyslog=${hasWatchdogOrLog}`,
      'Remote tower routers without NTP synchronization and watchdog/remote syslog lose forensic timestamps and stall silently after link lockups.',
      '/system ntp client set enabled=yes\n/system ntp client servers add address=pool.ntp.org\n/system watchdog set watch-address=10.10.0.1 ping-timeout=1m automatic-supout=yes'
    );
  }

  const deduction = findings.reduce((sum, f) => {
    const r = RULES.find((x) => x.id === f.ruleId);
    return sum + (r ? r.deduction : 0);
  }, 0);
  const score = Math.max(0, 100 - deduction);
  const grade = gradeFor(score);

  const stats = {
    sectionsFound: sections.size,
    firewallRules: fwFilter.length,
    servicesChecked: ipServices.length,
    critical: findings.filter((f) => f.severity === 'CRITICAL').length,
    high: findings.filter((f) => f.severity === 'HIGH').length,
    medium: findings.filter((f) => f.severity === 'MEDIUM').length,
    totalFindings: findings.length
  };

  return {
    filename,
    score,
    grade,
    stats,
    findings,
    combinedFixRsc: findings.length === 0 ? '# RouterOS export passed all 10 security & WISP reliability checks.\n' : fixes.join('\n'),
    limitations: [
      'Static client-side audit (CSP connect-src none): never connects to your router or uploads credentials.',
      'Does not check live RouterOS firmware CVEs, BGP RPKI filters, or dynamic interface address lists.'
    ]
  };
}

export function formatMarkdownReport(result) {
  const lines = [
    `# MikroTik RouterOS Security & WISP Audit — \`${result.filename}\``,
    '',
    `- **Score:** ${result.score}/100 (Grade **${result.grade}**)`,
    `- **Stats:** ${result.stats.sectionsFound} sections · ${result.stats.firewallRules} filter rules · ${result.stats.servicesChecked} services checked`,
    `- **Findings:** ${result.stats.critical} Critical · ${result.stats.high} High · ${result.stats.medium} Medium`,
    ''
  ];
  if (result.findings.length === 0) {
    lines.push('All 10 RouterOS security & WISP reliability checks passed cleanly.');
  } else {
    lines.push('## Findings', '');
    for (const f of result.findings) {
      lines.push(`### [${f.severity}] ${f.ruleId} — ${f.title} (line ${f.line})`);
      lines.push(`- **Section:** \`${f.section}\``);
      lines.push(`- **Excerpt:** \`${f.excerpt}\``);
      lines.push(`- **Why it matters:** ${f.explanation}`, '');
    }
    lines.push('## Hardening Patch (.rsc)', '', '```rsc', result.combinedFixRsc.trim(), '```');
  }
  return lines.join('\n');
}

export const SAMPLES = Object.freeze({
  leakyWispTower: `# MikroTik RouterOS 7.15 — Exposed WISP Tower Export (Demo)
/system identity
set name=TOWER-NORTH-04
/ip dns
set allow-remote-requests=yes servers=8.8.8.8,1.1.1.1
/ip service
set telnet disabled=no
set ftp disabled=yes
set www disabled=no
set ssh disabled=no
set winbox disabled=no port=8291
/snmp
set enabled=yes contact="noc@example-wisp.net"
/snmp community
set [ find default=yes ] name=public addresses=0.0.0.0/0
/ip neighbor discovery-settings
set discover-interface-list=all
/tool mac-server mac-winbox
set allowed-interface-list=all
/ppp secret
add name=sector-pppoe-01 password=SuperSecretTowerPass99 service=pppoe
/ip firewall filter
add action=accept chain=input comment="allow established" connection-state=established,related`,

  cpeDefault: `# MikroTik RouterOS 6.49 — Unsecured Edge Router (Demo)
/system identity
set name=EDGE-CPE-12
/ip service
set telnet disabled=no
set ftp disabled=no
set api disabled=no port=8728
set winbox disabled=no
/ip proxy
set enabled=yes port=8080
/ip socks
set enabled=yes
/ip firewall filter
add action=accept chain=forward comment="allow all"`,

  hardenedCore: `# MikroTik RouterOS 7.16 — Hardened Production WISP Core (Score 100 / A+)
/system identity
set name=CORE-WISP-01
/system ntp client
set enabled=yes
/system ntp client servers
add address=pool.ntp.org
/system watchdog
set watch-address=10.10.0.1 ping-timeout=1m automatic-supout=yes
/system logging action
set 3 remote=10.10.0.10 target=remote
/ip dns
set allow-remote-requests=yes servers=1.1.1.1,9.9.9.9
/ip service
set telnet disabled=yes
set ftp disabled=yes
set www disabled=yes
set api disabled=yes
set api-ssl disabled=no address=10.10.0.0/24
set ssh disabled=no address=10.10.0.0/24
set winbox disabled=no address=10.10.0.0/24
/snmp
set enabled=yes
/snmp community
set [ find default=yes ] name=noc_v3_readonly addresses=10.10.0.10/32 security=private
/ip proxy
set enabled=no
/ip socks
set enabled=no
/tool bandwidth-server
set enabled=no
/ip neighbor discovery-settings
set discover-interface-list=LAN
/tool mac-server
set allowed-interface-list=LAN
/tool mac-server mac-winbox
set allowed-interface-list=LAN
/ip firewall filter
add action=fasttrack-connection chain=forward connection-state=established,related hw-offload=yes
add action=drop chain=forward connection-state=invalid
add action=accept chain=input connection-state=established,related
add action=drop chain=input connection-state=invalid
add action=drop chain=input in-interface-list=!LAN comment="Drop all WAN input"`
});
