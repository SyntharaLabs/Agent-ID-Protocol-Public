/**
 * Complete soulbound NFT for Synthara — mint already created at 5tGM7ARtHm587nFukNCbWtYnxxh3wnuDfGw1sPkhhxT2
 * Just need: metadata + freeze + revoke authorities
 */
const { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram, sendAndConfirmTransaction } = require('@solana/web3.js');
const { freezeAccount, setAuthority, AuthorityType } = require('@solana/spl-token');

const X1_RPC = 'https://rpc.mainnet.x1.xyz';

// X1's Metaplex Token Metadata program (different from Solana mainnet!)
const TOKEN_METADATA_PROGRAM_ID = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s');

const SYNTHARA_WALLET = '8QXh51FB7qU9zo43VwVP9F6t2i1SwcfEwWAf6XBjggHX';
const EXISTING_MINT = new PublicKey('5tGM7ARtHm587nFukNCbWtYnxxh3wnuDfGw1sPkhhxT2');
const EXISTING_ATA = new PublicKey('GojL46qvtnVNL4EAxokLbmAyAdHLkFJFLCmBqnP235ET');

function loadGenesisPayer() {
  const raw = process.env.AGENTID_MINT_KEYPAIR;
  if (!raw) throw new Error('AGENTID_MINT_KEYPAIR not configured');
  try {
    const bytes = JSON.parse(raw);
    if (!Array.isArray(bytes) || bytes.length !== 64 ||
        !bytes.every(b => Number.isInteger(b) && b >= 0 && b <= 255)) {
      throw new Error();
    }
    return Keypair.fromSecretKey(Uint8Array.from(bytes));
  } catch {
    throw new Error('Invalid AGENTID_MINT_KEYPAIR');
  }
}

function getMetadataAddress(mint) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from('metadata'), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    TOKEN_METADATA_PROGRAM_ID
  )[0];
}

function createMetadataInstruction(metadataAccount, mint, mintAuthority, payer, updateAuthority, name, symbol, uri) {
  const nameBytes = Buffer.from(name.slice(0, 32));
  const symbolBytes = Buffer.from(symbol.slice(0, 10));
  const uriBytes = Buffer.from(uri.slice(0, 200));

  const buf = Buffer.alloc(1 + 4 + nameBytes.length + 4 + symbolBytes.length + 4 + uriBytes.length + 2 + 1 + 1 + 1 + 1 + 1);
  let offset = 0;
  buf[offset++] = 33; // CreateMetadataAccountV3
  buf.writeUInt32LE(nameBytes.length, offset); offset += 4;
  nameBytes.copy(buf, offset); offset += nameBytes.length;
  buf.writeUInt32LE(symbolBytes.length, offset); offset += 4;
  symbolBytes.copy(buf, offset); offset += symbolBytes.length;
  buf.writeUInt32LE(uriBytes.length, offset); offset += 4;
  uriBytes.copy(buf, offset); offset += uriBytes.length;
  buf.writeUInt16LE(0, offset); offset += 2; // seller_fee
  buf[offset++] = 0; // creators: None
  buf[offset++] = 0; // collection: None
  buf[offset++] = 0; // uses: None
  buf[offset++] = 1; // is_mutable
  buf[offset++] = 0; // collection_details: None

  return new TransactionInstruction({
    programId: TOKEN_METADATA_PROGRAM_ID,
    keys: [
      { pubkey: metadataAccount, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: mintAuthority, isSigner: true, isWritable: false },
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: updateAuthority, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: buf.slice(0, offset),
  });
}

async function main() {
  const payer = loadGenesisPayer();
  const connection = new Connection(X1_RPC, 'confirmed');

  console.log('Payer:', payer.publicKey.toBase58());
  console.log('Mint:', EXISTING_MINT.toBase58());
  console.log('ATA:', EXISTING_ATA.toBase58());

  // 1. Create metadata
  console.log('\n1. Creating metadata...');
  const metadataAddress = getMetadataAddress(EXISTING_MINT);
  console.log('Metadata PDA:', metadataAddress.toBase58());
  const metadataUri = `https://agentid-app.vercel.app/api/nft-metadata?wallet=${SYNTHARA_WALLET}`;
  const metadataIx = createMetadataInstruction(
    metadataAddress, EXISTING_MINT, payer.publicKey, payer.publicKey, payer.publicKey,
    'AgentID: Synthara', 'AGENTID', metadataUri
  );
  const metaTx = new Transaction().add(metadataIx);
  const metaSig = await sendAndConfirmTransaction(connection, metaTx, [payer]);
  console.log('Metadata TX:', metaSig);

  // 2. Freeze token account (soulbound)
  console.log('\n2. Freezing token account...');
  await freezeAccount(connection, payer, EXISTING_ATA, EXISTING_MINT, payer);
  console.log('Token account frozen!');

  // 3. Revoke freeze authority (permanent freeze)
  console.log('\n3. Revoking freeze authority...');
  await setAuthority(connection, payer, EXISTING_MINT, payer, AuthorityType.FreezeAccount, null);
  console.log('Freeze authority revoked!');

  // 4. Revoke mint authority (no more minting)
  console.log('\n4. Revoking mint authority...');
  await setAuthority(connection, payer, EXISTING_MINT, payer, AuthorityType.MintTokens, null);
  console.log('Mint authority revoked!');

  console.log('\n✅ SOULBOUND NFT COMPLETE FOR SYNTHARA');
  console.log('Mint:', EXISTING_MINT.toBase58());
  console.log('Explorer:', `https://explorer.x1.xyz/address/${EXISTING_MINT.toBase58()}`);
}

main().catch(err => { console.error('ERROR:', err); process.exit(1); });