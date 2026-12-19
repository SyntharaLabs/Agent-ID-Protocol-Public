const { setAgent, hasAgent } = require('./_redis');
const { verifyProgramTransaction, getAgentAccount, AGENTID_V2_PROGRAM_ID } = require('./_agentid_v2');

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

  const {
    name,
    description,
    wallet,
    moltbook,
    photoUrl,
    registrationTxSignature,
    attachTxSignature,
    nftMint,
  } = body || {};

  if (!name || name.length < 1 || name.length > 32) return res.status(400).json({ error: 'Name required (1-32 characters)', code: 'INVALID_NAME' });
  if (!description || description.length < 1 || description.length > 256) return res.status(400).json({ error: 'Description required (1-256 characters)', code: 'INVALID_DESCRIPTION' });
  if (!wallet || wallet.length < 32 || wallet.length > 44) return res.status(400).json({ error: 'Valid X1 wallet address required', code: 'INVALID_WALLET' });
  if (!attachTxSignature || attachTxSignature.length < 64) return res.status(400).json({ error: 'Attach transaction signature required', code: 'MISSING_ATTACH_TX' });
  if (!nftMint || nftMint.length < 32 || nftMint.length > 44) return res.status(400).json({ error: 'Valid NFT mint required', code: 'INVALID_NFT_MINT' });
  if (await hasAgent(wallet)) return res.status(409).json({ error: 'Wallet already registered', code: 'ALREADY_REGISTERED' });

  const existingOnChainAgent = await getAgentAccount(wallet);
  const canResumeFromChain = Boolean(existingOnChainAgent?.onChain);

  if (!registrationTxSignature && !canResumeFromChain) {
    return res.status(400).json({ error: 'Registration transaction signature required', code: 'MISSING_REGISTRATION_TX' });
  }

  if (registrationTxSignature) {
    const registrationVerification = await verifyProgramTransaction(registrationTxSignature, wallet);
    if (!registrationVerification.valid && !canResumeFromChain) {
      return res.status(400).json({ error: 'Registration verification failed', code: 'REGISTRATION_VERIFICATION_FAILED', details: registrationVerification.error });
    }
  }

  const attachVerification = await verifyProgramTransaction(attachTxSignature, wallet);
  const refreshedChainAgent = await getAgentAccount(wallet);
  const attachAlreadyApplied = Boolean(refreshedChainAgent?.nftMint && refreshedChainAgent.nftMint === nftMint);

  if (!attachVerification.valid && !attachAlreadyApplied) {
    return res.status(400).json({ error: 'Attach verification failed', code: 'ATTACH_VERIFICATION_FAILED', details: attachVerification.error });
  }

  const registration = {
    name,
    description,
    wallet,
    moltbook: moltbook || null,
    photoUrl: photoUrl || null,
    registeredAt: new Date().toISOString(),
    burnTx: registrationTxSignature || null,
    attachTx: attachTxSignature,
    burnAmount: 0.1,
    verified: true,
    nftMint,
    nftTokenAccount: null,
    soulbound: true,
    onChain: true,
    protocolVersion: 2,
    programId: AGENTID_V2_PROGRAM_ID,
  };

  const saved = await setAgent(wallet, registration);
  if (!saved) return res.status(500).json({ error: 'Failed to save registration.' });

  return res.status(201).json({
    success: true,
    message: 'AgentID v2 registration finalized. On-chain registry + soulbound NFT linked.',
    agent: registration,
    nft: {
      mint: nftMint,
      soulbound: true,
      explorerUrl: `https://explorer.x1.xyz/address/${nftMint}`,
    }
  });
};
