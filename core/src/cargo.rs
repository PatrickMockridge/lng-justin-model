//! What is physically aboard.
//!
//! A cargo is a set of component moles in a saturated liquid state. The temperature is
//! derived from composition and pressure through Azoth; storing it is for reporting and
//! for the heat-transfer step, not a second degree of freedom.

use serde::Serialize;

use crate::error::{Error, Result};
use crate::thermo::{EnergyBasis, LngThermo, N_COMPONENTS};

/// The material state of a cargo while it is liquid in a tank.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Cargo {
    component_moles: [f64; N_COMPONENTS],
    pressure_pa: f64,
    temperature_k: f64,
}

impl Cargo {
    /// A saturated liquid cargo, with its bubble temperature found through Azoth.
    pub fn saturated_liquid(
        thermo: &LngThermo,
        component_moles: [f64; N_COMPONENTS],
        pressure_pa: f64,
    ) -> Result<Self> {
        if component_moles.iter().any(|m| !m.is_finite() || *m < 0.0)
            || component_moles.iter().sum::<f64>() <= 0.0
        {
            return Err(Error::Input(
                "a cargo needs finite non-negative component moles with a positive total".into(),
            ));
        }
        if !pressure_pa.is_finite() || pressure_pa <= 0.0 {
            return Err(Error::Input(format!(
                "cargo pressure must be finite and positive, not {pressure_pa}"
            )));
        }

        let total = component_moles.iter().sum::<f64>();
        let composition = component_moles.map(|m| m / total);
        let temperature_k = thermo
            .bubble_point(pressure_pa, &composition)?
            .temperature_k;

        Ok(Self {
            component_moles,
            pressure_pa,
            temperature_k,
        })
    }

    /// A saturated liquid cargo from mole fractions and a total amount.
    pub fn from_composition(
        thermo: &LngThermo,
        composition: [f64; N_COMPONENTS],
        total_moles: f64,
        pressure_pa: f64,
    ) -> Result<Self> {
        LngThermo::check_composition(&composition, "cargo composition")?;
        if !total_moles.is_finite() || total_moles <= 0.0 {
            return Err(Error::Input(format!(
                "total cargo moles must be finite and positive, not {total_moles}"
            )));
        }
        Self::saturated_liquid(thermo, composition.map(|x| x * total_moles), pressure_pa)
    }

    /// Component moles in the fixed LNG component order.
    pub fn component_moles(&self) -> &[f64; N_COMPONENTS] {
        &self.component_moles
    }

    /// Total moles currently aboard.
    pub fn total_moles(&self) -> f64 {
        self.component_moles.iter().sum()
    }

    /// Mole fractions of the current cargo.
    pub fn composition(&self) -> [f64; N_COMPONENTS] {
        let total = self.total_moles();
        self.component_moles
            .map(|m| if total > 0.0 { m / total } else { 0.0 })
    }

    /// Tank pressure in pascals.
    pub fn pressure_pa(&self) -> f64 {
        self.pressure_pa
    }

    /// Current liquid temperature in kelvin, as found at the last saturation calculation.
    pub fn temperature_k(&self) -> f64 {
        self.temperature_k
    }

    /// The energy the current cargo would deliver on vaporisation, in joules.
    pub fn delivered_energy_j(&self, thermo: &LngThermo, basis: EnergyBasis) -> Result<f64> {
        let composition = self.composition();
        let per_mole = thermo.molar_calorific_value(&composition, basis)?;
        Ok(per_mole * self.total_moles())
    }

    /// Replace the contents after a calculation while keeping the same vessel pressure.
    pub(crate) fn after_flash(
        &self,
        component_moles: [f64; N_COMPONENTS],
        temperature_k: f64,
    ) -> Self {
        Self {
            component_moles,
            pressure_pa: self.pressure_pa,
            temperature_k,
        }
    }
}
