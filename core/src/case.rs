//! One complete question for the core: a cargo, a ship, a route network and a market.

use serde::{Deserialize, Serialize};

use crate::cargo::Cargo;
use crate::error::Result;
use crate::market::Market;
use crate::network::Network;
use crate::operations::{Conditions, Ship};
use crate::thermo::{LngThermo, N_COMPONENTS};
use crate::valuation::{
    Decision, OptionValue, decide_at, evaluate_state, marginal_bog_value as value_of_marginal_bog,
};

/// The initial material state of the cargo in a case document.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CargoSpec {
    /// Mole fractions in the fixed LNG component order.
    pub composition: [f64; N_COMPONENTS],
    pub total_moles: f64,
    pub pressure_pa: f64,
}

/// Everything needed to value one cargo at one decision point.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CaseSpec {
    pub ship: Ship,
    pub conditions: Conditions,
    pub cargo: CargoSpec,
    pub network: Network,
    pub market: Market,
    pub location: String,
    pub market_node: usize,
}

/// The decision and the value of destination flexibility for a case.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CaseEvaluation {
    pub cargo: Cargo,
    pub decision: Decision,
    pub option: OptionValue,
}

impl CaseSpec {
    /// Build the cargo this case starts with.
    pub fn initial_cargo(&self, thermo: &LngThermo) -> Result<Cargo> {
        Cargo::from_composition(
            thermo,
            self.cargo.composition,
            self.cargo.total_moles,
            self.cargo.pressure_pa,
        )
    }

    /// Value the case and report the best action and destination flexibility.
    pub fn evaluate(&self) -> Result<CaseEvaluation> {
        self.network.revalidate()?;
        self.market.validate(self.network.hubs())?;
        let thermo = LngThermo::new()?;
        let cargo = self.initial_cargo(&thermo)?;
        let state = evaluate_state(
            &thermo,
            &cargo,
            &self.location,
            self.market_node,
            &self.market,
            &self.network,
            &self.ship,
            &self.conditions,
        )?;
        Ok(CaseEvaluation {
            cargo,
            decision: state.decision,
            option: state.option,
        })
    }

    /// Value one more mole of boil-off at the current state, in money per mole.
    pub fn marginal_bog_value(&self) -> Result<f64> {
        self.network.revalidate()?;
        self.market.validate(self.network.hubs())?;
        let thermo = LngThermo::new()?;
        let cargo = self.initial_cargo(&thermo)?;
        value_of_marginal_bog(
            &thermo,
            &cargo,
            &self.location,
            self.market_node,
            &self.market,
            &self.network,
            &self.ship,
            &self.conditions,
        )
    }

    /// Report only the decision at the current state, without the flexibility comparison.
    pub fn decide(&self) -> Result<Decision> {
        self.network.revalidate()?;
        self.market.validate(self.network.hubs())?;
        let thermo = LngThermo::new()?;
        let cargo = self.initial_cargo(&thermo)?;
        decide_at(
            &thermo,
            &cargo,
            &self.location,
            self.market_node,
            &self.market,
            &self.network,
            &self.ship,
            &self.conditions,
        )
    }
}
