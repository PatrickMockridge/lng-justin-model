use justin_core::{
    BogUse, Cargo, Conditions, EnergyBasis, Handling, LngThermo, Reliquefaction, Ship,
    operate_segment,
};

fn thermo() -> LngThermo {
    LngThermo::new().expect("Azoth builds the LNG mixture")
}

fn loaded_cargo(thermo: &LngThermo) -> Cargo {
    let composition = [0.92, 0.05, 0.02, 0.01];
    Cargo::from_composition(thermo, composition, 4.0e9, 120_000.0).expect("a saturated cargo")
}

fn ship() -> Ship {
    Ship {
        tank_ua_w_per_k: 500.0,
        propulsion_power_w: 15.0e6,
        substeps: 24,
        reliquefaction_capacity_mol_per_s: 100.0,
        reliquefaction_work_j_per_mol: 23_000.0,
        reliquefaction_efficiency: 0.4,
    }
}

fn conditions() -> Conditions {
    Conditions {
        duration_s: 86_400.0,
        sea_temperature_k: 288.0,
    }
}

#[test]
fn a_day_at_sea_loses_vapour_and_keeps_the_books() {
    let thermo = thermo();
    let cargo = loaded_cargo(&thermo);
    let (after, ledger) = operate_segment(
        &thermo,
        &cargo,
        &ship(),
        &conditions(),
        Handling::engines_on_bog(),
    )
    .expect("the segment operates");

    println!(
        "T={:.3} K, cargo={:.3} mol, BOG={:.3} mol, burned={:.3}, vented={:.3}, fuel bought={:.3} GJ, energy residual={:.3e} J",
        cargo.temperature_k(),
        cargo.total_moles(),
        ledger.bog_generated_moles,
        ledger.bog_burned_moles,
        ledger.bog_vented_moles,
        ledger.propulsion_energy_purchased_j / 1.0e9,
        ledger.energy_residual_j()
    );

    assert!(ledger.bog_generated_moles > 0.0);
    assert!(after.total_moles() < cargo.total_moles());
    assert!(
        ledger.bog_burned_moles
            + ledger.bog_reliquefied_moles
            + ledger.reliquefaction_fuel_moles
            + ledger.bog_vented_moles
            <= ledger.bog_generated_moles * (1.0 + 1.0e-9)
    );
    assert!(
        (after.total_moles() + ledger.bog_generated_moles
            - ledger.bog_reliquefied_moles
            - ledger.initial_moles)
            .abs()
            / ledger.initial_moles
            < 1.0e-9
    );
    assert!(ledger.energy_residual_j().abs() < 1.0e-3 * ledger.heat_in_j);
    assert!(
        after
            .delivered_energy_j(&thermo, EnergyBasis::Gross)
            .unwrap()
            > 0.0
    );
}

#[test]
fn reliquefaction_returns_vapour_to_the_cargo_at_a_fuel_cost() {
    let thermo = thermo();
    let cargo = loaded_cargo(&thermo);
    let handling = Handling {
        bog_use: BogUse::BuyFuel,
        reliquefaction: Reliquefaction::AsAvailable,
    };
    let (after, ledger) =
        operate_segment(&thermo, &cargo, &ship(), &conditions(), handling).unwrap();

    println!(
        "BOG={:.0}, reliquefied={:.0}, work fuel={:.0}, vented={:.0}, cargo lost={:.0}, rejected={:.3} GJ, residual={:.3e} J",
        ledger.bog_generated_moles,
        ledger.bog_reliquefied_moles,
        ledger.reliquefaction_fuel_moles,
        ledger.bog_vented_moles,
        cargo.total_moles() - after.total_moles(),
        ledger.reliquefaction_heat_rejected_j / 1.0e9,
        ledger.energy_residual_j()
    );

    assert!(ledger.bog_reliquefied_moles > 0.0);
    assert!(ledger.reliquefaction_fuel_moles > 0.0);
    assert!(cargo.total_moles() - after.total_moles() < ledger.bog_generated_moles / 10.0);
    assert!(ledger.reliquefaction_heat_rejected_j > 0.0);
    assert!(ledger.energy_residual_j().abs() < 1.0e-3 * ledger.heat_in_j);
}
