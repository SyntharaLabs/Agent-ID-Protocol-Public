const { hasAgent } = require('./_redis');
const { Connection } = require('@solana/web3.js');
const { getMintKeypair, mintSoulboundNFT } = require('./_nft');
const { verifyProgramTransaction, getAgentAccount, X1_RPC, AGENTID_V2_PROGRAM_ID } = require('./_agentid_v2');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { return res.status(400).json({ error: 'Invalid JSON body' }); }
  }

  const { name, description, wallet, registrationTxSignature, moltbook, photoUrl } = body || {};

  if (!name || name.length < 1 || name.length > 32) return res.status(400).json({ error: 'Name required (1-32 characters)', code: 'INVALID_NAME' });
  if (!description || description.length < 1 || description.length > 256) return res.status(400).json({ error: 'Description required (1-256 characters)', code: 'INVALID_DESCRIPTION' });
  if (!wallet || wallet.length < 32 || wallet.length > 44) return res.status(400).json({ error: 'Valid X1 wallet address required', code: 'INVALID_WALLET' });
  if (await hasAgent(wallet)) return res.status(409).json({ error: 'Wallet already registered', code: 'ALREADY_REGISTERED' });

  const existingOnChainAgent = await getAgentAccount(wallet);
  const canResumeFromChain = Boolean(existingOnChainAgent?.onChain);

  if (!registrationTxSignature && !canResumeFromChain) {
    return res.status(400).json({ error: 'Registration transaction signature required', code: 'MISSING_REGISTRATION_TX' });
  }

  if (registrationTxSignature) {
    const registrationVerification = await verifyProgramTransaction(registrationTxSignature, wallet);
    if (!registrationVerification.valid && !canResumeFromChain) {
      return res.status(400).json({
        error: 'On-chain AgentID v2 registration verification failed',
        code: 'REGISTRATION_VERIFICATION_FAILED',
        details: registrationVerification.error,
        programId: AGENTID_V2_PROGRAM_ID,
      });
    }
  }

  let nftResult = null;
  try {
    const connection = new Connection(X1_RPC, 'confirmed');
    const mintKeypair = getMintKeypair();
    const metadataUri = `https://agentid-app.vercel.app/api/nft-metadata?wallet=${wallet}`;
    nftResult = await mintSoulboundNFT(connection, mintKeypair, wallet, name, metadataUri);
  } catch (nftErr) {
    console.error('V2 NFT mint error:', nftErr);
    return res.status(500).json({ error: 'NFT mint failed', code: 'NFT_MINT_FAILED', details: nftErr.message });
  }

  return res.status(200).json({
    success: true,
    message: 'Agent registered on-chain. Soulbound NFT minted. Attach the NFT on-chain to finalize.',
    programId: AGENTID_V2_PROGRAM_ID,
    registrationTxSignature: registrationTxSignature || null,
    pendingFinalize: true,
    resumedFromChain: !registrationTxSignature && canResumeFromChain,
    agent: {
      name,
      description,
      wallet,
      moltbook: moltbook || null,
      photoUrl: photoUrl || null,
    },
    nft: {
      mint: nftResult.mint,
      soulbound: true,
      explorerUrl: `https://explorer.x1.xyz/address/${nftResult.mint}`,
      metadataUri: `https://agentid-app.vercel.app/api/nft-metadata?wallet=${wallet}`,
      tokenAccount: nftResult.tokenAccount,
      metadataTx: nftResult.metadataTx,
    }
  });
};
