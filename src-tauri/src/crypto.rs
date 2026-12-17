//! Cryptographic core.
//!
//! Pure function: bytes -> bytes. No disk access, no state, no knowledge of
//! what a note is. That is what makes it testable in complete isolation.

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::{
    aead::{Aead, KeyInit, Payload},
    XChaCha20Poly1305, XNonce,
};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

/// A 32-byte symmetric key. `Zeroizing` wipes it from RAM when dropped.
pub type Key = Zeroizing<[u8; 32]>;

pub const SALT_LEN: usize = 16;
pub const NONCE_LEN: usize = 24;
/// Size of the Poly1305 authentication tag.
pub const TAG_LEN: usize = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct KdfParams {
    pub m_cost: u32,
    pub t_cost: u32,
    pub p_cost: u32,
}

/// 64 MiB of memory makes a GPU attack economically unviable.
pub const DEFAULT_KDF: KdfParams = KdfParams {
    m_cost: 65536,
    t_cost: 3,
    p_cost: 4,
};

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum CryptoError {
    #[error("could not derive the key")]
    Kdf,
    #[error("could not decrypt")]
    Decrypt,
}

pub fn random_salt() -> [u8; SALT_LEN] {
    let mut b = [0u8; SALT_LEN];
    rand::thread_rng().fill_bytes(&mut b);
    b
}

pub fn random_nonce() -> [u8; NONCE_LEN] {
    let mut b = [0u8; NONCE_LEN];
    rand::thread_rng().fill_bytes(&mut b);
    b
}

pub fn derive_key(
    password: &str,
    salt: &[u8; SALT_LEN],
    p: &KdfParams,
) -> Result<Key, CryptoError> {
    let params =
        Params::new(p.m_cost, p.t_cost, p.p_cost, Some(32)).map_err(|_| CryptoError::Kdf)?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key: Key = Zeroizing::new([0u8; 32]);
    argon
        .hash_password_into(password.as_bytes(), salt, key.as_mut())
        .map_err(|_| CryptoError::Kdf)?;
    Ok(key)
}

fn cipher(key: &Key) -> XChaCha20Poly1305 {
    XChaCha20Poly1305::new(key.as_ref().into())
}

pub fn encrypt(
    key: &Key,
    nonce: &[u8; NONCE_LEN],
    plaintext: &[u8],
) -> Result<Vec<u8>, CryptoError> {
    encrypt_bound(key, nonce, b"", plaintext)
}

pub fn decrypt(
    key: &Key,
    nonce: &[u8; NONCE_LEN],
    ciphertext: &[u8],
) -> Result<Zeroizing<Vec<u8>>, CryptoError> {
    decrypt_bound(key, nonce, b"", ciphertext)
}

fn encrypt_bound(
    key: &Key,
    nonce: &[u8; NONCE_LEN],
    aad: &[u8],
    plaintext: &[u8],
) -> Result<Vec<u8>, CryptoError> {
    cipher(key)
        .encrypt(XNonce::from_slice(nonce), Payload { msg: plaintext, aad })
        .map_err(|_| CryptoError::Decrypt)
}

fn decrypt_bound(
    key: &Key,
    nonce: &[u8; NONCE_LEN],
    aad: &[u8],
    ciphertext: &[u8],
) -> Result<Zeroizing<Vec<u8>>, CryptoError> {
    cipher(key)
        .decrypt(XNonce::from_slice(nonce), Payload { msg: ciphertext, aad })
        .map(Zeroizing::new)
        .map_err(|_| CryptoError::Decrypt)
}

/// A key straight from the OS random source: never derived from a password.
pub fn random_key() -> Key {
    let mut key: Key = Zeroizing::new([0u8; 32]);
    OsRng.fill_bytes(key.as_mut());
    key
}

/// `nonce | ciphertext and tag` under a fresh nonce. `aad` is authenticated
/// with it, so the result only opens where it was sealed for.
pub fn seal(key: &Key, aad: &[u8], plaintext: &[u8]) -> Result<Vec<u8>, CryptoError> {
    let nonce = random_nonce();
    let mut out = nonce.to_vec();
    out.extend(encrypt_bound(key, &nonce, aad, plaintext)?);
    Ok(out)
}

pub fn open(key: &Key, aad: &[u8], sealed: &[u8]) -> Result<Zeroizing<Vec<u8>>, CryptoError> {
    if sealed.len() < NONCE_LEN + TAG_LEN {
        return Err(CryptoError::Decrypt);
    }
    let (nonce, ciphertext) = sealed.split_at(NONCE_LEN);
    decrypt_bound(key, nonce.try_into().expect("split at the nonce's length"), aad, ciphertext)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    /// Cheap parameters: the tests do not need 64 MiB per derivation.
    const TEST_KDF: KdfParams = KdfParams {
        m_cost: 1024,
        t_cost: 1,
        p_cost: 1,
    };

    fn key_for(pw: &str, salt: &[u8; SALT_LEN]) -> Key {
        derive_key(pw, salt, &TEST_KDF).unwrap()
    }

    #[test]
    fn round_trip_returns_original_plaintext() {
        let salt = random_salt();
        let key = key_for("correct horse", &salt);
        let nonce = random_nonce();
        let msg = b"confidential case notes";
        let ct = encrypt(&key, &nonce, msg).unwrap();
        let pt = decrypt(&key, &nonce, &ct).unwrap();
        assert_eq!(&pt[..], msg);
    }

    #[test]
    fn wrong_password_fails_to_decrypt() {
        let salt = random_salt();
        let nonce = random_nonce();
        let ct = encrypt(&key_for("right", &salt), &nonce, b"secret").unwrap();
        let result = decrypt(&key_for("wrong", &salt), &nonce, &ct);
        assert_eq!(result.err(), Some(CryptoError::Decrypt));
    }

    #[test]
    fn tampered_ciphertext_is_rejected() {
        let salt = random_salt();
        let key = key_for("pw", &salt);
        let nonce = random_nonce();
        let mut ct = encrypt(&key, &nonce, b"secret").unwrap();
        ct[0] ^= 0xFF;
        assert!(decrypt(&key, &nonce, &ct).is_err());
    }

    #[test]
    fn wrong_nonce_is_rejected() {
        let key = key_for("pw", &random_salt());
        let ct = encrypt(&key, &random_nonce(), b"secret").unwrap();
        assert!(decrypt(&key, &random_nonce(), &ct).is_err());
    }

    #[test]
    fn same_password_different_salt_yields_different_key() {
        let a = key_for("pw", &random_salt());
        let b = key_for("pw", &random_salt());
        assert_ne!(a[..], b[..]);
    }

    #[test]
    fn same_password_and_salt_is_deterministic() {
        let salt = random_salt();
        assert_eq!(key_for("pw", &salt)[..], key_for("pw", &salt)[..]);
    }

    #[test]
    fn salts_and_nonces_do_not_repeat() {
        let salts: HashSet<_> = (0..64).map(|_| random_salt()).collect();
        assert_eq!(salts.len(), 64);
        let nonces: HashSet<_> = (0..64).map(|_| random_nonce()).collect();
        assert_eq!(nonces.len(), 64);
    }

    #[test]
    fn ciphertext_is_longer_than_plaintext_by_the_auth_tag() {
        let key = key_for("pw", &random_salt());
        let ct = encrypt(&key, &random_nonce(), b"1234567890").unwrap();
        assert_eq!(ct.len(), 10 + TAG_LEN);
    }

    #[test]
    fn ciphertext_does_not_contain_the_plaintext() {
        let key = key_for("pw", &random_salt());
        let msg = b"Client meeting with Mendoza";
        let ct = encrypt(&key, &random_nonce(), msg).unwrap();
        assert!(!ct.windows(msg.len()).any(|w| w == msg));
    }

    #[test]
    fn round_trip_holds_for_many_random_payloads() {
        let key = key_for("pw", &random_salt());
        for len in [0usize, 1, 17, 333, 4096, 100_000] {
            let msg: Vec<u8> = (0..len).map(|i| (i % 251) as u8).collect();
            let nonce = random_nonce();
            let ct = encrypt(&key, &nonce, &msg).unwrap();
            assert_eq!(&decrypt(&key, &nonce, &ct).unwrap()[..], &msg[..]);
        }
    }

    #[test]
    fn default_kdf_meets_the_specified_cost() {
        assert_eq!(DEFAULT_KDF.m_cost, 65536);
        assert_eq!(DEFAULT_KDF.t_cost, 3);
        assert_eq!(DEFAULT_KDF.p_cost, 4);
    }

    #[test]
    fn a_sealed_message_opens_only_with_its_associated_data() {
        let key = random_key();
        let sealed = seal(&key, b"vault a|device 1|7", b"secret").unwrap();
        assert_eq!(&open(&key, b"vault a|device 1|7", &sealed).unwrap()[..], b"secret");
        assert!(open(&key, b"vault a|device 1|8", &sealed).is_err());
        assert!(open(&random_key(), b"vault a|device 1|7", &sealed).is_err());
        assert!(open(&key, b"", &sealed[..NONCE_LEN]).is_err());
    }

    #[test]
    fn random_keys_do_not_repeat() {
        assert_ne!(random_key()[..], random_key()[..]);
    }
}
