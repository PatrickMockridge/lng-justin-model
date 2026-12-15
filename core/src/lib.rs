//! The physical and commercial core of an LNG cargo model.
//!
//! The crate has two subjects. [`operations`] turns a cargo state and operating settings
//! into the next state and a physical ledger. Valuation turns a market description and a
//! set of permitted actions into the best value obtainable with the information
//! available. Physics knows no prices; value does not calculate a gas balance.

pub mod cargo;
pub mod case;
pub mod error;
pub mod market;
pub mod network;
pub mod operations;
pub mod thermo;
pub mod valuation;
pub mod voyage;

pub use cargo::Cargo;
pub use case::{CargoSpec, CaseEvaluation, CaseSpec};
pub use error::{Error, Result};
pub use market::{Branch, Market, MarketNode, TwoHubMarket};
pub use network::Network;
pub use operations::{
    BogUse, Conditions, Handling, Reliquefaction, SegmentLedger, Ship, operate_segment,
    operate_ticks,
};
pub use thermo::{EnergyBasis, LNG_COMPONENTS, LngThermo, N_COMPONENTS};
pub use valuation::{
    Action, Alternative, Decision, OptionValue, StateEvaluation, decide_at, evaluate_state,
    marginal_bog_value, option_value, option_value_in_transit, value_in_transit, value_of_cargo,
};
pub use voyage::{
    BoilOffValue, Delivery, Revealed, Voyage, VoyagePhase, VoyagePosition, VoyageSnapshot,
    VoyageStart, VoyageValuation,
};
