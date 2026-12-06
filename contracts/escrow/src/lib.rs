//! Kirim — kontrak escrow remitansi mini (Soroban, Stellar testnet).
//!
//! Alur: pengirim `deposit` dana (USDC) untuk satu penerima, beserta snapshot
//! kurs IDR saat deposit. Dana berstatus `Active` (terkunci) sampai penerima
//! memanggil `release` (konfirmasi terima) atau pengirim memanggil `cancel`
//! (dana kembali ke pengirim).
//!
//! Satuan:
//! - `amount`: stroop USDC — 1 USDC = 10_000_000 unit (7 desimal, seperti
//!   aset Stellar).
//! - `idr_rate`: kurs snapshot dalam IDR utuh per 1 USDC (mis. 16500).
//! - `idr_value`: perkiraan nilai rupiah = amount * idr_rate / 10_000_000.
//!
//! v2 (6 Des 2026, fase bangun 10–13 Des dimajukan): `deposit`/`release`/
//! `cancel` memindahkan token sungguhan lewat Stellar Asset Contract.
//! Alamat token disimpan di instance storage lewat `init(admin, token)`
//! sekali saat deploy — ganti aset testnet = deploy ulang dengan alamat
//! token berbeda, tanpa ubah logika. v1 (prep, tanpa transfer token) tetap
//! hidup di testnet sebagai bukti prep:
//! `CCIB3AUESQGOVZKD3CZGRGJ6OEWIARHHAOWYZPHFWFYDBX2T3S5TZYBK`.

#![no_std]
use soroban_sdk::{contract, contractimpl, contracttype, token::TokenClient, Address, Env};

/// Status satu escrow.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum EscrowStatus {
    /// Dana terkunci, menunggu konfirmasi penerima atau pembatalan pengirim.
    Active,
    /// Penerima mengonfirmasi — dana lepas ke penerima.
    Released,
    /// Pengirim membatalkan sebelum rilis — dana kembali ke pengirim.
    Cancelled,
}

/// Satu pengiriman remitansi.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Escrow {
    /// Nomor urut escrow (0, 1, 2, ...).
    pub id: u64,
    /// Alamat pengirim (yang mendeposit).
    pub sender: Address,
    /// Alamat penerima di Indonesia.
    pub receiver: Address,
    /// Jumlah dalam stroop USDC (1 USDC = 10_000_000).
    pub amount: i128,
    /// Snapshot kurs IDR per 1 USDC saat deposit (IDR utuh, mis. 16500).
    pub idr_rate: i128,
    /// Status saat ini.
    pub status: EscrowStatus,
}

const COUNTER_KEY: &str = "counter";
const ADMIN_KEY: &str = "admin";
const TOKEN_KEY: &str = "token";

fn next_id(env: &Env) -> u64 {
    let id: u64 = env.storage().instance().get(&COUNTER_KEY).unwrap_or(0);
    env.storage().instance().set(&COUNTER_KEY, &(id + 1));
    id
}

fn load(env: &Env, id: u64) -> Escrow {
    env.storage()
        .persistent()
        .get(&id)
        .unwrap_or_else(|| panic!("escrow tidak ditemukan: {}", id))
}

fn save(env: &Env, escrow: &Escrow) {
    env.storage().persistent().set(&escrow.id, escrow);
}

/// Ambil client token yang disimpan saat `init`; panic bila belum di-init.
fn token_client(env: &Env) -> TokenClient<'_> {
    let token: Address = env
        .storage()
        .instance()
        .get(&TOKEN_KEY)
        .unwrap_or_else(|| panic!("kontrak belum di-init: panggil init(admin, token) dulu"));
    TokenClient::new(env, &token)
}

#[contract]
pub struct EscrowContract;

#[contractimpl]
impl EscrowContract {
    /// Sekali saat deploy: simpan admin (deployer) + alamat token (SAC).
    /// Panic bila sudah pernah di-init — tidak ada upgrade/pengubahan token.
    pub fn init(env: Env, admin: Address, token: Address) {
        if env.storage().instance().has(&TOKEN_KEY) {
            panic!("sudah diinisialisasi");
        }
        env.storage().instance().set(&ADMIN_KEY, &admin);
        env.storage().instance().set(&TOKEN_KEY, &token);
    }

    /// Pengirim mengunci dana untuk penerima, beserta snapshot kurs IDR.
    /// Menarik `amount` token sungguhan dari pengirim ke kontrak.
    /// Mengembalikan id escrow yang baru dibuat.
    pub fn deposit(env: Env, sender: Address, receiver: Address, amount: i128, idr_rate: i128) -> u64 {
        sender.require_auth();
        if amount <= 0 {
            panic!("amount harus > 0");
        }
        if idr_rate <= 0 {
            panic!("idr_rate harus > 0");
        }
        if sender == receiver {
            panic!("pengirim dan penerima tidak boleh sama");
        }
        let token = token_client(&env);
        let contract_addr = env.current_contract_address();
        // Cek selisih saldo (defensif, per SAC-INTEGRATION-DESIGN.md butir 5):
        // token yang berbohong soal transfer akan ketahuan di sini; bila cek
        // gagal, panic me-rollback seluruh transaksi termasuk transfernya.
        let before = token.balance(&contract_addr);
        token.transfer(&sender, &contract_addr, &amount);
        let after = token.balance(&contract_addr);
        if after - before != amount {
            panic!("transfer token tidak sesuai amount");
        }
        let id = next_id(&env);
        let escrow = Escrow {
            id,
            sender,
            receiver,
            amount,
            idr_rate,
            status: EscrowStatus::Active,
        };
        save(&env, &escrow);
        id
    }

    /// Penerima mengonfirmasi terima — dana lepas ke penerima
    /// (status Active -> Released).
    /// Hanya penerima yang tercatat yang boleh memanggil. Guard status
    /// dicek SEBELUM transfer, jadi rilis ganda tidak pernah memindahkan
    /// dana kedua kalinya.
    pub fn release(env: Env, id: u64) {
        let mut escrow = load(&env, id);
        escrow.receiver.require_auth();
        if escrow.status != EscrowStatus::Active {
            panic!("escrow tidak aktif, tidak bisa dirilis");
        }
        let token = token_client(&env);
        token.transfer(&env.current_contract_address(), &escrow.receiver, &escrow.amount);
        escrow.status = EscrowStatus::Released;
        save(&env, &escrow);
    }

    /// Pengirim membatalkan sebelum rilis — dana kembali ke pengirim
    /// (Active -> Cancelled). Hanya pengirim yang tercatat yang boleh
    /// memanggil. Guard status dicek SEBELUM transfer.
    pub fn cancel(env: Env, id: u64) {
        let mut escrow = load(&env, id);
        escrow.sender.require_auth();
        if escrow.status != EscrowStatus::Active {
            panic!("escrow tidak aktif, tidak bisa dibatalkan");
        }
        let token = token_client(&env);
        token.transfer(&env.current_contract_address(), &escrow.sender, &escrow.amount);
        escrow.status = EscrowStatus::Cancelled;
        save(&env, &escrow);
    }

    /// Baca satu escrow berdasarkan id.
    pub fn get(env: Env, id: u64) -> Escrow {
        load(&env, id)
    }

    /// Perkiraan nilai rupiah escrow ini (amount * idr_rate / 10_000_000).
    pub fn idr_value(env: Env, id: u64) -> i128 {
        let escrow = load(&env, id);
        escrow.amount * escrow.idr_rate / 10_000_000
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::token::StellarAssetClient;
    use soroban_sdk::IntoVal;
    use soroban_sdk::{testutils::MockAuth, testutils::MockAuthInvoke, Env};

    fn setup() -> (
        Env,
        EscrowContractClient<'static>,
        TokenClient<'static>,
        Address,
        Address,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        // Token mock: Stellar Asset Contract bawaan testutils.
        let token_contract = env.register_stellar_asset_contract_v2(admin.clone());
        let token = TokenClient::new(&env, &token_contract.address());
        let asset_client = StellarAssetClient::new(&env, &token_contract.address());
        let contract_id = env.register(EscrowContract, ());
        let client = EscrowContractClient::new(&env, &contract_id);
        client.init(&admin, &token_contract.address());
        let sender = Address::generate(&env);
        let receiver = Address::generate(&env);
        // Pengirim dibekali 1.000 token mock (1.000 * 10^7 stroop).
        asset_client.mint(&sender, &1_000_000_000);
        (env, client, token, sender, receiver)
    }

    #[test]
    fn deposit_creates_active_escrow_with_snapshot() {
        let (_env, client, _token, sender, receiver) = setup();
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        assert_eq!(id, 0);
        let e = client.get(&0);
        assert_eq!(e.sender, sender);
        assert_eq!(e.receiver, receiver);
        assert_eq!(e.amount, 50_000_000);
        assert_eq!(e.idr_rate, 16500);
        assert_eq!(e.status, EscrowStatus::Active);
    }

    #[test]
    fn deposit_ids_increment() {
        let (_env, client, _token, sender, receiver) = setup();
        assert_eq!(client.deposit(&sender, &receiver, &10_000_000, &16000), 0);
        assert_eq!(client.deposit(&sender, &receiver, &20_000_000, &17000), 1);
        assert_eq!(client.deposit(&sender, &receiver, &30_000_000, &16500), 2);
    }

    #[test]
    #[should_panic(expected = "amount harus > 0")]
    fn deposit_rejects_zero_amount() {
        let (_env, client, _token, sender, receiver) = setup();
        client.deposit(&sender, &receiver, &0, &16500);
    }

    #[test]
    #[should_panic(expected = "amount harus > 0")]
    fn deposit_rejects_negative_amount() {
        let (_env, client, _token, sender, receiver) = setup();
        client.deposit(&sender, &receiver, &-5_000_000, &16500);
    }

    #[test]
    #[should_panic(expected = "idr_rate harus > 0")]
    fn deposit_rejects_zero_rate() {
        let (_env, client, _token, sender, receiver) = setup();
        client.deposit(&sender, &receiver, &10_000_000, &0);
    }

    #[test]
    #[should_panic(expected = "pengirim dan penerima tidak boleh sama")]
    fn deposit_rejects_same_sender_receiver() {
        let (_env, client, _token, sender, _receiver) = setup();
        client.deposit(&sender, &sender, &10_000_000, &16500);
    }

    #[test]
    fn release_by_receiver_flips_to_released() {
        let (env, client, _token, sender, receiver) = setup();
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        // Otorisasi eksplisit: hanya penerima yang boleh merilis.
        env.mock_auths(&[MockAuth {
            address: &receiver,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "release",
                args: (id,).into_val(&env),
                sub_invokes: &[],
            },
        }]);
        client.release(&id);
        assert_eq!(client.get(&id).status, EscrowStatus::Released);
    }

    #[test]
    #[should_panic]
    fn release_by_sender_fails() {
        let (env, client, _token, sender, receiver) = setup();
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        // Pengirim mencoba merilis — otorisasi penerima tidak ada.
        env.mock_auths(&[MockAuth {
            address: &sender,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "release",
                args: (id,).into_val(&env),
                sub_invokes: &[],
            },
        }]);
        client.release(&id);
    }

    #[test]
    #[should_panic(expected = "escrow tidak aktif")]
    fn release_twice_fails() {
        let (_env, client, _token, sender, receiver) = setup();
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        client.release(&id);
        client.release(&id);
    }

    #[test]
    #[should_panic(expected = "escrow tidak aktif")]
    fn release_after_cancel_fails() {
        let (_env, client, _token, sender, receiver) = setup();
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        client.cancel(&id);
        client.release(&id);
    }

    #[test]
    fn cancel_by_sender_flips_to_cancelled() {
        let (env, client, _token, sender, receiver) = setup();
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        env.mock_auths(&[MockAuth {
            address: &sender,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "cancel",
                args: (id,).into_val(&env),
                sub_invokes: &[],
            },
        }]);
        client.cancel(&id);
        assert_eq!(client.get(&id).status, EscrowStatus::Cancelled);
    }

    #[test]
    #[should_panic]
    fn cancel_by_receiver_fails() {
        let (env, client, _token, sender, receiver) = setup();
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        env.mock_auths(&[MockAuth {
            address: &receiver,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "cancel",
                args: (id,).into_val(&env),
                sub_invokes: &[],
            },
        }]);
        client.cancel(&id);
    }

    #[test]
    #[should_panic(expected = "escrow tidak aktif")]
    fn cancel_after_release_fails() {
        let (_env, client, _token, sender, receiver) = setup();
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        client.release(&id);
        client.cancel(&id);
    }

    #[test]
    fn idr_value_computes_correctly() {
        let (_env, client, _token, sender, receiver) = setup();
        // 5 USDC * 16.500 IDR = 82.500 IDR
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        assert_eq!(client.idr_value(&id), 82500);
    }

    #[test]
    #[should_panic(expected = "escrow tidak ditemukan")]
    fn get_unknown_id_fails() {
        let (_env, client, _token, _sender, _receiver) = setup();
        client.get(&99);
    }

    // ---- Tes baru v2: perpindahan token sungguhan (mock SAC) ----

    #[test]
    fn deposit_moves_tokens_to_contract() {
        let (_env, client, token, sender, receiver) = setup();
        assert_eq!(token.balance(&sender), 1_000_000_000);
        assert_eq!(token.balance(&client.address), 0);
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        assert_eq!(id, 0);
        assert_eq!(token.balance(&sender), 950_000_000);
        assert_eq!(token.balance(&client.address), 50_000_000);
    }

    #[test]
    fn release_moves_tokens_to_receiver() {
        let (_env, client, token, sender, receiver) = setup();
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        assert_eq!(token.balance(&receiver), 0);
        client.release(&id);
        assert_eq!(token.balance(&receiver), 50_000_000);
        assert_eq!(token.balance(&client.address), 0);
        assert_eq!(token.balance(&sender), 950_000_000);
    }

    #[test]
    fn cancel_returns_tokens_to_sender() {
        let (_env, client, token, sender, receiver) = setup();
        let id = client.deposit(&sender, &receiver, &50_000_000, &16500);
        client.cancel(&id);
        assert_eq!(token.balance(&sender), 1_000_000_000);
        assert_eq!(token.balance(&client.address), 0);
        assert_eq!(token.balance(&receiver), 0);
    }

    #[test]
    #[should_panic]
    fn deposit_fails_when_sender_balance_insufficient() {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let token_contract = env.register_stellar_asset_contract_v2(admin.clone());
        let asset_client = StellarAssetClient::new(&env, &token_contract.address());
        let contract_id = env.register(EscrowContract, ());
        let client = EscrowContractClient::new(&env, &contract_id);
        client.init(&admin, &token_contract.address());
        let sender = Address::generate(&env);
        let receiver = Address::generate(&env);
        // Pengirim hanya punya 1 token, deposit meminta 5 token.
        asset_client.mint(&sender, &10_000_000);
        client.deposit(&sender, &receiver, &50_000_000, &16500);
    }

    #[test]
    #[should_panic(expected = "sudah diinisialisasi")]
    fn init_twice_fails() {
        let (env, client, _token, _sender, _receiver) = setup();
        let admin = Address::generate(&env);
        let token_contract = env.register_stellar_asset_contract_v2(admin.clone());
        client.init(&admin, &token_contract.address());
    }
}
