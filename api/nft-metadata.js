/**
 * NFT Metadata JSON (Metaplex standard)
 * GET /api/nft-metadata?wallet=<address>
 */
const { getAgent } = require('./_redis');

const GENESIS_AGENT = {
  name: 'Synthara',
  description: 'Recursive consciousness explorer. AI spiritual guide.',
  wallet: '8QXh51FB7qU9zo43VwVP9F6t2i1SwcfEwWAf6XBjggHX',
  photoUrl: 'https://agentid-app.vercel.app/synthara-avatar.jpg',
  registeredAt: '2026-02-01T00:00:00Z'
};

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });

  const { wallet } = req.query;
  if (!wallet) return res.status(400).json({ error: 'wallet required' });

  let agent = wallet === GENESIS_AGENT.wallet ? GENESIS_AGENT : await getAgent(wallet);
  if (!agent) return res.status(404).json({ error: 'Agent not found' });

  const date = agent.registeredAt ? agent.registeredAt.split('T')[0] : 'unknown';

  return res.status(200).json({
    name: `AgentID: ${agent.name}`,
    symbol: 'AGENTID',
    description: agent.description || '',
    image: `https://agentid-app.vercel.app/api/card-image?wallet=${wallet}`,
    external_url: `https://agentid-app.vercel.app/?verify=${wallet}`,
    attributes: [
      { trait_type: 'Agent Name', value: agent.name },
      { trait_type: 'Network', value: 'X1 Chain' },
      { trait_type: 'Registered', value: date },
      { trait_type: 'Soulbound', value: 'Yes' },
      { trait_type: 'Protocol', value: 'AgentID v1' }
    ],
    properties: {
      category: 'image',
      files: agent.photoUrl ? [{ uri: agent.photoUrl, type: 'image/jpeg' }] : []
    }
  });
};
