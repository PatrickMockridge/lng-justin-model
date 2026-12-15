//! Errors surfaced by the core.

/// Something the model could not do, with the reason.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// A calculation delegated to Azoth failed.
    #[error("Azoth calculation failed: {0}")]
    Azoth(#[from] azoth_core::AzothError),

    /// Input that is not a state the model can represent.
    #[error("invalid model input: {0}")]
    Input(String),

    /// The voyage reached a point with no action and no sale.
    #[error("no feasible action: {0}")]
    NoAction(String),

    /// A market description that does not form a valid information structure.
    #[error("invalid market: {0}")]
    Market(String),
}

/// Result carrying this crate's error.
pub type Result<T> = std::result::Result<T, Error>;
