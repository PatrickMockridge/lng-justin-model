//! A voyage the core owns: cargo, clock, decisions and information.
//!
//! The one-shot functions answer "what is this state worth?". A voyage keeps the state
//! that makes that question change over time. Time advances in fixed model ticks; a
//! decision stops the clock. The market that will later be revealed is kept apart from
//! the market in which the operator currently believes.

use serde::{Deserialize, Serialize};

use crate::cargo::Cargo;
use crate::case::CargoSpec;
use crate::error::{Error, Result};
use crate::market::{Market, TwoHubMarket};
use crate::network::Network;
use crate::operations::{Conditions, Handling, SegmentLedger, Ship, operate_ticks};
use crate::thermo::{EnergyBasis, LngThermo, N_COMPONENTS};
use crate::valuation::{
    Action, Decision, OptionValue, decide_at, evaluate_state, option_value_in_transit,
    value_in_transit, value_of_cargo,
};

/// The document that starts a voyage.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VoyageStart {
    pub ship: Ship,
    pub conditions: Conditions,
    pub cargo: CargoSpec,
    pub network: Network,
    pub origin: String,
    /// Selects which branch is realized when a decision point is reached.
    pub seed: u64,
    /// The case inputs from which the core builds the market description.
    pub market_controls: TwoHubMarket,
}

/// Where the voyage is in its clock.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VoyagePhase {
    Decision,
    Sailing,
    Delivered,
}

/// The market branch that became known at a decision point.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Revealed {
    /// Index within the branches of the previous market node.
    pub branch: usize,
    pub from_node: usize,
    pub node: usize,
}

/// The ship's position for display and for the next leg.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VoyagePosition {
    pub from: String,
    pub to: Option<String>,
    pub handling: Option<Handling>,
    pub ticks_done: u32,
    pub ticks_total: u32,
    pub progress: f64,
}

/// A counterfactual value of the cargo material no longer aboard since departure.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BoilOffValue {
    pub current_value: f64,
    /// Value of the departure cargo under the same information and remaining choices.
    pub restored_value: f64,
    /// `restored_value - current_value`.
    pub difference: f64,
    pub restored_extra_moles: f64,
}

/// A valuation and the state and information it was computed from.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VoyageValuation {
    pub as_of_version: u64,
    pub elapsed_s: f64,
    pub location: String,
    pub phase: VoyagePhase,
    pub market_node: usize,
    pub revealed: Option<Revealed>,
    pub decision: Option<Decision>,
    pub option: Option<OptionValue>,
    pub boil_off: BoilOffValue,
}

/// The terminal sale value at a hub.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Delivery {
    pub hub: String,
    pub sale_value: f64,
}

/// Everything the browser needs to render the current moment.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VoyageSnapshot {
    pub version: u64,
    pub elapsed_s: f64,
    pub phase: VoyagePhase,
    pub location: String,
    pub position: VoyagePosition,
    pub cargo: Cargo,
    pub cargo_moles: f64,
    pub delivered_energy_j: f64,
    pub ledger: Option<SegmentLedger>,
    pub leg_ledger: Option<SegmentLedger>,
    pub market: Market,
    pub market_node: usize,
    pub revealed: Option<Revealed>,
    pub delivery: Option<Delivery>,
    pub valuation: Option<VoyageValuation>,
    pub valuation_is_current: bool,
}

#[derive(Debug, Clone)]
struct ActiveLeg {
    from: String,
    to: String,
    handling: Handling,
    ticks_done: u32,
    ticks_total: u32,
}

/// The stateful voyage the bindings expose.
pub struct Voyage {
    thermo: LngThermo,
    ship: Ship,
    conditions: Conditions,
    network: Network,
    market: Market,
    seed: u64,
    cargo: Cargo,
    departure_moles: [f64; N_COMPONENTS],
    location: String,
    market_node: usize,
    phase: VoyagePhase,
    active_leg: Option<ActiveLeg>,
    ledger: Option<SegmentLedger>,
    leg_ledger: Option<SegmentLedger>,
    elapsed_s: f64,
    revealed: Option<Revealed>,
    delivery: Option<Delivery>,
    valuation: Option<VoyageValuation>,
    version: u64,
}

impl Voyage {
    /// Start a voyage at its loading point with a market built from the controls.
    pub fn new(start: VoyageStart) -> Result<Self> {
        start.ship.validate()?;
        start.conditions.validate()?;
        start.network.revalidate()?;
        if !start.network.locations().contains(&start.origin) {
            return Err(Error::Input(format!(
                "origin {} is not a location in the route network",
                start.origin
            )));
        }
        if start.network.is_hub(&start.origin) {
            return Err(Error::Input(
                "a voyage must start at a non-hub location".into(),
            ));
        }

        let market = start.market_controls.build()?;
        market.validate(start.network.hubs())?;
        let market_root = market.root;

        let thermo = LngThermo::new()?;
        let cargo = Cargo::from_composition(
            &thermo,
            start.cargo.composition,
            start.cargo.total_moles,
            start.cargo.pressure_pa,
        )?;

        Ok(Self {
            thermo,
            ship: start.ship,
            conditions: start.conditions,
            network: start.network,
            market,
            seed: start.seed,
            departure_moles: *cargo.component_moles(),
            cargo,
            location: start.origin,
            market_node: market_root,
            phase: VoyagePhase::Decision,
            active_leg: None,
            ledger: None,
            leg_ledger: None,
            elapsed_s: 0.0,
            revealed: None,
            delivery: None,
            valuation: None,
            version: 0,
        })
    }

    /// Advance the voyage by at most `ticks` fixed model ticks.
    ///
    /// A decision point stops the clock. Calling this with more ticks than remain in a
    /// leg therefore returns the decision state rather than passing through it.
    pub fn advance(&mut self, ticks: u32) -> Result<VoyageSnapshot> {
        for _ in 0..ticks {
            if self.phase != VoyagePhase::Sailing {
                break;
            }
            let leg = self.active_leg.clone().ok_or_else(|| {
                Error::Input("the voyage is sailing without an active leg".into())
            })?;
            let tick_duration_s = self.conditions.duration_s / f64::from(self.ship.substeps);
            let (cargo, step) = operate_ticks(
                &self.thermo,
                &self.cargo,
                &self.ship,
                &self.conditions,
                leg.handling,
                1,
            )?;
            self.cargo = cargo;
            match &mut self.ledger {
                Some(account) => account.absorb(&step),
                None => self.ledger = Some(step.clone()),
            }
            match &mut self.leg_ledger {
                Some(account) => account.absorb(&step),
                None => self.leg_ledger = Some(step),
            }
            self.elapsed_s += tick_duration_s;

            let finished = {
                let active = self
                    .active_leg
                    .as_mut()
                    .expect("active leg exists while sailing");
                active.ticks_done += 1;
                active.ticks_done == active.ticks_total
            };
            if finished {
                self.finish_leg()?;
            }
            self.version += 1;
        }
        self.snapshot()
    }

    /// Choose an action at a decision point and begin its leg.
    pub fn choose(&mut self, action: Action) -> Result<VoyageSnapshot> {
        if self.phase != VoyagePhase::Decision {
            return Err(Error::Input(
                "a voyage can only choose at a decision point".into(),
            ));
        }

        let decision = if self
            .valuation
            .as_ref()
            .is_some_and(|valuation| valuation.as_of_version == self.version)
        {
            self.valuation
                .as_ref()
                .and_then(|valuation| valuation.decision.clone())
        } else {
            None
        };
        let decision = match decision {
            Some(decision) => decision,
            None => decide_at(
                &self.thermo,
                &self.cargo,
                &self.location,
                self.market_node,
                &self.market,
                &self.network,
                &self.ship,
                &self.conditions,
            )?,
        };

        let alternative = decision
            .alternatives
            .iter()
            .find(|alternative| {
                alternative.action.next_location == action.next_location
                    && alternative.action.handling == action.handling
            })
            .ok_or_else(|| {
                Error::Input(format!(
                    "action to {} is not available at this decision",
                    action.next_location
                ))
            })?;
        if !self.network.is_hub(&alternative.action.next_location) {
            let node = self.market.nodes.get(self.market_node).ok_or_else(|| {
                Error::Market(format!("market node {} is missing", self.market_node))
            })?;
            if node.branches.is_empty() {
                return Err(Error::Market(format!(
                    "no market state follows {} from node {}",
                    alternative.action.next_location, self.market_node
                )));
            }
        }

        self.active_leg = Some(ActiveLeg {
            from: self.location.clone(),
            to: action.next_location,
            handling: action.handling,
            ticks_done: 0,
            ticks_total: self.ship.substeps,
        });
        self.leg_ledger = None;
        self.phase = VoyagePhase::Sailing;
        self.version += 1;
        self.snapshot()
    }

    /// Compute the current valuation and attach it to a fresh snapshot.
    pub fn value(&mut self) -> Result<VoyageSnapshot> {
        let valuation = self.valuate()?;
        self.valuation = Some(valuation);
        self.snapshot()
    }

    /// Report the current state without asking for a valuation.
    pub fn snapshot(&self) -> Result<VoyageSnapshot> {
        let delivered_energy_j = self
            .cargo
            .delivered_energy_j(&self.thermo, EnergyBasis::Gross)?;
        let cargo_moles = self.cargo.total_moles();
        let position = self.position();
        let valuation_is_current = self
            .valuation
            .as_ref()
            .is_some_and(|valuation| valuation.as_of_version == self.version);
        Ok(VoyageSnapshot {
            version: self.version,
            elapsed_s: self.elapsed_s,
            phase: self.phase,
            location: self.location.clone(),
            position,
            cargo: self.cargo.clone(),
            cargo_moles,
            delivered_energy_j,
            ledger: self.ledger.clone(),
            leg_ledger: self.leg_ledger.clone(),
            market: self.market.clone(),
            market_node: self.market_node,
            revealed: self.revealed.clone(),
            delivery: self.delivery.clone(),
            valuation: self.valuation.clone(),
            valuation_is_current,
        })
    }

    fn finish_leg(&mut self) -> Result<()> {
        let leg = self
            .active_leg
            .clone()
            .ok_or_else(|| Error::Input("the voyage is sailing without an active leg".into()))?;
        self.location = leg.to.clone();
        if self.network.is_hub(&leg.to) {
            let sale_value = self.hub_sale_value(&leg.to)?;
            self.delivery = Some(Delivery {
                hub: leg.to,
                sale_value,
            });
            self.phase = VoyagePhase::Delivered;
            return Ok(());
        }

        let node =
            self.market.nodes.get(self.market_node).ok_or_else(|| {
                Error::Market(format!("market node {} is missing", self.market_node))
            })?;
        if node.branches.is_empty() {
            return Err(Error::Market(format!(
                "arrived at {} but node {} has no branches to reveal",
                leg.to, self.market_node
            )));
        }
        let branch = (self.seed % node.branches.len() as u64) as usize;
        let next_node = node.branches[branch].to;
        self.revealed = Some(Revealed {
            branch,
            from_node: self.market_node,
            node: next_node,
        });
        self.market_node = next_node;
        self.phase = VoyagePhase::Decision;
        self.active_leg = None;
        Ok(())
    }

    fn position(&self) -> VoyagePosition {
        if let Some(leg) = &self.active_leg {
            let progress = if leg.ticks_total == 0 {
                1.0
            } else {
                f64::from(leg.ticks_done) / f64::from(leg.ticks_total)
            };
            VoyagePosition {
                from: leg.from.clone(),
                to: Some(leg.to.clone()),
                handling: Some(leg.handling),
                ticks_done: leg.ticks_done,
                ticks_total: leg.ticks_total,
                progress,
            }
        } else {
            VoyagePosition {
                from: self.location.clone(),
                to: None,
                handling: None,
                ticks_done: 0,
                ticks_total: 0,
                progress: 0.0,
            }
        }
    }

    fn valuate(&self) -> Result<VoyageValuation> {
        match self.phase {
            VoyagePhase::Decision => self.valuate_decision(),
            VoyagePhase::Sailing => self.valuate_sailing(),
            VoyagePhase::Delivered => self.valuate_delivered(),
        }
    }

    fn valuate_decision(&self) -> Result<VoyageValuation> {
        let state = evaluate_state(
            &self.thermo,
            &self.cargo,
            &self.location,
            self.market_node,
            &self.market,
            &self.network,
            &self.ship,
            &self.conditions,
        )?;
        let current_value = state.option.full;
        let restored = self.restored_cargo()?;
        let (restored_value, extra) = match restored {
            Some(restored) => (
                value_of_cargo(
                    &self.thermo,
                    &restored,
                    &self.location,
                    self.market_node,
                    &self.market,
                    &self.network,
                    &self.ship,
                    &self.conditions,
                )?,
                restored.total_moles() - self.cargo.total_moles(),
            ),
            None => (current_value, 0.0),
        };
        Ok(VoyageValuation {
            as_of_version: self.version,
            elapsed_s: self.elapsed_s,
            location: self.location.clone(),
            phase: self.phase,
            market_node: self.market_node,
            revealed: self.revealed.clone(),
            decision: Some(state.decision),
            option: Some(state.option),
            boil_off: BoilOffValue {
                current_value,
                restored_value,
                difference: restored_value - current_value,
                restored_extra_moles: extra,
            },
        })
    }

    fn valuate_sailing(&self) -> Result<VoyageValuation> {
        let leg = self
            .active_leg
            .as_ref()
            .ok_or_else(|| Error::Input("the voyage is sailing without an active leg".into()))?;
        let remaining = leg
            .ticks_total
            .checked_sub(leg.ticks_done)
            .filter(|remaining| *remaining > 0)
            .ok_or_else(|| Error::Input("the sailing leg has no ticks remaining".into()))?;
        let option = option_value_in_transit(
            &self.thermo,
            &self.cargo,
            &leg.to,
            remaining,
            leg.handling,
            self.market_node,
            &self.market,
            &self.network,
            &self.ship,
            &self.conditions,
        )?;
        let current_value = option.full;
        let restored = self.restored_cargo()?;
        let (restored_value, extra) = match restored {
            Some(restored) => (
                value_in_transit(
                    &self.thermo,
                    &restored,
                    &leg.to,
                    remaining,
                    leg.handling,
                    self.market_node,
                    &self.market,
                    &self.network,
                    &self.ship,
                    &self.conditions,
                )?,
                restored.total_moles() - self.cargo.total_moles(),
            ),
            None => (current_value, 0.0),
        };
        Ok(VoyageValuation {
            as_of_version: self.version,
            elapsed_s: self.elapsed_s,
            location: self.location.clone(),
            phase: self.phase,
            market_node: self.market_node,
            revealed: self.revealed.clone(),
            decision: None,
            option: Some(option),
            boil_off: BoilOffValue {
                current_value,
                restored_value,
                difference: restored_value - current_value,
                restored_extra_moles: extra,
            },
        })
    }

    fn valuate_delivered(&self) -> Result<VoyageValuation> {
        let current_value = self.hub_sale_value(&self.location)?;
        let restored = self.restored_cargo()?;
        let (restored_value, extra) = match restored {
            Some(restored) => (
                self.hub_sale_value_for(&self.location, &restored)?,
                restored.total_moles() - self.cargo.total_moles(),
            ),
            None => (current_value, 0.0),
        };
        Ok(VoyageValuation {
            as_of_version: self.version,
            elapsed_s: self.elapsed_s,
            location: self.location.clone(),
            phase: self.phase,
            market_node: self.market_node,
            revealed: self.revealed.clone(),
            decision: None,
            option: None,
            boil_off: BoilOffValue {
                current_value,
                restored_value,
                difference: restored_value - current_value,
                restored_extra_moles: extra,
            },
        })
    }

    fn restored_cargo(&self) -> Result<Option<Cargo>> {
        let departure: f64 = self.departure_moles.iter().sum();
        let current = self.cargo.total_moles();
        let extra = departure - current;
        if extra <= departure.abs() * 1.0e-12 {
            return Ok(None);
        }
        Ok(Some(Cargo::saturated_liquid(
            &self.thermo,
            self.departure_moles,
            self.cargo.pressure_pa(),
        )?))
    }

    fn hub_sale_value(&self, hub: &str) -> Result<f64> {
        self.hub_sale_value_for(hub, &self.cargo)
    }

    fn hub_sale_value_for(&self, hub: &str, cargo: &Cargo) -> Result<f64> {
        let node =
            self.market.nodes.get(self.market_node).ok_or_else(|| {
                Error::Market(format!("market node {} is missing", self.market_node))
            })?;
        let price = node.prices_per_j.get(hub).ok_or_else(|| {
            Error::Market(format!(
                "market node {} has no price for hub {hub}",
                self.market_node
            ))
        })?;
        let energy = cargo.delivered_energy_j(&self.thermo, EnergyBasis::Gross)?;
        Ok(price * energy)
    }
}
