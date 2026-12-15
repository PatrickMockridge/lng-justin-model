//! Value as the best decision available with the information available.
//!
//! At a market node the operator knows that node's prices and no others. An action is a
//! next location and a way of handling vapour. Its physical result comes from
//! [`crate::operations`]; the future value is the probability-weighted value of the
//! branches that follow. The action is chosen before those branches resolve.

use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};

use crate::cargo::Cargo;
use crate::error::{Error, Result};
use crate::market::{Market, MarketNode};
use crate::network::Network;
use crate::operations::{
    BogUse, Conditions, Handling, Reliquefaction, SegmentLedger, Ship, operate_ticks,
};
use crate::thermo::{EnergyBasis, LngThermo, N_COMPONENTS};

/// What the operator chooses at a decision point.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Action {
    /// Location reached after the interval.
    pub next_location: String,
    /// How the ship uses and handles the vapour made during the interval.
    pub handling: Handling,
}

/// One action and the value it gives from the current state.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Alternative {
    pub action: Action,
    pub value: f64,
    /// The physical account of the interval this action sails.
    pub ledger: SegmentLedger,
    /// The cargo state on arrival.
    pub after: Cargo,
}

/// The best action at a market node, with the alternatives that were compared.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Decision {
    /// Value of the cargo at this state.
    pub value: f64,
    /// True when the cargo is sold here rather than sailed on.
    pub at_hub: bool,
    /// The selected action, absent where the cargo is sold.
    pub selected: Option<Alternative>,
    /// Every action evaluated at this state.
    pub alternatives: Vec<Alternative>,
}

/// The value of being able to choose a destination rather than commit to one.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct OptionValue {
    /// Value with every destination available.
    pub full: f64,
    /// Value restricted to each reachable hub, by hub.
    pub by_hub: BTreeMap<String, f64>,
    /// Best value when committed to a single hub.
    pub best_single_hub: f64,
    /// `full - best_single_hub`: what destination flexibility adds.
    pub flexibility: f64,
}

/// The decision and destination flexibility at one state, computed together.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StateEvaluation {
    pub decision: Decision,
    pub option: OptionValue,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct ValueKey {
    moles: [u64; N_COMPONENTS],
    pressure: u64,
    location: String,
    market_node: usize,
    restriction: Option<String>,
}

impl ValueKey {
    fn new(cargo: &Cargo, location: &str, market_node: usize, restriction: Option<&str>) -> Self {
        Self {
            moles: cargo.component_moles().map(f64::to_bits),
            pressure: cargo.pressure_pa().to_bits(),
            location: location.to_owned(),
            market_node,
            restriction: restriction.map(str::to_owned),
        }
    }
}

#[derive(Default)]
struct ValueCache {
    entries: RefCell<HashMap<ValueKey, f64>>,
}

impl ValueCache {
    fn get(&self, key: &ValueKey) -> Option<f64> {
        self.entries.borrow().get(key).copied()
    }

    fn insert(&self, key: ValueKey, value: f64) {
        self.entries.borrow_mut().insert(key, value);
    }
}

struct Evaluator<'a> {
    thermo: &'a LngThermo,
    ship: &'a Ship,
    conditions: &'a Conditions,
    network: &'a Network,
    market: &'a Market,
    restriction: Option<&'a str>,
    cache: &'a ValueCache,
}

/// Value a cargo at a market node under its route network.
#[allow(clippy::too_many_arguments)]
pub fn value_of_cargo(
    thermo: &LngThermo,
    cargo: &Cargo,
    location: &str,
    market_node: usize,
    market: &Market,
    network: &Network,
    ship: &Ship,
    conditions: &Conditions,
) -> Result<f64> {
    market.validate(network.hubs())?;
    ship.validate()?;
    let cache = ValueCache::default();
    let evaluator = Evaluator {
        thermo,
        ship,
        conditions,
        network,
        market,
        restriction: None,
        cache: &cache,
    };
    evaluator.value(cargo, location, market_node)
}

/// The best action at a state, with the value of every alternative.
#[allow(clippy::too_many_arguments)]
pub fn decide_at(
    thermo: &LngThermo,
    cargo: &Cargo,
    location: &str,
    market_node: usize,
    market: &Market,
    network: &Network,
    ship: &Ship,
    conditions: &Conditions,
) -> Result<Decision> {
    market.validate(network.hubs())?;
    ship.validate()?;
    let cache = ValueCache::default();
    let evaluator = Evaluator {
        thermo,
        ship,
        conditions,
        network,
        market,
        restriction: None,
        cache: &cache,
    };
    evaluator.decide(cargo, location, market_node)
}

/// Value of destination flexibility from the current state.
#[allow(clippy::too_many_arguments)]
pub fn option_value(
    thermo: &LngThermo,
    cargo: &Cargo,
    location: &str,
    market_node: usize,
    market: &Market,
    network: &Network,
    ship: &Ship,
    conditions: &Conditions,
) -> Result<OptionValue> {
    market.validate(network.hubs())?;
    ship.validate()?;
    let cache = ValueCache::default();
    option_with_cache(
        thermo,
        cargo,
        location,
        market_node,
        market,
        network,
        ship,
        conditions,
        &cache,
    )
}

/// The best action and destination flexibility at one state, sharing physical work.
#[allow(clippy::too_many_arguments)]
pub fn evaluate_state(
    thermo: &LngThermo,
    cargo: &Cargo,
    location: &str,
    market_node: usize,
    market: &Market,
    network: &Network,
    ship: &Ship,
    conditions: &Conditions,
) -> Result<StateEvaluation> {
    market.validate(network.hubs())?;
    ship.validate()?;
    let cache = ValueCache::default();
    let evaluator = Evaluator {
        thermo,
        ship,
        conditions,
        network,
        market,
        restriction: None,
        cache: &cache,
    };
    let decision = evaluator.decide(cargo, location, market_node)?;
    let option = option_with_known_full(
        thermo,
        cargo,
        location,
        market_node,
        market,
        network,
        ship,
        conditions,
        decision.value,
        &cache,
    )?;
    Ok(StateEvaluation { decision, option })
}

#[allow(clippy::too_many_arguments)]
fn option_with_cache(
    thermo: &LngThermo,
    cargo: &Cargo,
    location: &str,
    market_node: usize,
    market: &Market,
    network: &Network,
    ship: &Ship,
    conditions: &Conditions,
    cache: &ValueCache,
) -> Result<OptionValue> {
    let evaluator = Evaluator {
        thermo,
        ship,
        conditions,
        network,
        market,
        restriction: None,
        cache,
    };
    let full = evaluator.value(cargo, location, market_node)?;
    option_with_known_full(
        thermo,
        cargo,
        location,
        market_node,
        market,
        network,
        ship,
        conditions,
        full,
        cache,
    )
}

#[allow(clippy::too_many_arguments)]
fn option_with_known_full(
    thermo: &LngThermo,
    cargo: &Cargo,
    location: &str,
    market_node: usize,
    market: &Market,
    network: &Network,
    ship: &Ship,
    conditions: &Conditions,
    full: f64,
    cache: &ValueCache,
) -> Result<OptionValue> {
    let mut by_hub = BTreeMap::new();
    for hub in network.hubs() {
        let restricted = network.restricted_to_hub(hub)?;
        if !restricted.locations().contains(location) {
            continue;
        }
        let evaluator = Evaluator {
            thermo,
            ship,
            conditions,
            network: &restricted,
            market,
            restriction: Some(hub.as_str()),
            cache,
        };
        by_hub.insert(hub.clone(), evaluator.value(cargo, location, market_node)?);
    }

    let best_single_hub = by_hub.values().copied().fold(f64::NEG_INFINITY, f64::max);
    if !best_single_hub.is_finite() {
        return Err(Error::NoAction(format!(
            "no single hub can be reached from {location}"
        )));
    }

    Ok(OptionValue {
        full,
        by_hub,
        best_single_hub,
        flexibility: full - best_single_hub,
    })
}

/// Value of one more mole of vapour at the current state, in money per mole.
///
/// The vapour composition is the one in equilibrium with the cargo. The state is
/// perturbed by that composition and revalued on both sides, so the result is the
/// marginal change in optimised cargo value: the value of the boil-off itself, with no
/// separate boil-off price. This costs two valuations and is not part of an ordinary
/// evaluation.
#[allow(clippy::too_many_arguments)]
pub fn marginal_bog_value(
    thermo: &LngThermo,
    cargo: &Cargo,
    location: &str,
    market_node: usize,
    market: &Market,
    network: &Network,
    ship: &Ship,
    conditions: &Conditions,
) -> Result<f64> {
    market.validate(network.hubs())?;
    ship.validate()?;
    let cache = ValueCache::default();
    let evaluator = Evaluator {
        thermo,
        ship,
        conditions,
        network,
        market,
        restriction: None,
        cache: &cache,
    };

    let composition = cargo.composition();
    let vapour = thermo.bog_composition(cargo.pressure_pa(), &composition)?;
    let moles = *cargo.component_moles();
    let mut delta = (cargo.total_moles() * 1.0e-6).max(1.0);
    let mut central = true;
    for i in 0..N_COMPONENTS {
        if vapour[i] > 0.0 && moles[i] < 2.0 * delta * vapour[i] {
            central = false;
            break;
        }
    }

    if central {
        let plus_moles = std::array::from_fn(|i| moles[i] + delta * vapour[i]);
        let minus_moles = std::array::from_fn(|i| moles[i] - delta * vapour[i]);
        let plus = Cargo::saturated_liquid(thermo, plus_moles, cargo.pressure_pa())?;
        let minus = Cargo::saturated_liquid(thermo, minus_moles, cargo.pressure_pa())?;
        let plus_value = evaluator.value(&plus, location, market_node)?;
        let minus_value = evaluator.value(&minus, location, market_node)?;
        Ok((plus_value - minus_value) / (2.0 * delta))
    } else {
        delta = 1.0;
        let plus_moles = std::array::from_fn(|i| moles[i] + delta * vapour[i]);
        let plus = Cargo::saturated_liquid(thermo, plus_moles, cargo.pressure_pa())?;
        let base_value = evaluator.value(cargo, location, market_node)?;
        let plus_value = evaluator.value(&plus, location, market_node)?;
        Ok((plus_value - base_value) / delta)
    }
}

/// Value a position part-way through a committed leg.
///
/// The remaining ticks of the leg are sailed with the chosen handling. On arrival the
/// operator can choose again, so a voyage to a transit point is followed by the child
/// market states, while a voyage to a hub sells there. The discount factor is applied for
/// the remaining fraction of the leg.
#[allow(clippy::too_many_arguments)]
pub fn value_in_transit(
    thermo: &LngThermo,
    cargo: &Cargo,
    next_location: &str,
    remaining_ticks: u32,
    handling: Handling,
    market_node: usize,
    market: &Market,
    network: &Network,
    ship: &Ship,
    conditions: &Conditions,
) -> Result<f64> {
    market.validate(network.hubs())?;
    ship.validate()?;
    if remaining_ticks == 0 || remaining_ticks > ship.substeps {
        return Err(Error::Input(format!(
            "remaining ticks must lie in 1..={}, not {remaining_ticks}",
            ship.substeps
        )));
    }
    let node = market
        .nodes
        .get(market_node)
        .ok_or_else(|| Error::Market(format!("market node {market_node} is missing")))?;
    let discount = node
        .discount_factor
        .powf(f64::from(remaining_ticks) / f64::from(ship.substeps));
    let (after, ledger) =
        operate_ticks(thermo, cargo, ship, conditions, handling, remaining_ticks)?;
    let cache = ValueCache::default();
    let evaluator = Evaluator {
        thermo,
        ship,
        conditions,
        network,
        market,
        restriction: None,
        cache: &cache,
    };
    evaluator
        .action_value(&after, &ledger, next_location, node, discount, market_node)?
        .ok_or_else(|| {
            Error::NoAction(format!(
                "no market state follows {next_location} from node {market_node}"
            ))
        })
}

/// Destination flexibility from a position part-way through a committed leg.
///
/// The current leg's handling is fixed. The committed baseline restricts the choices that
/// remain after the leg reaches its next decision point.
#[allow(clippy::too_many_arguments)]
pub fn option_value_in_transit(
    thermo: &LngThermo,
    cargo: &Cargo,
    next_location: &str,
    remaining_ticks: u32,
    handling: Handling,
    market_node: usize,
    market: &Market,
    network: &Network,
    ship: &Ship,
    conditions: &Conditions,
) -> Result<OptionValue> {
    market.validate(network.hubs())?;
    ship.validate()?;
    if remaining_ticks == 0 || remaining_ticks > ship.substeps {
        return Err(Error::Input(format!(
            "remaining ticks must lie in 1..={}, not {remaining_ticks}",
            ship.substeps
        )));
    }
    let node = market
        .nodes
        .get(market_node)
        .ok_or_else(|| Error::Market(format!("market node {market_node} is missing")))?;
    let discount = node
        .discount_factor
        .powf(f64::from(remaining_ticks) / f64::from(ship.substeps));
    let (after, ledger) =
        operate_ticks(thermo, cargo, ship, conditions, handling, remaining_ticks)?;
    let cache = ValueCache::default();

    let evaluator = Evaluator {
        thermo,
        ship,
        conditions,
        network,
        market,
        restriction: None,
        cache: &cache,
    };
    let full = evaluator
        .action_value(&after, &ledger, next_location, node, discount, market_node)?
        .ok_or_else(|| {
            Error::NoAction(format!(
                "no market state follows {next_location} from node {market_node}"
            ))
        })?;

    let mut by_hub = BTreeMap::new();
    for hub in network.hubs() {
        let restricted = network.restricted_to_hub(hub)?;
        if !restricted.locations().contains(next_location) {
            continue;
        }
        let evaluator = Evaluator {
            thermo,
            ship,
            conditions,
            network: &restricted,
            market,
            restriction: Some(hub.as_str()),
            cache: &cache,
        };
        if let Some(value) =
            evaluator.action_value(&after, &ledger, next_location, node, discount, market_node)?
        {
            by_hub.insert(hub.clone(), value);
        }
    }

    let best_single_hub = by_hub.values().copied().fold(f64::NEG_INFINITY, f64::max);
    if !best_single_hub.is_finite() {
        return Err(Error::NoAction(format!(
            "no single hub can be reached from {next_location}"
        )));
    }

    Ok(OptionValue {
        full,
        by_hub,
        best_single_hub,
        flexibility: full - best_single_hub,
    })
}

impl<'a> Evaluator<'a> {
    fn value(&self, cargo: &Cargo, location: &str, market_node: usize) -> Result<f64> {
        let key = ValueKey::new(cargo, location, market_node, self.restriction);
        if let Some(value) = self.cache.get(&key) {
            return Ok(value);
        }
        let value = self.value_uncached(cargo, location, market_node)?;
        self.cache.insert(key, value);
        Ok(value)
    }

    fn value_uncached(&self, cargo: &Cargo, location: &str, market_node: usize) -> Result<f64> {
        let node = self
            .market
            .nodes
            .get(market_node)
            .ok_or_else(|| Error::Market(format!("market node {market_node} is missing")))?;

        if self.network.is_hub(location) {
            let price = node.prices_per_j.get(location).ok_or_else(|| {
                Error::Market(format!(
                    "market node {market_node} has no price for hub {location}"
                ))
            })?;
            let energy = cargo.delivered_energy_j(self.thermo, EnergyBasis::Gross)?;
            return Ok(price * energy);
        }

        // The voyage a handling makes is independent of where the ship is headed, so
        // each handling is sailed once and priced against every available destination.
        let sailed = self.sailed(cargo)?;

        let mut best: Option<f64> = None;
        for next in self.network.outgoing(location) {
            for (_handling, after, ledger) in &sailed {
                let Some(total) = self.action_value(
                    after,
                    ledger,
                    next,
                    node,
                    node.discount_factor,
                    market_node,
                )?
                else {
                    continue;
                };
                if best.is_none_or(|current| total > current) {
                    best = Some(total);
                }
            }
        }

        best.ok_or_else(|| Error::NoAction(format!("no voyage leaves {location}")))
    }

    fn decide(&self, cargo: &Cargo, location: &str, market_node: usize) -> Result<Decision> {
        let node = self
            .market
            .nodes
            .get(market_node)
            .ok_or_else(|| Error::Market(format!("market node {market_node} is missing")))?;

        if self.network.is_hub(location) {
            let price = node.prices_per_j.get(location).ok_or_else(|| {
                Error::Market(format!(
                    "market node {market_node} has no price for hub {location}"
                ))
            })?;
            let energy = cargo.delivered_energy_j(self.thermo, EnergyBasis::Gross)?;
            return Ok(Decision {
                value: price * energy,
                at_hub: true,
                selected: None,
                alternatives: Vec::new(),
            });
        }

        let sailed = self.sailed(cargo)?;

        let mut alternatives = Vec::new();
        for next in self.network.outgoing(location) {
            for (handling, after, ledger) in &sailed {
                let Some(total) = self.action_value(
                    after,
                    ledger,
                    next,
                    node,
                    node.discount_factor,
                    market_node,
                )?
                else {
                    continue;
                };
                alternatives.push(Alternative {
                    action: Action {
                        next_location: next.clone(),
                        handling: *handling,
                    },
                    value: total,
                    ledger: ledger.clone(),
                    after: after.clone(),
                });
            }
        }

        // Keep the first action that reaches the best value. The value path uses the
        // same rule, so a tie cannot report one action and price another.
        let mut best: Option<&Alternative> = None;
        for alternative in &alternatives {
            if best.is_none_or(|current| alternative.value > current.value) {
                best = Some(alternative);
            }
        }
        let selected = best.cloned();
        let value = selected
            .as_ref()
            .map(|alternative| alternative.value)
            .ok_or_else(|| Error::NoAction(format!("no voyage leaves {location}")))?;

        Ok(Decision {
            value,
            at_hub: false,
            selected,
            alternatives,
        })
    }

    fn sailed(&self, cargo: &Cargo) -> Result<Vec<(Handling, Cargo, SegmentLedger)>> {
        handling_options(self.ship)
            .into_iter()
            .map(|handling| {
                let (after, ledger) = operate_ticks(
                    self.thermo,
                    cargo,
                    self.ship,
                    self.conditions,
                    handling,
                    self.ship.substeps,
                )?;
                Ok((handling, after, ledger))
            })
            .collect()
    }

    fn action_value(
        &self,
        after: &Cargo,
        ledger: &SegmentLedger,
        next: &str,
        node: &MarketNode,
        discount: f64,
        market_node: usize,
    ) -> Result<Option<f64>> {
        let cost = ledger.propulsion_energy_purchased_j * node.fuel_price_per_j;
        if self.network.is_hub(next) {
            let price = node.prices_per_j.get(next).ok_or_else(|| {
                Error::Market(format!(
                    "market node {market_node} has no price for hub {next}"
                ))
            })?;
            let sale = price * after.delivered_energy_j(self.thermo, EnergyBasis::Gross)?;
            return Ok(Some(-cost + discount * sale));
        }
        if node.branches.is_empty() {
            return Ok(None);
        }
        let mut future = 0.0;
        for branch in &node.branches {
            let child = self.value(after, next, branch.to)?;
            future += branch.probability * child;
        }
        Ok(Some(-cost + discount * future))
    }
}

fn handling_options(ship: &Ship) -> Vec<Handling> {
    // Leaving the engines on purchased fuel while also venting every mole of vapour is
    // weakly dominated by burning that vapour: the cargo ends in the same state and the
    // fuel bill is no smaller. It is not offered. With a reliquefier, buying fuel while
    // the plant condenses the vapour is a different physical outcome and is offered.
    let mut options = vec![Handling {
        bog_use: BogUse::AsFuel,
        reliquefaction: Reliquefaction::Off,
    }];
    if ship.reliquefaction_capacity_mol_per_s > 0.0 {
        options.push(Handling {
            bog_use: BogUse::AsFuel,
            reliquefaction: Reliquefaction::AsAvailable,
        });
        options.push(Handling {
            bog_use: BogUse::BuyFuel,
            reliquefaction: Reliquefaction::AsAvailable,
        });
    }
    options
}
