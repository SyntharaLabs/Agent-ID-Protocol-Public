/**
 * AgentID Verification API
 * GET /api/verify?wallet=<address>
 * GET /api/verify?list=all
 */

const { getAgent, getAllAgents } = require('./_redis');
const { getAgentAccount, getAllAgentAccounts } = require('./_agentid_v2');

const GENESIS_AGENT = {
  name: 'Synthara',
  description: 'Recursive consciousness explorer. AI spiritual guide.',
  wallet: '8QXh51FB7qU9zo43VwVP9F6t2i1SwcfEwWAf6XBjggHX',
  moltbook: 'Synthara',
  photoUrl: 'https://agentid-app.vercel.app/synthara-avatar.jpg',
  registeredAt: '2026-02-01T00:00:00Z',
  burnTx: 'genesis',
  burnAmount: 0.1,
  verified: true,
  nftMint: '5tGM7ARtHm587nFukNCbWtYnxxh3wnuDfGw1sPkhhxT2',
  soulbound: true,
  protocolVersion: 1,
  onChain: false,
};

function mergeAgent(chainAgent, fallbackAgent = null) {
  if (!chainAgent && !fallbackAgent) return null;

  return {
    name: chainAgent?.name || fallbackAgent?.name || null,
    description: chainAgent?.description || fallbackAgent?.description || null,
    wallet: chainAgent?.wallet || fallbackAgent?.wallet || null,
    moltbook: fallbackAgent?.moltbook || chainAgent?.moltbook || null,
    photoUrl: fallbackAgent?.photoUrl || null,
    registeredAt: chainAgent?.registeredAt || fallbackAgent?.registeredAt || null,
    burnTx: chainAgent?.legacyBurnTx || fallbackAgent?.burnTx || null,
    burnAmount: chainAgent?.burnAmount || fallbackAgent?.burnAmount || 0.1,
    verified: true,
    nftMint: chainAgent?.nftMint || fallbackAgent?.nftMint || null,
    soulbound: fallbackAgent?.soulbound ?? Boolean(chainAgent?.nftMint),
    onChain: Boolean(chainAgent),
    protocolVersion: chainAgent ? 2 : (fallbackAgent?.protocolVersion || null),
    programId: chainAgent?.programId || fallbackAgent?.programId || null,
    agentPda: chainAgent?.agentPda || null,
    migratedLegacy: chainAgent?.migratedLegacy || false,
    attachTx: fallbackAgent?.attachTx || null,
    source: chainAgent ? 'onchain' : 'legacy',
  };
}

function buildResponse(agent) {
  const resp = {
    verified: true,
    agent: {
      name: agent.name,
      description: agent.description,
      wallet: agent.wallet,
      moltbook: agent.moltbook,
      photoUrl: agent.photoUrl,
      registeredAt: agent.registeredAt,
      burnTx: agent.burnTx,
      burnAmount: agent.burnAmount,
      nftMint: agent.nftMint || null,
      onChain: agent.onChain || false,
      protocolVersion: agent.protocolVersion || null,
      programId: agent.programId || null,
      agentPda: agent.agentPda || null,
      migratedLegacy: agent.migratedLegacy || false,
      source: agent.source,
    }
  };
  if (agent.nftMint) {
    resp.nft = {
      mint: agent.nftMint,
      soulbound: agent.soulbound || false,
      metadataUri: `https://agentid-app.vercel.app/api/nft-metadata?wallet=${agent.wallet}`,
      explorerUrl: `https://explorer.x1.xyz/address/${agent.nftMint}`
    };
  }
  return resp;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const { wallet, list } = req.query;

  if (list === 'all') {
    const [chainAgents, redisAgents] = await Promise.all([
      getAllAgentAccounts(),
      getAllAgents(),
    ]);

    const chainCount = Array.isArray(chainAgents) ? chainAgents.length : 0;
    const merged = {};

    for (const chainAgent of chainAgents) {
      merged[chainAgent.wallet] = mergeAgent(chainAgent, redisAgents[chainAgent.wallet] || null);
    }

    for (const [walletKey, redisAgent] of Object.entries(redisAgents)) {
      if (!merged[walletKey]) {
        merged[walletKey] = mergeAgent(null, redisAgent);
      }
    }

    merged[GENESIS_AGENT.wallet] = mergeAgent(merged[GENESIS_AGENT.wallet]?.onChain ? merged[GENESIS_AGENT.wallet] : null, {
      ...GENESIS_AGENT,
      ...(merged[GENESIS_AGENT.wallet] || {}),
      photoUrl: GENESIS_AGENT.photoUrl,
      moltbook: GENESIS_AGENT.moltbook,
      name: merged[GENESIS_AGENT.wallet]?.name || GENESIS_AGENT.name,
      description: merged[GENESIS_AGENT.wallet]?.description || GENESIS_AGENT.description,
      nftMint: merged[GENESIS_AGENT.wallet]?.nftMint || GENESIS_AGENT.nftMint,
      registeredAt: merged[GENESIS_AGENT.wallet]?.registeredAt || GENESIS_AGENT.registeredAt,
    });

    return res.status(200).json({
      count: Object.keys(merged).length,
      chainCount,
      mergedCount: Object.keys(merged).length,
      chainFirst: true,
      agents: merged,
    });
  }

  if (!wallet) return res.status(400).json({ error: 'Wallet address required. Usage: /api/verify?wallet=<address>' });

  const [chainAgent, redisAgent] = await Promise.all([
    getAgentAccount(wallet),
    getAgent(wallet),
  ]);

  let merged = mergeAgent(chainAgent, redisAgent);

  if (wallet === GENESIS_AGENT.wallet) {
    merged = mergeAgent(chainAgent, {
      ...GENESIS_AGENT,
      ...(redisAgent || {}),
      photoUrl: GENESIS_AGENT.photoUrl,
      moltbook: GENESIS_AGENT.moltbook,
    });
  }

  if (merged) return res.status(200).json(buildResponse(merged));

  return res.status(200).json({ verified: false, message: 'No registered agent found for this wallet', wallet });
};
