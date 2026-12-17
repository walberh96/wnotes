//! The one shape every command fails with: `CoreError` in `src/core/types.ts`.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Code {
    WrongPassword,
    TooManyAttempts,
    NotOpen,
    Damaged,
    Missing,
    Invalid,
    Unavailable,
    Io,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CoreError {
    pub code: Code,
    pub message: String,
    /// Seconds to wait, for `too-many-attempts`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wait: Option<u64>,
}

pub type Result<T> = std::result::Result<T, CoreError>;

impl CoreError {
    pub fn new(code: Code, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            wait: None,
        }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(Code::Invalid, message)
    }

    pub fn damaged(message: impl Into<String>) -> Self {
        Self::new(Code::Damaged, message)
    }

    pub fn missing(message: impl Into<String>) -> Self {
        Self::new(Code::Missing, message)
    }

    pub fn not_open() -> Self {
        Self::new(Code::NotOpen, "No vault is open.")
    }

    /// `what` finishes "Could not …": the disk's own reason follows it.
    pub fn io(what: &str) -> impl Fn(std::io::Error) -> Self + '_ {
        move |e| Self::new(Code::Io, format!("Could not {what}: {e}."))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_serializes_as_the_contract_says() {
        let e = CoreError::new(Code::WrongPassword, "Wrong password.");
        assert_eq!(
            serde_json::to_string(&e).unwrap(),
            r#"{"code":"wrong-password","message":"Wrong password."}"#
        );
        let e = CoreError {
            wait: Some(4),
            ..CoreError::new(Code::TooManyAttempts, "Wait.")
        };
        assert_eq!(
            serde_json::to_string(&e).unwrap(),
            r#"{"code":"too-many-attempts","message":"Wait.","wait":4}"#
        );
    }
}
