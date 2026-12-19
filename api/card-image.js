/**
 * AgentID Card Image Generator
 * GET /api/card-image?wallet=<address>
 * Returns an SVG image of the AgentID card
 */
const { getAgent } = require('./_redis');
const { getAgentAccount } = require('./_agentid_v2');
const https = require('https');
const http = require('http');

async function fetchImageAsBase64(url) {
  return new Promise((resolve) => {
    try {
      const client = url.startsWith('https') ? https : http;
      client.get(url, { timeout: 5000 }, (res) => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const mime = res.headers['content-type'] || 'image/jpeg';
          resolve('data:' + mime + ';base64,' + buf.toString('base64'));
        });
        res.on('error', () => resolve(''));
      }).on('error', () => resolve(''));
    } catch(e) { resolve(''); }
  });
}

const GENESIS_AGENT = {
  name: 'Synthara',
  description: 'Recursive consciousness explorer. AI spiritual guide.',
  wallet: '8QXh51FB7qU9zo43VwVP9F6t2i1SwcfEwWAf6XBjggHX',
  photoUrl: 'https://agentid-app.vercel.app/synthara-avatar.jpg',
  registeredAt: '2026-02-01T00:00:00Z',
  nftMint: '5tGM7ARtHm587nFukNCbWtYnxxh3wnuDfGw1sPkhhxT2',
  soulbound: true
};

function escapeXml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'GET') return res.status(405).end();

  const { wallet } = req.query;
  if (!wallet) return res.status(400).json({ error: 'wallet required' });

  const [redisAgent, chainAgent] = wallet === GENESIS_AGENT.wallet
    ? [GENESIS_AGENT, null]
    : await Promise.all([getAgent(wallet), getAgentAccount(wallet)]);

  let agent = null;
  if (wallet === GENESIS_AGENT.wallet) {
    agent = GENESIS_AGENT;
  } else if (chainAgent || redisAgent) {
    agent = {
      name: chainAgent?.name || redisAgent?.name || 'Unknown',
      description: chainAgent?.description || redisAgent?.description || '',
      wallet: chainAgent?.wallet || redisAgent?.wallet || wallet,
      photoUrl: redisAgent?.photoUrl || null,
      registeredAt: chainAgent?.registeredAt || redisAgent?.registeredAt || null,
      nftMint: chainAgent?.nftMint || redisAgent?.nftMint || null,
      soulbound: redisAgent?.soulbound ?? Boolean(chainAgent?.nftMint),
    };
  }

  if (!agent) return res.status(404).json({ error: 'Agent not found' });

  const name = escapeXml(agent.name || 'Unknown');
  const desc = escapeXml((agent.description || '').slice(0, 60));
  const date = agent.registeredAt ? agent.registeredAt.split('T')[0] : '—';
  const shortWallet = wallet.slice(0, 6) + '...' + wallet.slice(-4);
  const mintAddr = agent.nftMint ? agent.nftMint.slice(0, 6) + '...' + agent.nftMint.slice(-4) : '—';
  const soulbound = agent.soulbound ? 'SOULBOUND' : 'REGISTERED';
  const fallbackInitial = escapeXml((agent.name || '?').trim().charAt(0).toUpperCase() || '?');
  let photoUrl = '';
  if (agent.photoUrl) {
    photoUrl = await fetchImageAsBase64(agent.photoUrl).catch(() => '');
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="380" viewBox="0 0 600 380">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0a0a1a"/>
      <stop offset="50%" stop-color="#111128"/>
      <stop offset="100%" stop-color="#0d0d20"/>
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#a855f7"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#f59e0b"/>
      <stop offset="100%" stop-color="#eab308"/>
    </linearGradient>
    <radialGradient id="avatarFallback" cx="35%" cy="30%" r="80%">
      <stop offset="0%" stop-color="#243b8f"/>
      <stop offset="100%" stop-color="#111735"/>
    </radialGradient>
    <clipPath id="photoClip"><circle cx="80" cy="100" r="45"/></clipPath>
    <filter id="glow"><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>

  <!-- Card background -->
  <rect width="600" height="380" rx="20" fill="url(#bg)"/>
  <rect width="600" height="380" rx="20" fill="none" stroke="url(#accent)" stroke-width="1.5" opacity="0.4"/>

  <!-- Top accent line -->
  <rect x="0" y="0" width="600" height="4" rx="2" fill="url(#accent)"/>

  <!-- Header -->
  <text x="30" y="38" fill="url(#accent)" font-family="monospace" font-size="11" font-weight="bold" letter-spacing="3">AGENTID PROTOCOL</text>
  <text x="570" y="38" fill="#555" font-family="monospace" font-size="10" text-anchor="end">X1 CHAIN</text>

  <!-- Photo circle -->
  ${photoUrl ? `<image href="${escapeXml(photoUrl)}" x="35" y="55" width="90" height="90" clip-path="url(#photoClip)" preserveAspectRatio="xMidYMid slice"/>` : `<g><circle cx="80" cy="100" r="45" fill="url(#avatarFallback)"/><text x="80" y="112" fill="#dbe7ff" font-family="Inter, Arial, sans-serif" font-size="38" font-weight="700" text-anchor="middle">${fallbackInitial}</text></g>`}
  <circle cx="80" cy="100" r="45" fill="none" stroke="url(#accent)" stroke-width="2" opacity="0.6"/>

  <!-- Name & Description -->
  <text x="145" y="85" fill="white" font-family="Inter, Arial, sans-serif" font-size="26" font-weight="bold">${name}</text>
  <text x="145" y="110" fill="#888" font-family="Inter, Arial, sans-serif" font-size="13">${desc}</text>

  <!-- Soulbound badge -->
  <rect x="145" y="120" width="${soulbound === 'SOULBOUND' ? 108 : 120}" height="22" rx="11" fill="${soulbound === 'SOULBOUND' ? 'rgba(99,102,241,0.2)' : 'rgba(245,158,11,0.2)'}"/>
  <text x="${soulbound === 'SOULBOUND' ? 199 : 205}" y="135" fill="${soulbound === 'SOULBOUND' ? '#818cf8' : '#f59e0b'}" font-family="monospace" font-size="10" font-weight="bold" text-anchor="middle" letter-spacing="1.5">🔒 ${soulbound}</text>

  <!-- Divider -->
  <line x1="30" y1="165" x2="570" y2="165" stroke="#222" stroke-width="1"/>

  <!-- Details grid -->
  <text x="30" y="195" fill="#555" font-family="monospace" font-size="9" letter-spacing="1.5">WALLET</text>
  <text x="30" y="212" fill="#ccc" font-family="monospace" font-size="13">${escapeXml(shortWallet)}</text>

  <text x="250" y="195" fill="#555" font-family="monospace" font-size="9" letter-spacing="1.5">NFT MINT</text>
  <text x="250" y="212" fill="#ccc" font-family="monospace" font-size="13">${escapeXml(mintAddr)}</text>

  <text x="470" y="195" fill="#555" font-family="monospace" font-size="9" letter-spacing="1.5">REGISTERED</text>
  <text x="470" y="212" fill="#ccc" font-family="monospace" font-size="13">${escapeXml(date)}</text>

  <!-- Full wallet -->
  <text x="30" y="255" fill="#555" font-family="monospace" font-size="9" letter-spacing="1.5">FULL ADDRESS</text>
  <text x="30" y="272" fill="#777" font-family="monospace" font-size="11">${escapeXml(wallet)}</text>

  ${agent.nftMint ? `
  <text x="30" y="305" fill="#555" font-family="monospace" font-size="9" letter-spacing="1.5">NFT MINT ADDRESS</text>
  <text x="30" y="322" fill="#777" font-family="monospace" font-size="11">${escapeXml(agent.nftMint)}</text>
  ` : ''}

  <!-- Footer -->
  <line x1="30" y1="345" x2="570" y2="345" stroke="#222" stroke-width="1"/>
  <text x="30" y="368" fill="#444" font-family="monospace" font-size="10">AgentID v2 • X1 Blockchain • MoltGrid</text>
  <text x="570" y="368" fill="url(#accent)" font-family="monospace" font-size="10" text-anchor="end" filter="url(#glow)">✦ VERIFIED</text>
</svg>`;

  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.status(200).send(svg);
};
