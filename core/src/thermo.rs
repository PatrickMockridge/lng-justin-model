//! The Azoth boundary.
//!
//! This module holds no correlations. It builds the mixture once and exposes the few
//! equilibrium and property calculations the cargo operation composes. Names and values
//! stay in Azoth; this is the adapter that gives them to the voyage model.

use azoth_core::units::{joules_per_mole, kelvins, pascals};
use azoth_eos::mixture::Mixture;
use azoth_eos::molar_enthalpy_entropy::IdealGasModel;
use azoth_eos::{Cubic, Phase, bubble_pressure, databank, molar_enthalpy_entropy, ph_flash};
use azoth_standards::iso6976;

use crate::error::{Error, Result};

/// The components the first cargo model carries, in the order every vector uses.
///
/// Nitrogen is first to leave the liquid and methane follows; keeping both in the vector
/// is what lets the remaining LNG change quality over a voyage rather than only shrink.
pub const LNG_COMPONENTS: [&str; 4] = ["methane", "ethane", "propane", "nitrogen"];

/// Number of components in an LNG vector.
pub const N_COMPONENTS: usize = LNG_COMPONENTS.len();

/// Calorific basis for gas value and fuel substitution.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnergyBasis {
    /// Superior (gross) calorific value.
    Gross,
    /// Inferior (net) calorific value.
    Net,
}

/// A saturated-liquid state at a given pressure.
#[derive(Debug, Clone)]
pub(crate) struct BubblePoint {
    pub temperature_k: f64,
    pub z_liquid: f64,
    pub incipient: Vec<f64>,
}

/// The mixture and its ideal-gas heat-capacity polynomials.
#[derive(Debug, Clone)]
pub struct LngThermo {
    mixture: Mixture,
    ideal_gas: IdealGasModel,
}

/// The equilibrium state produced by adding heat to saturated liquid at fixed pressure.
#[derive(Debug, Clone)]
pub(crate) struct Vaporisation {
    pub temperature_k: f64,
    pub liquid: Vec<f64>,
    pub vapour: Vec<f64>,
    pub vapour_fraction: f64,
    /// Enthalpy of the whole feed before the heat was added, in J/mol.
    pub initial_liquid_enthalpy_j_per_mol: f64,
    /// Enthalpy of the vapour produced, in J/mol of vapour.
    pub final_vapour_enthalpy_j_per_mol: f64,
}

impl LngThermo {
    /// Build the LNG mixture Azoth will evaluate.
    pub fn new() -> Result<Self> {
        let (mixture, ideal_gas) = databank::mixture_of(&LNG_COMPONENTS, Cubic::Pr, None)?;
        Ok(Self { mixture, ideal_gas })
    }

    /// Check a composition vector before it reaches Azoth.
    pub(crate) fn check_composition(z: &[f64], what: &str) -> Result<()> {
        if z.len() != N_COMPONENTS {
            return Err(Error::Input(format!(
                "{what} has {} components, expected {N_COMPONENTS}",
                z.len()
            )));
        }
        if z.iter().any(|v| !v.is_finite() || *v < 0.0) {
            return Err(Error::Input(format!(
                "{what} must contain finite non-negative mole fractions"
            )));
        }
        let sum: f64 = z.iter().sum();
        if (sum - 1.0).abs() > 1.0e-9 || sum == 0.0 {
            return Err(Error::Input(format!("{what} must sum to one, not {sum}")));
        }
        Ok(())
    }

    /// The saturated-liquid state at a pressure.
    ///
    /// Azoth's bubble-temperature solver refuses methane-rich mixtures at these pressures:
    /// its trivial-solution guard fires before it finds the low-temperature bubble point.
    /// Azoth's bubble pressure is well behaved there, so the temperature is found by
    /// inverting that calculation. The physics remains Azoth's; this is the root find
    /// around it.
    pub(crate) fn bubble_point(&self, pressure_pa: f64, x: &[f64]) -> Result<BubblePoint> {
        Self::check_composition(x, "liquid composition")?;
        let mut lo = 80.0;
        let mut hi = 170.0;
        let p_lo = bubble_pressure(&self.mixture, kelvins(lo), x)?
            .pressure
            .value;
        let p_hi = bubble_pressure(&self.mixture, kelvins(hi), x)?
            .pressure
            .value;
        if pressure_pa < p_lo || pressure_pa > p_hi {
            return Err(Error::Input(format!(
                "pressure {pressure_pa} Pa is outside the bubble-pressure range \
                 {p_lo:.1}..{p_hi:.1} Pa this model can invert for the given composition"
            )));
        }

        let f = |temperature: f64| -> Result<f64> {
            Ok(bubble_pressure(&self.mixture, kelvins(temperature), x)?
                .pressure
                .value
                - pressure_pa)
        };

        // Secant steps inside a bracket. The endpoints are already evaluated; a linear
        // estimate from them starts close to the answer for the pressures this model uses.
        let mut x0 = lo + (pressure_pa - p_lo) / (p_hi - p_lo) * (hi - lo);
        let mut f0 = f(x0)?;
        let mut x1 = (x0 + 2.0).min(hi - 1.0e-6);
        let mut f1 = f(x1)?;
        if f0.abs() > f1.abs() {
            std::mem::swap(&mut x0, &mut x1);
            std::mem::swap(&mut f0, &mut f1);
        }
        for _ in 0..40 {
            if f1.abs() < 1.0e-3 {
                break;
            }
            let denominator = f1 - f0;
            let step = if denominator.abs() > 1.0e-12 {
                x1 - f1 * (x1 - x0) / denominator
            } else {
                0.5 * (lo + hi)
            };
            let x2 = if step > lo && step < hi {
                step
            } else {
                0.5 * (lo + hi)
            };
            let f2 = f(x2)?;
            if f2 < 0.0 {
                lo = x2;
            } else {
                hi = x2;
            }
            if (x2 - x1).abs() < 1.0e-8 || f2.abs() < 1.0e-3 {
                x1 = x2;
                f1 = f2;
                break;
            }
            x0 = x1;
            f0 = f1;
            x1 = x2;
            f1 = f2;
        }
        if !f1.is_finite() || f1.abs() >= 1.0e-2 {
            // One bisection sweep is a cheap guard against a secant step that stalled.
            for _ in 0..60 {
                let mid = 0.5 * (lo + hi);
                let fm = f(mid)?;
                if fm < 0.0 {
                    lo = mid;
                } else {
                    hi = mid;
                }
                if hi - lo < 1.0e-7 || fm.abs() < 1.0e-3 {
                    x1 = mid;
                    break;
                }
            }
        }

        let temperature_k = x1;
        let result = bubble_pressure(&self.mixture, kelvins(temperature_k), x)?;
        Ok(BubblePoint {
            temperature_k,
            z_liquid: result.z_liquid,
            incipient: result.incipient,
        })
    }

    /// The vapour composition in equilibrium with saturated liquid at a pressure.
    ///
    /// This is the composition of the next bubble of vapour: what leaves the cargo at
    /// the margin. Reports use it to put a value on boil-off without a separate price.
    pub fn bog_composition(
        &self,
        pressure_pa: f64,
        composition: &[f64],
    ) -> Result<[f64; N_COMPONENTS]> {
        let bubble = self.bubble_point(pressure_pa, composition)?;
        Ok(std::array::from_fn(|i| bubble.incipient[i]))
    }

    /// The bubble temperature and molar enthalpy of a saturated liquid.
    pub(crate) fn saturated_liquid_enthalpy(
        &self,
        pressure_pa: f64,
        x: &[f64],
    ) -> Result<(f64, f64)> {
        Self::check_composition(x, "liquid composition")?;
        let bubble = self.bubble_point(pressure_pa, x)?;
        let h = self.molar_enthalpy(bubble.temperature_k, pressure_pa, x, bubble.z_liquid)?;
        Ok((bubble.temperature_k, h))
    }

    /// Molar enthalpy of one equilibrium phase at a state.
    pub(crate) fn molar_enthalpy(
        &self,
        temperature_k: f64,
        pressure_pa: f64,
        z: &[f64],
        compressibility: f64,
    ) -> Result<f64> {
        let result = molar_enthalpy_entropy(
            &self.mixture,
            &self.ideal_gas,
            kelvins(temperature_k),
            pascals(pressure_pa),
            z,
            compressibility,
        )?;
        Ok(result.h.value)
    }

    /// Add heat to saturated liquid at fixed pressure and return the equilibrium split.
    ///
    /// The flash is in molar enthalpy and overall composition: the feed keeps every mole
    /// while the heat is applied. Removing the vapour afterwards is the cargo operation's
    /// job, and is what changes the composition of the liquid left behind.
    pub(crate) fn vaporise(
        &self,
        pressure_pa: f64,
        z: &[f64],
        initial_moles: f64,
        heat_j: f64,
    ) -> Result<Vaporisation> {
        Self::check_composition(z, "cargo composition")?;
        if !initial_moles.is_finite() || initial_moles <= 0.0 {
            return Err(Error::Input(format!(
                "cargo moles must be finite and positive, not {initial_moles}"
            )));
        }
        if !heat_j.is_finite() {
            return Err(Error::Input("heat input must be finite".into()));
        }

        let bubble = self.bubble_point(pressure_pa, z)?;
        let bubble_t = bubble.temperature_k;
        let initial_h = self.molar_enthalpy(bubble_t, pressure_pa, z, bubble.z_liquid)?;

        let target_h = initial_h + heat_j / initial_moles;
        let result = ph_flash(
            &self.mixture,
            &self.ideal_gas,
            pascals(pressure_pa),
            joules_per_mole(target_h),
            z,
        )?;

        if result.phase == Phase::AllLiquid || result.vapour_fraction.is_none() {
            // A positive heat input at the bubble point should produce a two-phase
            // state. A single liquid answer means the state was not saturated or the
            // solver did not enter the two-phase region; neither is silently accepted.
            if heat_j > 0.0 {
                return Err(Error::Input(
                    "heating a saturated liquid produced no vapour".into(),
                ));
            }
            let final_h =
                self.molar_enthalpy(result.temperature.value, pressure_pa, z, result.z_liquid)?;
            return Ok(Vaporisation {
                temperature_k: result.temperature.value,
                liquid: result.x,
                vapour: z.to_vec(),
                vapour_fraction: 0.0,
                initial_liquid_enthalpy_j_per_mol: initial_h,
                final_vapour_enthalpy_j_per_mol: final_h,
            });
        }

        let beta = result.vapour_fraction.unwrap_or(0.0);
        let final_vapour_h = self.molar_enthalpy(
            result.temperature.value,
            pressure_pa,
            &result.y,
            result.z_vapour,
        )?;

        Ok(Vaporisation {
            temperature_k: result.temperature.value,
            liquid: result.x,
            vapour: result.y,
            vapour_fraction: beta,
            initial_liquid_enthalpy_j_per_mol: initial_h,
            final_vapour_enthalpy_j_per_mol: final_vapour_h,
        })
    }

    /// Molar calorific value of a gas mixture, in J/mol.
    pub fn molar_calorific_value(&self, composition: &[f64], basis: EnergyBasis) -> Result<f64> {
        Self::check_composition(composition, "gas composition")?;
        let names: Vec<String> = LNG_COMPONENTS.iter().map(|s| (*s).to_owned()).collect();
        let result = iso6976(&names, composition, kelvins(288.15), kelvins(298.15))?;
        Ok(match basis {
            EnergyBasis::Gross => result.superior_calorific_value.value,
            EnergyBasis::Net => result.inferior_calorific_value.value,
        })
    }
}
