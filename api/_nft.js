const { Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram, sendAndConfirmTransaction } = require('@solana/web3.js');
const { createMint, getOrCreateAssociatedTokenAccount, mintTo, freezeAccount, setAuthority, AuthorityType } = require('@solana/spl-token');

const TOKEN_METADATA_PROGRAM_ID = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s');

function getMintKeypair() {
  const raw = process.env.AGENTID_MINT_KEYPAIR;
  if (!raw) throw new Error('AGENTID_MINT_KEYPAIR not configured');
  const arr = JSON.parse(raw);
  return Keypair.fromSecretKey(Uint8Array.from(arr));
}

function createMetadataInstruction(metadataAccount, mint, mintAuthority, payer, updateAuthority, name, symbol, uri) {
  const nameBytes = Buffer.from(name.slice(0, 32));
  const symbolBytes = Buffer.from(symbol.slice(0, 10));
  const uriBytes = Buffer.from(uri.slice(0, 200));

  const buf = Buffer.alloc(1 + 4 + nameBytes.length + 4 + symbolBytes.length + 4 + uriBytes.length + 2 + 1 + 1 + 1 + 2 + 1 + 1 + 1);
  let offset = 0;
  buf[offset++] = 33;
  buf.writeUInt32LE(nameBytes.length, offset); offset += 4;
  nameBytes.copy(buf, offset); offset += nameBytes.length;
  buf.writeUInt32LE(symbolBytes.length, offset); offset += 4;
  symbolBytes.copy(buf, offset); offset += symbolBytes.length;
  buf.writeUInt32LE(uriBytes.length, offset); offset += 4;
  uriBytes.copy(buf, offset); offset += uriBytes.length;
  buf.writeUInt16LE(0, offset); offset += 2;
  buf[offset++] = 0;
  buf[offset++] = 0;
  buf[offset++] = 0;
  buf[offset++] = 1;
  buf[offset++] = 0;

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

function getMetadataAddress(mint) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from('metadata'), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    TOKEN_METADATA_PROGRAM_ID
  )[0];
}

async function mintSoulboundNFT(connection, payer, recipientWallet, name, metadataUri) {
  const recipient = new PublicKey(recipientWallet);

  const mint = await createMint(connection, payer, payer.publicKey, payer.publicKey, 0);
  const ata = await getOrCreateAssociatedTokenAccount(connection, payer, mint, recipient);
  await mintTo(connection, payer, mint, ata.address, payer, 1);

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

  await freezeAccount(connection, payer, ata.address, mint, payer);
  await setAuthority(connection, payer, mint, payer, AuthorityType.FreezeAccount, null);
  await setAuthority(connection, payer, mint, payer, AuthorityType.MintTokens, null);

  return {
    mint: mint.toBase58(),
    tokenAccount: ata.address.toBase58(),
    metadataTx: metaSig,
    soulbound: true,
  };
}

module.exports = {
  getMintKeypair,
  mintSoulboundNFT,
};
