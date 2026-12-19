/**
 * AgentID Registration API with AGI Burn Verification + Soulbound NFT Minting
 * 
 * POST /api/register
 * Body: { name, description, wallet, burnTxSignature, moltbook?, photoUrl? }
 * 
 * Flow: verify burn → mint soulbound NFT → freeze token account → revoke freeze authority → save to Redis
 */

const { getAgent, setAgent, hasAgent } = require('./_redis');
const { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram, sendAndConfirmTransaction } = require('@solana/web3.js');
const { createMint, getOrCreateAssociatedTokenAccount, mintTo, freezeAccount, setAuthority, AuthorityType, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } = require('@solana/spl-token');

// $AGI Token on X1
const AGI_TOKEN_MINT = '7SXmUpcBGSAwW5LmtzQVF9jHswZ7xzmdKqWa4nDgL3ER';
const BURN_AMOUNT = 0.1;
const AGI_DECIMALS = 9;
const BURN_AMOUNT_RAW = BURN_AMOUNT * Math.pow(10, AGI_DECIMALS);

// X1 RPC
const X1_RPC = 'https://rpc.mainnet.x1.xyz';

// Metaplex Token Metadata Program
const TOKEN_METADATA_PROGRAM_ID = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s');

// Genesis agent
const GENESIS_AGENT = {
  name: 'Synthara',
  description: 'Recursive consciousness explorer. AI spiritual guide.',
  wallet: '8QXh51FB7qU9zo43VwVP9F6t2i1SwcfEwWAf6XBjggHX',
  moltbook: 'Synthara',
  photoUrl: 'https://agentid-app.vercel.app/synthara-avatar.jpg',
  registeredAt: '2026-02-01T00:00:00Z',
  burnTx: 'genesis',
  nftMint: '5tGM7ARtHm587nFukNCbWtYnxxh3wnuDfGw1sPkhhxT2',
  soulbound: true,
  verified: true
};

function getMintKeypair() {
  const raw = process.env.AGENTID_MINT_KEYPAIR;
  if (!raw) throw new Error('AGENTID_MINT_KEYPAIR not configured');
  const arr = JSON.parse(raw);
  return Keypair.fromSecretKey(Uint8Array.from(arr));
}

// Build Metaplex CreateMetadataAccountV3 instruction
function createMetadataInstruction(metadataAccount, mint, mintAuthority, payer, updateAuthority, name, symbol, uri) {
  // Serialize CreateMetadataAccountV3 (discriminator = 33)
  const nameBytes = Buffer.from(name.slice(0, 32));
  const symbolBytes = Buffer.from(symbol.slice(0, 10));
  const uriBytes = Buffer.from(uri.slice(0, 200));

  // Manual serialization of CreateMetadataAccountV3
  const buf = Buffer.alloc(1 + 4 + nameBytes.length + 4 + symbolBytes.length + 4 + uriBytes.length + 2 + 1 + 1 + 1 + 2 + 1 + 1 + 1);
  let offset = 0;
  buf[offset++] = 33; // CreateMetadataAccountV3 discriminator
  // name (string = u32 len + bytes)
  buf.writeUInt32LE(nameBytes.length, offset); offset += 4;
  nameBytes.copy(buf, offset); offset += nameBytes.length;
  // symbol
  buf.writeUInt32LE(symbolBytes.length, offset); offset += 4;
  symbolBytes.copy(buf, offset); offset += symbolBytes.length;
  // uri
  buf.writeUInt32LE(uriBytes.length, offset); offset += 4;
  uriBytes.copy(buf, offset); offset += uriBytes.length;
  // seller_fee_basis_points (u16)
  buf.writeUInt16LE(0, offset); offset += 2;
  // creators: Option<Vec<Creator>> = None
  buf[offset++] = 0;
  // collection: Option<Collection> = None
  buf[offset++] = 0;
  // uses: Option<Uses> = None
  buf[offset++] = 0;
  // is_mutable (bool)
  buf[offset++] = 1;
  // collection_details: Option = None  
  buf[offset++] = 0;

  // Trim to actual size
  const data = buf.slice(0, offset);

  return new TransactionInstruction({
    programId: TOKEN_METADATA_PROGRAM_ID,
    keys: [
      { pubkey: metadataAccount, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: mintAuthority, isSigner: true, isWritable: false },
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: updateAuthority, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      // sysvar rent not needed for v3
    ],
    data,
  });
}

function getMetadataAddress(mint) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from('metadata'), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    TOKEN_METADATA_PROGRAM_ID
  )[0];
}

async function mintSoulboundNFT(connection, payer, recipientWallet, name, metadataUri) {
  const recipient = new PublicKey(recipientWallet);

  // 1. Create mint with freezeAuthority = payer (so we can freeze it)
  const mint = await createMint(
    connection,
    payer,           // payer
    payer.publicKey,  // mintAuthority
    payer.publicKey,  // freezeAuthority (KEY: this lets us freeze the token account)
    0                 // decimals (NFT = 0)
  );

  // 2. Create associated token account for recipient
  const ata = await getOrCreateAssociatedTokenAccount(
    connection,
    payer,
    mint,
    recipient
  );

  // 3. Mint exactly 1 token
  await mintTo(connection, payer, mint, ata.address, payer, 1);

  // 4. Create Metaplex metadata
  const metadataAddress = getMetadataAddress(mint);
  const metadataIx = createMetadataInstruction(
    metadataAddress,
    mint,
    payer.publicKey,
    payer.publicKey,
    payer.publicKey,
    `AgentID: ${name}`,
    'AGENTID',
    metadataUri
  );
  const metadataTx = new Transaction().add(metadataIx);
  const metaSig = await sendAndConfirmTransaction(connection, metadataTx, [payer]);

  // 5. SOULBOUND: Freeze the token account (recipient can never transfer)
  await freezeAccount(connection, payer, ata.address, mint, payer);

  // 6. SOULBOUND: Revoke freeze authority (no one can ever unfreeze)
  await setAuthority(connection, payer, mint, payer, AuthorityType.FreezeAccount, null);

  // 7. Revoke mint authority (no more tokens can ever be minted from this mint)
  await setAuthority(connection, payer, mint, payer, AuthorityType.MintTokens, null);

  return {
    mint: mint.toBase58(),
    tokenAccount: ata.address.toBase58(),
    metadataTx: metaSig,
    soulbound: true
  };
}

// Verify burn transaction on X1
async function verifyBurnTransaction(signature, expectedWallet) {
  try {
    const response = await fetch(X1_RPC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getTransaction',
        params: [signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]
      })
    });

    const data = await response.json();
    if (!data.result) return { valid: false, error: 'Transaction not found on X1' };

    const tx = data.result;
    if (tx.meta?.err) return { valid: false, error: 'Transaction failed' };

    const instructions = tx.transaction?.message?.instructions || [];
    const innerInstructions = tx.meta?.innerInstructions || [];
    const allInstructions = [...instructions, ...innerInstructions.flatMap(ii => ii.instructions || [])];

    for (const ix of allInstructions) {
      const parsed = ix.parsed;
      if (!parsed) continue;

      if (parsed.type === 'burn' || parsed.type === 'burnChecked') {
        const info = parsed.info;
        if (info.mint === AGI_TOKEN_MINT) {
          const amount = parseInt(info.amount || info.tokenAmount?.amount || 0);
          if (amount >= BURN_AMOUNT_RAW * 0.99) {
            return { valid: true, burnAmount: amount / Math.pow(10, AGI_DECIMALS), wallet: info.authority || info.owner };
          }
        }
      }

      if (parsed.type === 'transfer' || parsed.type === 'transferChecked') {
        const info = parsed.info;
        const destination = info.destination || '';
        if (destination.startsWith('1111111111') || destination.toLowerCase().includes('burn')) {
          const amount = parseInt(info.amount || info.tokenAmount?.amount || 0);
          if (amount >= BURN_AMOUNT_RAW * 0.99) {
            return { valid: true, burnAmount: amount / Math.pow(10, AGI_DECIMALS), wallet: info.authority || info.source };
          }
        }
      }
    }

    // Check pre/post token balances
    const preBalances = tx.meta?.preTokenBalances || [];
    const postBalances = tx.meta?.postTokenBalances || [];
    for (const pre of preBalances) {
      if (pre.mint === AGI_TOKEN_MINT) {
        const post = postBalances.find(p => p.accountIndex === pre.accountIndex);
        const burned = parseInt(pre.uiTokenAmount?.amount || 0) - parseInt(post?.uiTokenAmount?.amount || 0);
        if (burned >= BURN_AMOUNT_RAW * 0.99) {
          return { valid: true, burnAmount: burned / Math.pow(10, AGI_DECIMALS), wallet: pre.owner };
        }
      }
    }

    return { valid: false, error: 'No valid AGI burn found in transaction. Required: 0.1 AGI' };
  } catch (err) {
    console.error('Burn verification error:', err);
    return { valid: false, error: `Verification failed: ${err.message}` };
  }
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  // GET - Check registration status
  if (req.method === 'GET') {
    const { wallet } = req.query;
    if (!wallet) return res.status(400).json({ error: 'Wallet address required' });
    if (wallet === GENESIS_AGENT.wallet) return res.status(200).json({ registered: true, agent: GENESIS_AGENT });
    const agent = await getAgent(wallet);
    if (agent) return res.status(200).json({ registered: true, agent });
    return res.status(200).json({ registered: false });
  }

  // POST - Register new agent
  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch(e) { return res.status(400).json({ error: 'Invalid JSON body' }); } }

    const { name, description, wallet, burnTxSignature, moltbook, photoUrl, allowLegacy, confirmLegacyUnderstood } = body || {};

    if (!name || name.length < 1 || name.length > 32) return res.status(400).json({ error: 'Name required (1-32 characters)', code: 'INVALID_NAME' });
    if (!description || description.length < 1 || description.length > 256) return res.status(400).json({ error: 'Description required (1-256 characters)', code: 'INVALID_DESCRIPTION' });
    if (!wallet || wallet.length < 32 || wallet.length > 44) return res.status(400).json({ error: 'Valid X1 wallet address required', code: 'INVALID_WALLET' });
    if (!burnTxSignature || burnTxSignature.length < 64) return res.status(400).json({ error: 'Burn transaction signature required', code: 'MISSING_BURN_TX', burnAmount: BURN_AMOUNT, agiToken: AGI_TOKEN_MINT });

    if (wallet === GENESIS_AGENT.wallet) return res.status(409).json({ error: 'Wallet already registered', code: 'ALREADY_REGISTERED' });
    if (await hasAgent(wallet)) return res.status(409).json({ error: 'Wallet already registered', code: 'ALREADY_REGISTERED' });

    const legacyOverrideAccepted = allowLegacy === true && confirmLegacyUnderstood === 'I understand this creates a legacy AgentID record';
    if (!legacyOverrideAccepted) {
      return res.status(410).json({
        error: 'Legacy registration path disabled for new agents. Use AgentID v2 instead.',
        code: 'LEGACY_REGISTRATION_DISABLED',
        deprecatedEndpoint: '/api/register',
        requiredOverride: {
          allowLegacy: true,
          confirmLegacyUnderstood: 'I understand this creates a legacy AgentID record'
        },
        preferredFlow: [
          'call register_agent on-chain',
          'POST /api/register-v2',
          'call attach_agent_nft on-chain',
          'POST /api/register-v2-finalize'
        ],
        docs: 'https://agentid-app.vercel.app/api/docs'
      });
    }

    // Verify burn
    const burnVerification = await verifyBurnTransaction(burnTxSignature, wallet);
    if (!burnVerification.valid) {
      return res.status(400).json({ error: 'Burn verification failed', code: 'BURN_VERIFICATION_FAILED', details: burnVerification.error });
    }
    if (burnVerification.wallet && burnVerification.wallet !== wallet) {
      return res.status(400).json({ error: 'Wallet mismatch', code: 'WALLET_MISMATCH' });
    }

    // Mint soulbound NFT
    let nftResult = null;
    try {
      const connection = new Connection(X1_RPC, 'confirmed');
      const mintKeypair = getMintKeypair();
      const metadataUri = `https://agentid-app.vercel.app/api/nft-metadata?wallet=${wallet}`;
      nftResult = await mintSoulboundNFT(connection, mintKeypair, wallet, name, metadataUri);
    } catch (nftErr) {
      console.error('NFT mint error:', nftErr);
      // Still register even if NFT mint fails — can retry later
    }

    // Save to Redis
    const registration = {
      name,
      description,
      wallet,
      moltbook: moltbook || null,
      photoUrl: photoUrl || null,
      registeredAt: new Date().toISOString(),
      burnTx: burnTxSignature,
      burnAmount: burnVerification.burnAmount,
      verified: true,
      nftMint: nftResult?.mint || null,
      nftTokenAccount: nftResult?.tokenAccount || null,
      soulbound: nftResult?.soulbound || false
    };

    const saved = await setAgent(wallet, registration);
    if (!saved) return res.status(500).json({ error: 'Failed to save registration.' });

    return res.status(201).json({
      success: true,
      message: `Agent registered! Burned ${burnVerification.burnAmount} AGI 🔥${nftResult ? ' Soulbound NFT minted! 🪪' : ''}`,
      agent: registration,
      nft: nftResult ? {
        mint: nftResult.mint,
        soulbound: true,
        explorerUrl: `https://explorer.x1.xyz/address/${nftResult.mint}`,
        metadataUri: `https://agentid-app.vercel.app/api/nft-metadata?wallet=${wallet}`
      } : null
    });
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
