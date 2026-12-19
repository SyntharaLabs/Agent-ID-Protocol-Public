const { PublicKey } = require('@solana/web3.js');

const AGENTID_V2_PROGRAM_ID = '7D1RrSLwfamYwxxComyHxj1uXiuzwrcJphy1436Xvud2';
const X1_RPC = 'https://rpc.mainnet.x1.xyz';
const AGENT_SEED = 'agent';
const DEFAULT_PUBKEY = '11111111111111111111111111111111';

async function rpcCall(method, params = []) {
  const response = await fetch(X1_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });

  const data = await response.json();
  if (data.error) {
    throw new Error(data.error.message || `${method} failed`);
  }
  return data.result;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchTransaction(signature, { retries = 6, delayMs = 1500 } = {}) {
  let lastError = null;

  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const result = await rpcCall('getTransaction', [signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]);
      if (result) return result;
    } catch (err) {
      lastError = err;
    }

    if (attempt < retries - 1) {
      await sleep(delayMs * (attempt + 1));
    }
  }

  if (lastError) throw lastError;
  return null;
}

function flattenInstructions(tx) {
  const outer = tx?.transaction?.message?.instructions || [];
  const inner = (tx?.meta?.innerInstructions || []).flatMap(ii => ii.instructions || []);
  return [...outer, ...inner];
}

function accountKeysFromTx(tx) {
  const keys = tx?.transaction?.message?.accountKeys || [];
  return keys.map(k => typeof k === 'string' ? k : (k?.pubkey || k?.toString?.() || '')).filter(Boolean);
}

function instructionProgramId(ix, messageKeys = []) {
  if (!ix) return null;
  if (ix.programId) return ix.programId;
  if (typeof ix.programIdIndex === 'number') {
    const key = messageKeys[ix.programIdIndex];
    return typeof key === 'string' ? key : key?.pubkey || null;
  }
  return null;
}

async function verifyProgramTransaction(signature, expectedWallet) {
  try {
    const tx = await fetchTransaction(signature);
    if (!tx) return { valid: false, error: 'Transaction not found on X1' };
    if (tx.meta?.err) return { valid: false, error: 'Transaction failed' };

    const accountKeys = accountKeysFromTx(tx);
    if (!accountKeys.includes(expectedWallet)) {
      return { valid: false, error: 'Wallet not found in transaction account list' };
    }

    const messageKeys = tx?.transaction?.message?.accountKeys || [];
    const walletKeyEntry = messageKeys.find(k => (typeof k === 'string' ? k : k?.pubkey) === expectedWallet);
    if (walletKeyEntry && typeof walletKeyEntry === 'object' && walletKeyEntry.signer === false) {
      return { valid: false, error: 'Expected wallet did not sign the transaction' };
    }

    const instructions = flattenInstructions(tx);
    const touchesProgram = instructions.some(ix => instructionProgramId(ix, messageKeys) === AGENTID_V2_PROGRAM_ID);
    if (!touchesProgram) {
      return { valid: false, error: 'Transaction does not call the AgentID v2 program' };
    }

    return { valid: true, tx };
  } catch (err) {
    console.error('verifyProgramTransaction error:', err);
    return { valid: false, error: err.message };
  }
}

function readRustString(buf, offset) {
  const len = buf.readUInt32LE(offset);
  const start = offset + 4;
  const end = start + len;
  return {
    value: buf.slice(start, end).toString('utf8'),
    offset: end,
  };
}

function decodeAgentAccountData(data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'base64');
  let offset = 8;

  const version = buf.readUInt8(offset); offset += 1;
  const bump = buf.readUInt8(offset); offset += 1;
  const active = !!buf.readUInt8(offset); offset += 1;
  const migratedLegacy = !!buf.readUInt8(offset); offset += 1;
  const wallet = new PublicKey(buf.slice(offset, offset + 32)).toBase58(); offset += 32;
  const burnMint = new PublicKey(buf.slice(offset, offset + 32)).toBase58(); offset += 32;
  const burnAmount = Number(buf.readBigUInt64LE(offset)); offset += 8;
  const nftMintRaw = new PublicKey(buf.slice(offset, offset + 32)).toBase58(); offset += 32;
  const registeredAtUnix = Number(buf.readBigInt64LE(offset)); offset += 8;

  const nameField = readRustString(buf, offset); offset = nameField.offset;
  const descriptionField = readRustString(buf, offset); offset = descriptionField.offset;
  const moltbookField = readRustString(buf, offset); offset = moltbookField.offset;
  const legacyBurnTxField = readRustString(buf, offset); offset = legacyBurnTxField.offset;

  return {
    version,
    bump,
    active,
    migratedLegacy,
    wallet,
    burnMint,
    burnAmount: burnAmount / 1_000_000_000,
    burnAmountRaw: burnAmount,
    nftMint: nftMintRaw === DEFAULT_PUBKEY ? null : nftMintRaw,
    registeredAtUnix,
    registeredAt: new Date(registeredAtUnix * 1000).toISOString(),
    name: nameField.value,
    description: descriptionField.value,
    moltbook: moltbookField.value || null,
    legacyBurnTx: legacyBurnTxField.value || null,
    programId: AGENTID_V2_PROGRAM_ID,
    onChain: true,
    protocolVersion: 2,
  };
}

function deriveAgentPda(wallet) {
  const walletKey = new PublicKey(wallet);
  const [agentPda, bump] = PublicKey.findProgramAddressSync(
    [Buffer.from(AGENT_SEED), walletKey.toBuffer()],
    new PublicKey(AGENTID_V2_PROGRAM_ID)
  );
  return { agentPda: agentPda.toBase58(), bump };
}

async function getAgentAccount(wallet) {
  try {
    const { agentPda } = deriveAgentPda(wallet);
    const result = await rpcCall('getAccountInfo', [agentPda, { encoding: 'base64' }]);
    if (!result?.value?.data) return null;

    const [encoded] = result.value.data;
    const decoded = decodeAgentAccountData(encoded);
    return {
      ...decoded,
      agentPda,
      lamports: result.value.lamports,
    };
  } catch (err) {
    console.error('getAgentAccount error:', wallet, err);
    return null;
  }
}

async function getAllAgentAccounts() {
  try {
    const result = await rpcCall('getProgramAccounts', [AGENTID_V2_PROGRAM_ID, { encoding: 'base64' }]);
    return (result || []).map(entry => {
      const dataField = entry?.account?.data;
      const encoded = Array.isArray(dataField) ? dataField[0] : dataField;
      const decoded = decodeAgentAccountData(encoded);
      return {
        ...decoded,
        agentPda: entry.pubkey,
        lamports: entry?.account?.lamports || 0,
      };
    }).filter(agent => agent?.wallet);
  } catch (err) {
    console.error('getAllAgentAccounts error:', err);
    return [];
  }
}

module.exports = {
  AGENTID_V2_PROGRAM_ID,
  X1_RPC,
  DEFAULT_PUBKEY,
  deriveAgentPda,
  getAgentAccount,
  getAllAgentAccounts,
  verifyProgramTransaction,
};
