// Kirim — frontend demo (halaman statis, Stellar testnet saja).
// Semua baca lewat RPC testnet. Transaksi HANYA dibuat saat pengguna menekan
// tombol dan ditandatangani sendiri lewat Freighter — halaman ini tidak pernah
// memegang, membaca, atau memakai kunci rahasia apa pun.
(function () {
  'use strict';

  var RPC_URL = 'https://soroban-testnet.stellar.org';
  var HORIZON_URL = 'https://horizon-testnet.stellar.org';
  var NETWORK_PASSPHRASE = StellarSdk.Networks.TESTNET;
  var CONTRACT_ID = 'CB4E34S3KBOEQR67Z4AIUTT7G3R3OWWNPYEIYYJ2KGYACLAGPXSBL6QY';
  var KUSD_ISSUER = 'GCXOUJLGZ2TBWTYLQEL3JY5UP7LTANJ4YUCOQ2SEWUC47T4WMC3XNRP6';
  var DECIMALS = 7;
  var STROOPS_PER_UNIT = 10000000; // 10^7

  var server = new StellarSdk.rpc.Server(RPC_URL);
  var connectedAccount = null; // kunci publik Freighter yang terhubung

  function $(id) { return document.getElementById(id); }
  function log(msg) {
    var el = $('log');
    var time = new Date().toLocaleTimeString('id-ID');
    el.textContent += '[' + time + '] ' + msg + '\n';
    el.scrollTop = el.scrollHeight;
  }
  function fmtIDR(n) {
    return 'Rp ' + Number(n).toLocaleString('id-ID');
  }
  function fmtKusd(stroops) {
    var v = typeof stroops === 'bigint' ? stroops : BigInt(String(stroops));
    var whole = v / BigInt(STROOPS_PER_UNIT);
    var frac = v % BigInt(STROOPS_PER_UNIT);
    var fracStr = frac.toString().padStart(DECIMALS, '0').replace(/0+$/, '');
    return whole.toString() + (fracStr ? '.' + fracStr : '');
  }
  function shortAddr(a) { return a ? a.slice(0, 6) + '…' + a.slice(-4) : ''; }
  function normalizeStatus(s) {
    if (Array.isArray(s)) return s[0];
    if (s && typeof s === 'object') return s.tag || s.value || JSON.stringify(s);
    return String(s);
  }
  // "5.25" KUSD -> 52500000n stroop, tanpa galat float.
  function parseAmountToStroops(text) {
    var parts = String(text).trim().split('.');
    if (parts.length > 2 || !/^\d+$/.test(parts[0])) throw new Error('Jumlah tidak valid.');
    var frac = (parts[1] || '').padEnd(DECIMALS, '0').slice(0, DECIMALS);
    if (parts[1] && parts[1].length > DECIMALS) throw new Error('Maksimal 7 desimal.');
    return BigInt(parts[0]) * BigInt(STROOPS_PER_UNIT) + BigInt(frac || '0');
  }

  // ---- Baca kontrak (read-only, simulasi) ----
  async function callRead(fnName, args) {
    var source = new StellarSdk.Account(
      connectedAccount || 'GDHLUILJ2H6U36JZ72EEV5NXEKNHSFUQJSFCJ4AKQXYDEMMZJAQDI65J',
      '0'
    );
    var contract = new StellarSdk.Contract(CONTRACT_ID);
    var tx = new StellarSdk.TransactionBuilder(source, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(contract.call(fnName, ...args))
      .setTimeout(30)
      .build();
    var sim = await server.simulateTransaction(tx);
    if (StellarSdk.rpc.Api.isSimulationSuccess(sim)) {
      return StellarSdk.scValToNative(sim.result.retval);
    }
    throw new Error('Simulasi ' + fnName + ' gagal.');
  }

  async function loadEscrows() {
    var listEl = $('escrow-list');
    var rows = [];
    var id = 0;
    while (id < 100) {
      try {
        var esc = await callRead('get', [StellarSdk.nativeToScVal(id, { type: 'u64' })]);
        var idr = null;
        try {
          idr = await callRead('idr_value', [StellarSdk.nativeToScVal(id, { type: 'u64' })]);
        } catch (e) { /* idr_value gagal: tampilkan tanpa nilai IDR */ }
        rows.push({ esc: esc, idr: idr });
        id++;
      } catch (e) {
        // id pertama gagal = kemungkinan galat jaringan/RPC, bukan akhir daftar.
        if (id === 0) log('Gagal membaca escrow 0 dari kontrak: ' + e.message);
        break; // id tidak ditemukan -> akhir daftar
      }
    }
    if (rows.length === 0) {
      listEl.innerHTML = '<p class="hint">Belum ada escrow di kontrak ini.</p>';
      return;
    }
    var html = '<table><thead><tr><th>ID</th><th>Pengirim</th><th>Penerima</th><th>Jumlah</th><th>IDR</th><th>Status</th><th>Aksi</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var esc = r.esc;
      var status = normalizeStatus(esc.status);
      var idrText = r.idr === null ? '—' : fmtIDR(r.idr.toString());
      var actions = '';
      if (status === 'Active') {
        if (connectedAccount && connectedAccount === esc.receiver) {
          actions += '<button data-action="release" data-id="' + esc.id + '">Terima</button> ';
        }
        if (connectedAccount && connectedAccount === esc.sender) {
          actions += '<button data-action="cancel" data-id="' + esc.id + '" class="danger">Batal</button>';
        }
        if (!actions) actions = '<span class="hint">—</span>';
      } else {
        actions = '<span class="hint">—</span>';
      }
      html += '<tr><td>' + esc.id + '</td>'
        + '<td class="addr" title="' + esc.sender + '">' + shortAddr(esc.sender) + '</td>'
        + '<td class="addr" title="' + esc.receiver + '">' + shortAddr(esc.receiver) + '</td>'
        + '<td>' + fmtKusd(esc.amount) + ' KUSD</td>'
        + '<td>' + idrText + '</td>'
        + '<td><span class="status ' + status + '">' + status + '</span></td>'
        + '<td>' + actions + '</td></tr>';
    });
    html += '</tbody></table>';
    listEl.innerHTML = html;
    listEl.querySelectorAll('button[data-action]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var action = btn.getAttribute('data-action');
        var escId = btn.getAttribute('data-id');
        if (action === 'release') doRelease(escId);
        if (action === 'cancel') doCancel(escId);
      });
    });
    log('Daftar escrow dimuat: ' + rows.length + ' item (id 0..' + (rows.length - 1) + ').');
  }

  // ---- Tulis kontrak (butuh Freighter) ----
  // Freighter 5.x TIDAK lagi menyuntikkan window.freighter ke halaman:
  // halaman memakai pustaka @stellar/freighter-api (vendor/freighter-api.min.js,
  // UMD global window.freighterApi) yang berbicara ke ekstensi lewat
  // postMessage. Cabang window.freighter dipertahankan untuk Freighter lama.
  function freighter() {
    if (window.freighterApi) return window.freighterApi;
    if (window.freighter) return window.freighter;
    return null;
  }
  function showCliFallback() {
    $('cli-panel').classList.remove('hidden');
    $('cli-commands').textContent =
      '# Deposit (kirim & kunci dana)\n'
      + 'stellar contract invoke --id ' + CONTRACT_ID + ' --source <IDENTITAS> --network testnet -- deposit \\\n'
      + '  --sender <ALAMAT_PENGIRIM> --receiver <ALAMAT_PENERIMA> \\\n'
      + '  --amount <JUMLAH_STROOP> --idr-rate <KURS>\n\n'
      + '# Terima (penerima mengonfirmasi, dana lepas)\n'
      + 'stellar contract invoke --id ' + CONTRACT_ID + ' --source <IDENTITAS> --network testnet -- release --id <ID_ESCROW>\n\n'
      + '# Batal (pengirim membatalkan, dana kembali)\n'
      + 'stellar contract invoke --id ' + CONTRACT_ID + ' --source <IDENTITAS> --network testnet -- cancel --id <ID_ESCROW>\n\n'
      + '# Keterangan: 1 KUSD = 10.000.000 stroop. Identitas testnet harus sudah\n'
      + '# didanai (stellar keys fund <IDENTITAS> --network testnet) dan memegang KUSD.';
    log('Freighter tidak terdeteksi — menampilkan instruksi CLI sebagai fallback.');
  }

  async function buildAndSign(fnName, args) {
    var api = freighter();
    if (!api) { showCliFallback(); throw new Error('Freighter tidak terdeteksi.'); }
    if (!connectedAccount) throw new Error('Hubungkan Freighter dulu.');
    var account = await server.getAccount(connectedAccount);
    var contract = new StellarSdk.Contract(CONTRACT_ID);
    var tx = new StellarSdk.TransactionBuilder(account, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(contract.call(fnName, ...args))
      .setTimeout(120)
      .build();
    var prepared = server.prepareTransaction
      ? await server.prepareTransaction(tx)
      : await server.assembleTransaction(tx);
    log('Transaksi ' + fnName + ' disiapkan — menunggu tanda tangan di Freighter…');
    var signed = await api.signTransaction(prepared.toXDR(), {
      networkPassphrase: NETWORK_PASSPHRASE,
    });
    if (signed && signed.error) {
      throw new Error('Freighter menolak/membatalkan tanda tangan: ' + (signed.error.message || JSON.stringify(signed.error)));
    }
    var signedXdr = typeof signed === 'string' ? signed : signed.signedTxXdr;
    if (!signedXdr) throw new Error('Freighter tidak mengembalikan transaksi bertanda tangan.');
    return StellarSdk.TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE);
  }

  async function sendAndWait(tx, label) {
    var res = await server.sendTransaction(tx);
    if (res.status === 'ERROR') {
      throw new Error('Pengiriman gagal: ' + JSON.stringify(res.errorResult || res));
    }
    log(label + ' terkirim, hash ' + res.hash + ' — menunggu konfirmasi…');
    var deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      var got = await server.getTransaction(res.hash);
      if (got.status === 'SUCCESS') { log(label + ' BERHASIL (ledger ' + got.ledger + ').'); return got; }
      if (got.status === 'FAILED') { throw new Error(label + ' GAGAL di ledger: ' + JSON.stringify(got.resultXdr || got)); }
      await new Promise(function (r) { setTimeout(r, 2000); });
    }
    throw new Error(label + ' belum terkonfirmasi setelah 60 detik (hash ' + res.hash + ').');
  }

  async function doDeposit(e) {
    e.preventDefault();
    var receiver = $('receiver').value.trim();
    var amountText = $('amount').value.trim();
    var rateText = $('rate').value.trim();
    try {
      if (!/^G[A-Z2-7]{55}$/.test(receiver)) throw new Error('Alamat penerima tidak valid (harus 56 karakter, diawali G).');
      var stroops = parseAmountToStroops(amountText);
      if (stroops <= 0n) throw new Error('Jumlah harus lebih dari 0.');
      var rate = BigInt(rateText);
      if (rate <= 0n) throw new Error('Kurs harus lebih dari 0.');
      var btn = $('btn-deposit');
      btn.disabled = true;
      log('Deposit: ' + fmtKusd(stroops) + ' KUSD ke ' + shortAddr(receiver) + ' @ kurs ' + rate + '…');
      var tx = await buildAndSign('deposit', [
        new StellarSdk.Address(connectedAccount).toScVal(),
        new StellarSdk.Address(receiver).toScVal(),
        StellarSdk.nativeToScVal(stroops, { type: 'i128' }),
        StellarSdk.nativeToScVal(rate, { type: 'i128' }),
      ]);
      await sendAndWait(tx, 'Deposit');
      log('Deposit selesai. Muat ulang daftar escrow untuk melihat id barunya.');
      btn.disabled = false;
      await loadEscrows();
    } catch (err) {
      $('btn-deposit').disabled = false;
      log('Deposit GAGAL: ' + err.message);
      alert('Deposit gagal: ' + err.message);
    }
  }

  async function doRelease(escId) {
    try {
      log('Release escrow ' + escId + '…');
      var tx = await buildAndSign('release', [StellarSdk.nativeToScVal(Number(escId), { type: 'u64' })]);
      await sendAndWait(tx, 'Release escrow ' + escId);
      await loadEscrows();
    } catch (err) {
      log('Release GAGAL: ' + err.message);
      alert('Release gagal: ' + err.message);
    }
  }

  async function doCancel(escId) {
    if (!confirm('Batalkan escrow ' + escId + '? Dana kembali ke pengirim.')) return;
    try {
      log('Cancel escrow ' + escId + '…');
      var tx = await buildAndSign('cancel', [StellarSdk.nativeToScVal(Number(escId), { type: 'u64' })]);
      await sendAndWait(tx, 'Cancel escrow ' + escId);
      await loadEscrows();
    } catch (err) {
      log('Cancel GAGAL: ' + err.message);
      alert('Cancel gagal: ' + err.message);
    }
  }

  // ---- Dompet & saldo ----
  async function connectWallet() {
    var api = freighter();
    if (!api) { showCliFallback(); alert('Freighter tidak terdeteksi. Lihat instruksi CLI di bawah.'); return; }
    try {
      var pubkey;
      if (api.requestAccess) {
        // @stellar/freighter-api v6: requestAccess() -> { address, error? }
        // (juga memunculkan prompt izin Freighter bila situs belum diizinkan).
        var res = await api.requestAccess();
        if (res && res.error) throw new Error(res.error.message || JSON.stringify(res.error));
        pubkey = res && res.address;
      } else if (api.getPublicKey) {
        // Freighter lama (window.freighter): getPublicKey() mengembalikan string.
        pubkey = await api.getPublicKey();
      } else if (api.getAddress) {
        var res2 = await api.getAddress();
        if (res2 && res2.error) throw new Error(res2.error.message || JSON.stringify(res2.error));
        pubkey = res2 && res2.address;
      } else {
        throw new Error('API Freighter tidak menyediakan requestAccess/getPublicKey.');
      }
      if (!pubkey) throw new Error('Freighter tidak mengembalikan alamat akun.');
      connectedAccount = pubkey;
      $('wallet-status').textContent = 'Terhubung: ' + pubkey;
      log('Freighter terhubung: ' + pubkey);
      await loadBalance(pubkey);
      await loadEscrows();
    } catch (err) {
      log('Gagal menghubungkan Freighter: ' + err.message);
    }
  }

  async function loadBalance(pubkey) {
    try {
      var res = await fetch(HORIZON_URL + '/accounts/' + pubkey);
      if (!res.ok) { $('wallet-balance').textContent = 'Saldo: akun belum ada di testnet.'; return; }
      var data = await res.json();
      var kusd = (data.balances || []).find(function (b) {
        return b.asset_code === 'KUSD' && b.asset_issuer === KUSD_ISSUER;
      });
      $('wallet-balance').textContent = kusd
        ? 'Saldo KUSD: ' + kusd.balance
        : 'Saldo KUSD: 0 (akun ini belum memegang KUSD)';
    } catch (e) {
      $('wallet-balance').textContent = 'Saldo: gagal dibaca (' + e.message + ')';
    }
  }

  function updateEstimate() {
    try {
      var stroops = parseAmountToStroops($('amount').value.trim() || '0');
      var rate = BigInt($('rate').value.trim() || '0');
      var idr = (stroops * rate) / BigInt(STROOPS_PER_UNIT);
      $('estimate').textContent = fmtIDR(idr.toString());
    } catch (e) {
      $('estimate').textContent = '—';
    }
  }

  // ---- Init ----
  $('contract-id').textContent = CONTRACT_ID;
  $('form-kirim').addEventListener('submit', doDeposit);
  $('btn-connect').addEventListener('click', connectWallet);
  $('btn-refresh').addEventListener('click', loadEscrows);
  $('amount').addEventListener('input', updateEstimate);
  $('rate').addEventListener('input', updateEstimate);
  // Deteksi Freighter lewat pustaka (isConnected, timeout 2 dtk bila ekstensi
  // tidak ada) — bukan lewat ada/tidaknya global, karena pustaka selalu ada
  // sesudah dimuat walau ekstensinya tidak terpasang.
  (function detectFreighter() {
    var api = freighter();
    if (!api) { showCliFallback(); return; }
    if (typeof api.isConnected === 'function') {
      api.isConnected().then(function (r) {
        if (!r || !r.isConnected) showCliFallback();
        else log('Freighter terdeteksi (ekstensi terhubung).');
      }).catch(function () { showCliFallback(); });
    }
  })();
  updateEstimate();
  loadEscrows().catch(function (e) { log('Gagal memuat escrow: ' + e.message); });
})();
