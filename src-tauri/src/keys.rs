//! A protected vault's data key and its two slots: the same random key,
//! wrapped once by the password and once by the recovery key. Changing either
//! rewraps the key and rewrites no data.

use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::crypto::{self, derive_key, random_salt, KdfParams, Key, SALT_LEN};
use crate::error::{Code, CoreError, Result};

pub const WRONG_PASSWORD: &str = "Wrong password.";
pub const WRONG_RECOVERY_KEY: &str = "That recovery key does not open this vault.";

/// Crockford's base32: no I, L, O or U, so a key read aloud is not misheard.
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/// Argon2 asked for more than this (1 GiB, ten passes) is a `vault.json`
/// someone edited to stall the app; for less than the floor, one edited to
/// make a password cheap to guess. The floor is the least OWASP gives for
/// Argon2id, under everything the app has ever written.
const MAX_M_COST: u32 = 1 << 20;
const MAX_T_COST: u32 = 10;
const MAX_P_COST: u32 = 16;
const MIN_M_COST: u32 = 19 * 1024;
const MIN_T_COST: u32 = 2;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Slot {
    /// Hex: the salt the wrapping key is derived with.
    pub salt: String,
    /// Hex: nonce, then the data key's ciphertext and tag.
    pub wrapped: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Slots {
    pub password: Slot,
    pub recovery: Slot,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 || !s.is_ascii() {
        return None;
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).ok())
        .collect()
}

/// The slot's name and its vault are bound to the wrap, so a slot cannot be
/// copied into another vault's description or passed off as the other slot.
fn aad(vault: &str, slot: &str) -> Vec<u8> {
    format!("wnotes slot\n{vault}\n{slot}").into_bytes()
}

fn kdf_error() -> CoreError {
    CoreError::damaged("The vault asks for key settings this app cannot use.")
}

/// The parameters come from a file anyone could have edited: checked before
/// Argon2 is asked for that much memory. `own` is what this app writes:
/// nothing under it is taken, or under the floor when that is less (which
/// only a test's cheap settings are).
pub fn check_kdf(kdf: &KdfParams, own: &KdfParams) -> Result<()> {
    let memory = MIN_M_COST.min(own.m_cost)..=MAX_M_COST;
    let passes = MIN_T_COST.min(own.t_cost)..=MAX_T_COST;
    if memory.contains(&kdf.m_cost) && passes.contains(&kdf.t_cost) && (1..=MAX_P_COST).contains(&kdf.p_cost) {
        return Ok(());
    }
    Err(kdf_error())
}

fn wrap(data_key: &Key, secret: &str, kdf: &KdfParams, vault: &str, slot: &str) -> Result<Slot> {
    let salt = random_salt();
    let wrapping = derive_key(secret, &salt, kdf).map_err(|_| kdf_error())?;
    let wrapped = crypto::seal(&wrapping, &aad(vault, slot), data_key.as_ref())
        .map_err(|_| CoreError::new(Code::Io, "Could not protect the vault's key."))?;
    Ok(Slot {
        salt: hex(&salt),
        wrapped: hex(&wrapped),
    })
}

fn unwrap(
    slot: &Slot,
    secret: &str,
    kdf: &KdfParams,
    vault: &str,
    name: &str,
    refusal: &str,
) -> Result<Key> {
    let unreadable = || CoreError::damaged("The vault's description is damaged.");
    // The caps, whoever calls: the library checks the floor against its own settings first.
    check_kdf(kdf, kdf)?;
    let salt: [u8; SALT_LEN] = unhex(&slot.salt)
        .and_then(|s| s.try_into().ok())
        .ok_or_else(unreadable)?;
    let wrapped = unhex(&slot.wrapped).ok_or_else(unreadable)?;
    let wrapping = derive_key(secret, &salt, kdf).map_err(|_| kdf_error())?;
    let plain = crypto::open(&wrapping, &aad(vault, name), &wrapped)
        .map_err(|_| CoreError::new(Code::WrongPassword, refusal))?;
    let mut key: Key = Zeroizing::new([0u8; 32]);
    if plain.len() != key.len() {
        return Err(unreadable());
    }
    key.copy_from_slice(&plain);
    Ok(key)
}

pub fn password_slot(data_key: &Key, password: &str, kdf: &KdfParams, vault: &str) -> Result<Slot> {
    wrap(data_key, password, kdf, vault, "password")
}

pub fn open_with_password(slot: &Slot, password: &str, kdf: &KdfParams, vault: &str) -> Result<Key> {
    unwrap(slot, password, kdf, vault, "password", WRONG_PASSWORD)
}

/// Makes a new recovery key and the slot it opens. The key is returned to be
/// shown once; nothing keeps it.
pub fn recovery_slot(
    data_key: &Key,
    kdf: &KdfParams,
    vault: &str,
) -> Result<(Slot, Zeroizing<String>)> {
    let key = new_recovery_key();
    let slot = wrap(data_key, &normalize(&key), kdf, vault, "recovery")?;
    Ok((slot, key))
}

pub fn open_with_recovery_key(
    slot: &Slot,
    typed: &str,
    kdf: &KdfParams,
    vault: &str,
) -> Result<Key> {
    unwrap(slot, &normalize(typed), kdf, vault, "recovery", WRONG_RECOVERY_KEY)
}

/// 24 characters, 120 bits from the OS, as `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`.
fn new_recovery_key() -> Zeroizing<String> {
    let mut random = Zeroizing::new([0u8; 24]);
    OsRng.fill_bytes(random.as_mut());
    let mut key = Zeroizing::new(String::with_capacity(29));
    for (i, byte) in random.iter().enumerate() {
        if i > 0 && i % 4 == 0 {
            key.push('-');
        }
        // 32 divides 256: the low five bits of a random byte are uniform.
        key.push(ALPHABET[(byte & 31) as usize] as char);
    }
    key
}

/// What a person types back: any case, with or without the dashes, and the
/// letters Crockford leaves out read as the digits they look like.
fn normalize(typed: &str) -> Zeroizing<String> {
    Zeroizing::new(
        typed
            .chars()
            .filter(|c| !c.is_whitespace() && *c != '-')
            .map(|c| match c.to_ascii_uppercase() {
                'O' => '0',
                'I' | 'L' => '1',
                other => other,
            })
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::random_key;
    use std::collections::HashSet;

    const TEST_KDF: KdfParams = KdfParams {
        m_cost: 1024,
        t_cost: 1,
        p_cost: 1,
    };

    #[test]
    fn a_recovery_key_is_six_groups_of_four_crockford_characters() {
        let key = new_recovery_key();
        let groups: Vec<&str> = key.split('-').collect();
        assert_eq!(groups.len(), 6);
        for group in groups {
            assert_eq!(group.len(), 4);
            assert!(group.bytes().all(|b| ALPHABET.contains(&b)));
        }
        let many: HashSet<String> = (0..64).map(|_| new_recovery_key().to_string()).collect();
        assert_eq!(many.len(), 64);
    }

    #[test]
    fn the_password_slot_opens_only_with_its_password() {
        let data_key = random_key();
        let slot = password_slot(&data_key, "long password", &TEST_KDF, "v").unwrap();
        let opened = open_with_password(&slot, "long password", &TEST_KDF, "v").unwrap();
        assert_eq!(opened[..], data_key[..]);
        let err = open_with_password(&slot, "another one", &TEST_KDF, "v").unwrap_err();
        assert_eq!(err.code, Code::WrongPassword);
    }

    #[test]
    fn the_recovery_key_opens_however_it_is_typed() {
        let data_key = random_key();
        let (slot, key) = recovery_slot(&data_key, &TEST_KDF, "v").unwrap();
        let typed = key.to_lowercase().replace('-', " ").replace('0', "o").replace('1', "l");
        let opened = open_with_recovery_key(&slot, &typed, &TEST_KDF, "v").unwrap();
        assert_eq!(opened[..], data_key[..]);
        let err =
            open_with_recovery_key(&slot, "0000-0000-0000-0000-0000-0000", &TEST_KDF, "v")
                .unwrap_err();
        assert_eq!(err.code, Code::WrongPassword);
    }

    #[test]
    fn a_slot_does_not_open_in_another_vault_or_as_the_other_slot() {
        let data_key = random_key();
        let slot = password_slot(&data_key, "long password", &TEST_KDF, "v").unwrap();
        assert!(open_with_password(&slot, "long password", &TEST_KDF, "other").is_err());
        assert!(open_with_recovery_key(&slot, "long password", &TEST_KDF, "v").is_err());
    }

    #[test]
    fn the_slot_holds_neither_the_key_nor_the_password() {
        let data_key = random_key();
        let slot = password_slot(&data_key, "long password", &TEST_KDF, "v").unwrap();
        assert!(!slot.wrapped.contains(&hex(&data_key[..])));
        let json = serde_json::to_string(&slot).unwrap();
        assert!(!json.contains("long password"));
    }

    #[test]
    fn a_damaged_slot_or_absurd_key_settings_are_reported_as_damage() {
        let data_key = random_key();
        let mut slot = password_slot(&data_key, "long password", &TEST_KDF, "v").unwrap();
        let huge = KdfParams {
            m_cost: u32::MAX,
            ..TEST_KDF
        };
        let err = open_with_password(&slot, "long password", &huge, "v").unwrap_err();
        assert_eq!(err.code, Code::Damaged);
        slot.salt = "zz".into();
        let err = open_with_password(&slot, "long password", &TEST_KDF, "v").unwrap_err();
        assert_eq!(err.code, Code::Damaged);
    }

    #[test]
    fn hex_round_trips() {
        assert_eq!(unhex(&hex(&[0, 1, 0xab, 0xff])).unwrap(), vec![0, 1, 0xab, 0xff]);
        assert_eq!(unhex("abc"), None);
        assert_eq!(unhex("zz"), None);
    }

    #[test]
    fn key_settings_past_the_caps_or_under_the_floor_are_refused() {
        let kdf = |m_cost, t_cost, p_cost| KdfParams { m_cost, t_cost, p_cost };
        let own = crate::crypto::DEFAULT_KDF;
        for refused in [kdf(1 << 21, 3, 4), kdf(65536, 64, 4), kdf(65536, 3, 1 << 18), kdf(65536, 3, 0), kdf(8, 1, 1), kdf(65536, 1, 4)] {
            assert_eq!(check_kdf(&refused, &own).unwrap_err().code, Code::Damaged, "{refused:?}");
        }
        for fine in [own, kdf(19 * 1024, 2, 1), kdf(1 << 20, 10, 16)] {
            check_kdf(&fine, &own).unwrap();
        }
        // A test's own cheap settings pass where they are what is written, and nothing cheaper.
        check_kdf(&TEST_KDF, &TEST_KDF).unwrap();
        assert!(check_kdf(&kdf(8, 1, 1), &TEST_KDF).is_err());
        assert!(check_kdf(&TEST_KDF, &own).is_err());
    }
}
