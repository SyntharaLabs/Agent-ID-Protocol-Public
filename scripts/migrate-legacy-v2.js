#!/usr/bin/env node

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } = require('@solana/web3.js');
const { AGENTID_V2_PROGRAM_ID, X1_RPC, deriveAgentPda, getAgentAccount } = require('../api/_agentid_v2');

const BASE_URL = process.env.AGENTID_BASE_URL || 'https://agentid-app.vercel.app';
const KEYPAIR_PATH = process.env.X1_KEYPAIR || path.join(os.homedir(), '.config/solana/x1-wallet.json');
const DRY_RUN = process.env.DRY_RUN === '1';

function loadKeypair(filePath) {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function encodeString(value) {
  const text = Buffer.from(value || '', 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(text.length, 0);
  return Buffer.concat([len, text]);
}

function encodeMigrateLegacyAgentArgs(agent) {
  const discriminator = crypto.createHash('sha256').update('global:migrate_legacy_agent').digest().subarray(0, 8);
  const registeredAt = Buffer.alloc(8);
  registeredAt.writeBigInt64LE(BigInt(Math.floor(new Date(agent.registeredAt).getTime() / 1000)), 0);

  return Buffer.concat([
    discriminator,
    encodeString(agent.name),
    encodeString(agent.description),
    encodeString(agent.moltbook || ''),
    encodeString(agent.burnTx || 'legacy'),
    new PublicKey(agent.nftMint).toBuffer(),
    registeredAt,
  ]);
}

async function fetchAgents() {
  const response = await fetch(`${BASE_URL}/api/verify?list=all`);
  if (!response.ok) {
    throw new Error(`Failed to fetch agent list: ${response.status}`);
  }
  const data = await response.json();
  return Object.values(data.agents || {});
}

async function migrateAgent(connection, authority, agent) {
  const existing = await getAgentAccount(agent.wallet);
  if (existing) {
    return { status: 'skipped', wallet: agent.wallet, reason: 'already_onchain', agentPda: existing.agentPda };
  }

  if (!agent.nftMint) {
    return { status: 'skipped', wallet: agent.wallet, reason: 'missing_nft_mint' };
  }

  const { agentPda } = deriveAgentPda(agent.wallet);
  const data = encodeMigrateLegacyAgentArgs(agent);
  const ix = new TransactionInstruction({
    programId: new PublicKey(AGENTID_V2_PROGRAM_ID),
    keys: [
      { pubkey: authority.publicKey, isSigner: true, isWritable: true },
      { pubkey: new PublicKey(agent.wallet), isSigner: false, isWritable: false },
      { pubkey: new PublicKey(agentPda), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });

  if (DRY_RUN) {
    return { status: 'dry_run', wallet: agent.wallet, agentPda };
  }

  const tx = new Transaction().add(ix);
  const signature = await sendAndConfirmTransaction(connection, tx, [authority], {
    commitment: 'confirmed',
    skipPreflight: false,
  });

  return { status: 'migrated', wallet: agent.wallet, agentPda, signature };
}

async function main() {
  const authority = loadKeypair(KEYPAIR_PATH);
  const connection = new Connection(X1_RPC, 'confirmed');
  const agents = await fetchAgents();

  const results = [];
  for (const agent of agents) {
    const result = await migrateAgent(connection, authority, agent);
    results.push(result);
    console.log(JSON.stringify(result));
  }

  const summary = results.reduce((acc, item) => {
    acc[item.status] = (acc[item.status] || 0) + 1;
    return acc;
  }, {});

  console.log('\nSummary:', summary);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
