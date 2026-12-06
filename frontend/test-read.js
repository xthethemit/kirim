// Uji baca kontrak escrow v2 Kirim lewat RPC testnet (read-only, tanpa tanda tangan).
// Memanggil get(id) dari id 0 sampai gagal, plus idr_value(0).
// Nilai yang diharapkan (terverifikasi 6 Des 2026):
//   get 0 -> Released, get 1 -> Cancelled, idr_value 0 -> 82500
const StellarSdk = require('@stellar/stellar-sdk');

const RPC_URL = 'https://soroban-testnet.stellar.org';
const CONTRACT_ID = 'CB4E34S3KBOEQR67Z4AIUTT7G3R3OWWNPYEIYYJ2KGYACLAGPXSBL6QY';

async function callRead(server, source, fnName, args) {
  const contract = new StellarSdk.Contract(CONTRACT_ID);
  const tx = new StellarSdk.TransactionBuilder(source, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: StellarSdk.Networks.TESTNET,
  })
    .addOperation(contract.call(fnName, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationSuccess(sim)) {
    return StellarSdk.scValToNative(sim.result.retval);
  }
  throw new Error(`simulasi ${fnName} gagal: ${JSON.stringify(sim)}`);
}

async function main() {
  const server = new StellarSdk.rpc.Server(RPC_URL);
  // Sumber simulasi: kunci PUBLIK akun uji pengirim (sudah ada di testnet).
  // Tidak ada penandatanganan di sini — simulasi baca saja, tanpa kunci rahasia.
  const source = new StellarSdk.Account(
    'GDHLUILJ2H6U36JZ72EEV5NXEKNHSFUQJSFCJ4AKQXYDEMMZJAQDI65J',
    '0',
  );

  console.log('RPC:', RPC_URL);
  console.log('Kontrak:', CONTRACT_ID);
  console.log('---');

  let id = 0;
  while (true) {
    try {
      const escrow = await callRead(server, source, 'get', [
        StellarSdk.nativeToScVal(id, { type: 'u64' }),
      ]);
      console.log(`get ${id}:`, JSON.stringify(escrow, (k, v) =>
        typeof v === 'bigint' ? v.toString() : v));
      id++;
      if (id > 50) { console.log('berhenti: lebih dari 50 escrow, hentikan sapuan'); break; }
    } catch (e) {
      console.log(`get ${id}: GAGAL (${String(e.message).slice(0, 200)}) — sapuan berhenti`);
      break;
    }
  }

  try {
    const idr = await callRead(server, source, 'idr_value', [
      StellarSdk.nativeToScVal(0, { type: 'u64' }),
    ]);
    console.log('idr_value 0:', idr.toString());
  } catch (e) {
    console.log('idr_value 0: GAGAL —', String(e.message).slice(0, 200));
  }

  console.log('---');
  console.log(`Total escrow terbaca: ${id}`);
}

main().catch((e) => { console.error('FATAL:', e); process.exit(1); });
