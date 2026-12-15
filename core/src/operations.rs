//! The voyage operation: physical state in, physical state and ledger out.
//!
//! Nothing here knows a price. Heat enters, vapour forms, the operator routes it, and the
//! remaining liquid is the next state. What that is worth is decided in the valuation.

use serde::{Deserialize, Serialize};

use crate::cargo::Cargo;
use crate::error::{Error, Result};
use crate::thermo::{EnergyBasis, LngThermo, N_COMPONENTS};

/// The vessel properties the first operation needs.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Ship {
    /// Overall heat-transfer coefficient from sea to cargo, in W/K.
    pub tank_ua_w_per_k: f64,
    /// Propulsion power demanded while under way, in W.
    pub propulsion_power_w: f64,
    /// Number of internal steps used to integrate one voyage interval.
    pub substeps: u32,
    /// Maximum reliquefier throughput, in mol/s. Zero means the ship has no plant.
    pub reliquefaction_capacity_mol_per_s: f64,
    /// Shaft work needed to condense one mole of boil-off, in J/mol.
    pub reliquefaction_work_j_per_mol: f64,
    /// Fraction of the fuel value of gas burned for the plant that becomes shaft work.
    pub reliquefaction_efficiency: f64,
}

/// Exogenous conditions over one voyage interval.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Conditions {
    /// Length of the interval, in seconds.
    pub duration_s: f64,
    /// Sea temperature surrounding the tanks, in kelvin.
    pub sea_temperature_k: f64,
}

/// Which fuel the main engines use when the cargo is also making vapour.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BogUse {
    /// Burn cargo vapour in the main engines up to the propulsion demand.
    AsFuel,
    /// Leave the main engines on purchased fuel.
    BuyFuel,
}

/// Whether the reliquefier is run on the vapour left after the engines.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Reliquefaction {
    /// Do not run it.
    Off,
    /// Run it at its capacity on whatever vapour remains.
    AsAvailable,
}

/// How the ship handles the vapour made during one interval.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Handling {
    pub bog_use: BogUse,
    pub reliquefaction: Reliquefaction,
}

impl Handling {
    /// The simplest policy: engines on cargo vapour and no reliquefaction.
    pub fn engines_on_bog() -> Self {
        Self {
            bog_use: BogUse::AsFuel,
            reliquefaction: Reliquefaction::Off,
        }
    }
}

/// The material and energy account of one voyage interval.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SegmentLedger {
    pub initial_moles: f64,
    pub final_moles: f64,
    pub heat_in_j: f64,
    pub bog_generated_moles: f64,
    pub bog_burned_moles: f64,
    pub bog_reliquefied_moles: f64,
    pub reliquefaction_fuel_moles: f64,
    pub bog_vented_moles: f64,
    pub bog_energy_generated_j: f64,
    pub propulsion_energy_required_j: f64,
    pub propulsion_energy_from_bog_j: f64,
    pub propulsion_energy_purchased_j: f64,
    pub initial_enthalpy_j: f64,
    pub final_enthalpy_j: f64,
    pub vapour_out_enthalpy_j: f64,
    /// Heat the reliquefier takes out of the cargo and rejects to its surroundings.
    pub reliquefaction_heat_rejected_j: f64,
}

impl SegmentLedger {
    /// How far the energy account fails to close, in joules.
    pub fn energy_residual_j(&self) -> f64 {
        self.initial_enthalpy_j + self.heat_in_j
            - self.final_enthalpy_j
            - self.vapour_out_enthalpy_j
            - self.reliquefaction_heat_rejected_j
    }

    /// Add a following interval to this account, keeping the original opening state.
    pub(crate) fn absorb(&mut self, next: &Self) {
        self.final_moles = next.final_moles;
        self.heat_in_j += next.heat_in_j;
        self.bog_generated_moles += next.bog_generated_moles;
        self.bog_burned_moles += next.bog_burned_moles;
        self.bog_reliquefied_moles += next.bog_reliquefied_moles;
        self.reliquefaction_fuel_moles += next.reliquefaction_fuel_moles;
        self.bog_vented_moles += next.bog_vented_moles;
        self.bog_energy_generated_j += next.bog_energy_generated_j;
        self.propulsion_energy_required_j += next.propulsion_energy_required_j;
        self.propulsion_energy_from_bog_j += next.propulsion_energy_from_bog_j;
        self.propulsion_energy_purchased_j += next.propulsion_energy_purchased_j;
        self.final_enthalpy_j = next.final_enthalpy_j;
        self.vapour_out_enthalpy_j += next.vapour_out_enthalpy_j;
        self.reliquefaction_heat_rejected_j += next.reliquefaction_heat_rejected_j;
    }
}

impl Ship {
    /// Check the vessel parameters once, before they are used in a balance.
    pub fn validate(&self) -> Result<()> {
        if !self.tank_ua_w_per_k.is_finite() || self.tank_ua_w_per_k < 0.0 {
            return Err(Error::Input(format!(
                "tank UA must be finite and non-negative, not {}",
                self.tank_ua_w_per_k
            )));
        }
        if !self.propulsion_power_w.is_finite() || self.propulsion_power_w < 0.0 {
            return Err(Error::Input(format!(
                "propulsion power must be finite and non-negative, not {}",
                self.propulsion_power_w
            )));
        }
        if self.substeps == 0 {
            return Err(Error::Input("at least one substep is required".into()));
        }
        if !self.reliquefaction_capacity_mol_per_s.is_finite()
            || self.reliquefaction_capacity_mol_per_s < 0.0
        {
            return Err(Error::Input(
                "reliquefaction capacity must be finite and non-negative".into(),
            ));
        }
        if self.reliquefaction_capacity_mol_per_s > 0.0 {
            if !self.reliquefaction_work_j_per_mol.is_finite()
                || self.reliquefaction_work_j_per_mol < 0.0
            {
                return Err(Error::Input(
                    "reliquefaction work must be finite and non-negative".into(),
                ));
            }
            if !self.reliquefaction_efficiency.is_finite()
                || self.reliquefaction_efficiency <= 0.0
                || self.reliquefaction_efficiency > 1.0
            {
                return Err(Error::Input(
                    "reliquefaction efficiency must lie in (0, 1]".into(),
                ));
            }
        }
        Ok(())
    }
}

impl Conditions {
    pub(crate) fn validate(&self) -> Result<()> {
        if !self.duration_s.is_finite() || self.duration_s <= 0.0 {
            return Err(Error::Input(format!(
                "interval duration must be finite and positive, not {}",
                self.duration_s
            )));
        }
        if !self.sea_temperature_k.is_finite() || self.sea_temperature_k <= 0.0 {
            return Err(Error::Input(format!(
                "sea temperature must be finite and positive, not {}",
                self.sea_temperature_k
            )));
        }
        Ok(())
    }
}

/// Advance one cargo through one interval at fixed pressure.
pub fn operate_segment(
    thermo: &LngThermo,
    cargo: &Cargo,
    ship: &Ship,
    conditions: &Conditions,
    handling: Handling,
) -> Result<(Cargo, SegmentLedger)> {
    ship.validate()?;
    conditions.validate()?;

    let pressure = cargo.pressure_pa();
    let initial_composition = cargo.composition();
    let initial_moles = cargo.total_moles();
    let (initial_temperature, initial_h_per_mole) =
        thermo.saturated_liquid_enthalpy(pressure, &initial_composition)?;
    let initial_enthalpy_j = initial_h_per_mole * initial_moles;

    if conditions.sea_temperature_k <= initial_temperature {
        return Err(Error::Input(format!(
            "sea at {} K is not warmer than the saturated cargo at {} K; \
             this operation models heat ingress, not cooling",
            conditions.sea_temperature_k, initial_temperature
        )));
    }

    let dt = conditions.duration_s / f64::from(ship.substeps);
    let mut state = cargo.clone();
    let mut heat_in_j = 0.0;
    let mut bog_generated_moles = 0.0;
    let mut bog_burned_moles = 0.0;
    let mut bog_reliquefied_moles = 0.0;
    let mut reliquefaction_fuel_moles = 0.0;
    let mut bog_vented_moles = 0.0;
    let mut bog_energy_generated_j = 0.0;
    let mut propulsion_energy_required_j = 0.0;
    let mut propulsion_energy_from_bog_j = 0.0;
    let mut propulsion_energy_purchased_j = 0.0;
    let mut vapour_out_enthalpy_j = 0.0;
    let mut reliquefaction_heat_rejected_j = 0.0;

    for _ in 0..ship.substeps {
        let n_before = state.total_moles();
        let z = state.composition();
        let heat_j =
            ship.tank_ua_w_per_k * (conditions.sea_temperature_k - state.temperature_k()) * dt;

        if heat_j <= 0.0 {
            return Err(Error::Input(
                "heat ingress became non-positive during the interval".into(),
            ));
        }
        let vaporisation = thermo.vaporise(pressure, &z, n_before, heat_j)?;
        let vapour_moles = n_before * vaporisation.vapour_fraction;
        let liquid_moles = n_before - vapour_moles;
        let demand_j = ship.propulsion_power_w * dt;

        if vapour_moles > 0.0 {
            let cv = thermo.molar_calorific_value(&vaporisation.vapour, EnergyBasis::Gross)?;
            let bog_energy_j = vapour_moles * cv;

            let engine_burn = match handling.bog_use {
                BogUse::AsFuel => (demand_j / cv).min(vapour_moles).max(0.0),
                BogUse::BuyFuel => 0.0,
            };
            let after_engine = vapour_moles - engine_burn;
            let purchased = (demand_j - engine_burn * cv).max(0.0);

            let (reliquefy, work_fuel, vented) = if handling.reliquefaction
                == Reliquefaction::AsAvailable
                && ship.reliquefaction_capacity_mol_per_s > 0.0
                && after_engine > 0.0
            {
                let fuel_per_mole =
                    ship.reliquefaction_work_j_per_mol / (ship.reliquefaction_efficiency * cv);
                let by_mass = after_engine / (1.0 + fuel_per_mole);
                let by_capacity = ship.reliquefaction_capacity_mol_per_s * dt;
                let reliquefy = by_mass.min(by_capacity).max(0.0);
                let work_fuel = reliquefy * fuel_per_mole;
                let vented = (after_engine - reliquefy - work_fuel).max(0.0);
                (reliquefy, work_fuel, vented)
            } else {
                (0.0, 0.0, after_engine)
            };

            bog_generated_moles += vapour_moles;
            bog_burned_moles += engine_burn;
            bog_reliquefied_moles += reliquefy;
            reliquefaction_fuel_moles += work_fuel;
            bog_vented_moles += vented;
            bog_energy_generated_j += bog_energy_j;
            propulsion_energy_required_j += demand_j;
            propulsion_energy_from_bog_j += engine_burn * cv;
            propulsion_energy_purchased_j += purchased;

            let vapour_leaving = vapour_moles - reliquefy;
            vapour_out_enthalpy_j += vapour_leaving * vaporisation.final_vapour_enthalpy_j_per_mol;

            let final_species: [f64; N_COMPONENTS] = std::array::from_fn(|i| {
                liquid_moles * vaporisation.liquid[i] + reliquefy * vaporisation.vapour[i]
            });

            if reliquefy > 0.0 {
                let mixed = Cargo::saturated_liquid(thermo, final_species, pressure)?;
                let final_h_per_mole = thermo
                    .saturated_liquid_enthalpy(pressure, &mixed.composition())?
                    .1;
                let final_h_j = final_h_per_mole * mixed.total_moles();
                let initial_h_j = n_before * vaporisation.initial_liquid_enthalpy_j_per_mol;
                let rejected = initial_h_j + heat_j
                    - final_h_j
                    - vapour_leaving * vaporisation.final_vapour_enthalpy_j_per_mol;
                reliquefaction_heat_rejected_j += rejected.max(0.0);
                state = mixed;
            } else {
                state = state.after_flash(final_species, vaporisation.temperature_k);
            }
        } else {
            propulsion_energy_required_j += demand_j;
            propulsion_energy_purchased_j += demand_j;
        }

        heat_in_j += heat_j;
    }

    let final_composition = state.composition();
    let final_moles = state.total_moles();
    let (_, final_h_per_mole) = thermo.saturated_liquid_enthalpy(pressure, &final_composition)?;
    let final_enthalpy_j = final_h_per_mole * final_moles;

    let ledger = SegmentLedger {
        initial_moles,
        final_moles,
        heat_in_j,
        bog_generated_moles,
        bog_burned_moles,
        bog_reliquefied_moles,
        reliquefaction_fuel_moles,
        bog_vented_moles,
        bog_energy_generated_j,
        propulsion_energy_required_j,
        propulsion_energy_from_bog_j,
        propulsion_energy_purchased_j,
        initial_enthalpy_j,
        final_enthalpy_j,
        vapour_out_enthalpy_j,
        reliquefaction_heat_rejected_j,
    };

    Ok((state, ledger))
}

/// Advance one cargo through a fixed number of the ship's model ticks.
///
/// A full interval has [`Ship::substeps`] ticks. Each tick is the same one-substep operation,
/// so advancing a leg in any number of requests produces the same sequence of states. The
/// cumulative account opens at the first tick and closes at the last.
pub fn operate_ticks(
    thermo: &LngThermo,
    cargo: &Cargo,
    ship: &Ship,
    conditions: &Conditions,
    handling: Handling,
    ticks: u32,
) -> Result<(Cargo, SegmentLedger)> {
    ship.validate()?;
    conditions.validate()?;
    if ticks == 0 || ticks > ship.substeps {
        return Err(Error::Input(format!(
            "tick count must lie in 1..={}, not {ticks}",
            ship.substeps
        )));
    }

    let tick_duration_s = conditions.duration_s / f64::from(ship.substeps);
    let mut tick_ship = *ship;
    tick_ship.substeps = 1;
    let tick_conditions = Conditions {
        duration_s: tick_duration_s,
        sea_temperature_k: conditions.sea_temperature_k,
    };

    let mut state = cargo.clone();
    let mut ledger: Option<SegmentLedger> = None;
    for _ in 0..ticks {
        let (next, step) = operate_segment(thermo, &state, &tick_ship, &tick_conditions, handling)?;
        match &mut ledger {
            Some(account) => account.absorb(&step),
            None => ledger = Some(step),
        }
        state = next;
    }

    Ok((state, ledger.expect("tick count is positive")))
}
