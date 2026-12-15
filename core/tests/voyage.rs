use std::collections::{BTreeMap, BTreeSet};

use justin_core::{
    Action, CargoSpec, Conditions, Network, Ship, TwoHubMarket, Voyage, VoyagePhase, VoyageStart,
};

fn ship() -> Ship {
    Ship {
        tank_ua_w_per_k: 500.0,
        propulsion_power_w: 15.0e6,
        substeps: 2,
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

fn network() -> Network {
    let locations: BTreeSet<String> = ["origin", "junction", "hub_a", "hub_b"]
        .into_iter()
        .map(str::to_owned)
        .collect();
    let hubs: BTreeSet<String> = ["hub_a", "hub_b"].into_iter().map(str::to_owned).collect();
    let edges = BTreeMap::from([
        (
            "origin".to_owned(),
            vec!["junction".into(), "hub_a".into(), "hub_b".into()],
        ),
        ("junction".to_owned(), vec!["hub_a".into(), "hub_b".into()]),
    ]);
    Network::new(locations, hubs, edges).unwrap()
}

fn start(seed: u64) -> VoyageStart {
    VoyageStart {
        ship: ship(),
        conditions: conditions(),
        cargo: CargoSpec {
            composition: [0.92, 0.05, 0.02, 0.01],
            total_moles: 4.0e9,
            pressure_pa: 120_000.0,
        },
        network: network(),
        origin: "origin".to_owned(),
        seed,
        market_controls: TwoHubMarket {
            hub_a: "hub_a".into(),
            hub_b: "hub_b".into(),
            forward_price_per_j: 9.0e-9,
            spread_per_j: 3.0e-9,
            probability_a_tight: 0.5,
            fuel_price_per_j: 10.0e-9,
            discount_factor: 0.99,
        },
    }
}

fn close(a: f64, b: f64, tolerance: f64) -> bool {
    (a - b).abs() <= tolerance * a.abs().max(b.abs()).max(1.0)
}

#[test]
fn a_voyage_advances_in_fixed_ticks_and_closes_its_books() {
    let mut voyage = Voyage::new(start(0)).unwrap();
    let initial = voyage.value().unwrap();
    assert!(initial.valuation_is_current);
    let decision = initial
        .valuation
        .as_ref()
        .unwrap()
        .decision
        .clone()
        .unwrap();
    let selected = decision.selected.clone().expect("a selected action");
    let initial_option = initial.valuation.as_ref().unwrap().option.as_ref().unwrap();
    assert!(initial_option.flexibility >= -1.0e-6);
    assert!(initial_option.full + 1.0e-6 >= initial_option.best_single_hub);

    let chosen = voyage.choose(selected.action.clone()).unwrap();
    assert_eq!(chosen.phase, VoyagePhase::Sailing);
    assert!(!chosen.valuation_is_current);

    let at_departure = voyage.value().unwrap();
    let option = at_departure
        .valuation
        .as_ref()
        .unwrap()
        .option
        .as_ref()
        .unwrap();
    assert!(
        close(option.full, selected.value, 1.0e-9),
        "mid-leg value at departure {} should match the chosen action {}",
        option.full,
        selected.value
    );
    assert!(
        option.full + 1.0e-6 >= option.best_single_hub,
        "flexible value must cover the best commitment"
    );

    let mut snapshots = Vec::new();
    for _ in 0..ship().substeps {
        snapshots.push(voyage.advance(1).unwrap());
    }
    let at_junction = snapshots.last().unwrap();
    assert_eq!(at_junction.phase, VoyagePhase::Decision);
    assert!(at_junction.revealed.is_some());
    assert_eq!(at_junction.location, "junction");
    assert!(at_junction.leg_ledger.is_some());
    let ledger = at_junction.ledger.as_ref().unwrap();
    assert!(ledger.energy_residual_j().abs() < 1.0e-3 * ledger.heat_in_j);
    assert!(close(
        ledger.initial_moles,
        initial.cargo.total_moles(),
        1.0e-12
    ));
    assert!(close(
        ledger.final_moles,
        at_junction.cargo.total_moles(),
        1.0e-12
    ));

    let at_junction_value = voyage.value().unwrap();
    let decision = at_junction_value
        .valuation
        .as_ref()
        .unwrap()
        .decision
        .clone()
        .unwrap();
    let selected = decision.selected.clone().expect("a selected hub");
    voyage.choose(selected.action).unwrap();
    for _ in 0..ship().substeps {
        voyage.advance(1).unwrap();
    }
    let delivered = voyage.advance(1).unwrap();
    assert_eq!(delivered.phase, VoyagePhase::Delivered);
    assert!(delivered.delivery.is_some());
    assert!(close(
        delivered.elapsed_s,
        2.0 * conditions().duration_s,
        1.0e-12
    ));
}

#[test]
fn splitting_an_advance_does_not_change_the_voyage() {
    let mut whole = Voyage::new(start(0)).unwrap();
    let initial = whole.value().unwrap();
    let selected = initial
        .valuation
        .unwrap()
        .decision
        .unwrap()
        .selected
        .unwrap();
    whole.choose(selected.action.clone()).unwrap();
    let after_whole = whole.advance(ship().substeps).unwrap();

    let mut split = Voyage::new(start(0)).unwrap();
    split.value().unwrap();
    split.choose(selected.action).unwrap();
    let mut after_split = split.snapshot().unwrap();
    for _ in 0..ship().substeps {
        after_split = split.advance(1).unwrap();
    }

    assert_eq!(after_whole.phase, after_split.phase);
    assert_eq!(after_whole.location, after_split.location);
    assert!(close(after_whole.elapsed_s, after_split.elapsed_s, 1.0e-12));
    for (a, b) in after_whole
        .cargo
        .component_moles()
        .iter()
        .zip(after_split.cargo.component_moles())
    {
        assert!(close(*a, *b, 1.0e-12));
    }
    assert!(close(
        after_whole.ledger.as_ref().unwrap().bog_generated_moles,
        after_split.ledger.as_ref().unwrap().bog_generated_moles,
        1.0e-12
    ));
}

#[test]
fn a_decision_cannot_use_the_branch_that_has_not_been_revealed() {
    let mut a = Voyage::new(start(0)).unwrap();
    let mut b = Voyage::new(start(1)).unwrap();

    let va = a.value().unwrap();
    let vb = b.value().unwrap();
    assert!(close(
        va.valuation.as_ref().unwrap().option.as_ref().unwrap().full,
        vb.valuation.as_ref().unwrap().option.as_ref().unwrap().full,
        1.0e-12
    ));
    assert_eq!(
        va.valuation
            .as_ref()
            .unwrap()
            .decision
            .as_ref()
            .unwrap()
            .selected
            .as_ref()
            .unwrap()
            .action,
        vb.valuation
            .as_ref()
            .unwrap()
            .decision
            .as_ref()
            .unwrap()
            .selected
            .as_ref()
            .unwrap()
            .action
    );

    let action = va
        .valuation
        .as_ref()
        .unwrap()
        .decision
        .as_ref()
        .unwrap()
        .selected
        .as_ref()
        .unwrap()
        .action
        .clone();
    a.choose(action.clone()).unwrap();
    b.choose(action).unwrap();
    a.advance(1).unwrap();
    b.advance(1).unwrap();
    let mid_a = a.value().unwrap();
    let mid_b = b.value().unwrap();
    assert!(mid_a.revealed.is_none());
    assert!(mid_b.revealed.is_none());
    assert!(close(
        mid_a
            .valuation
            .as_ref()
            .unwrap()
            .option
            .as_ref()
            .unwrap()
            .full,
        mid_b
            .valuation
            .as_ref()
            .unwrap()
            .option
            .as_ref()
            .unwrap()
            .full,
        1.0e-12
    ));

    a.advance(ship().substeps - 1).unwrap();
    b.advance(ship().substeps - 1).unwrap();
    let after_a = a.value().unwrap();
    let after_b = b.value().unwrap();
    assert_ne!(after_a.revealed, after_b.revealed);
    assert_ne!(after_a.market_node, after_b.market_node);
    let hub_a = after_a
        .valuation
        .as_ref()
        .unwrap()
        .decision
        .as_ref()
        .unwrap()
        .selected
        .as_ref()
        .unwrap()
        .action
        .next_location
        .clone();
    let hub_b = after_b
        .valuation
        .as_ref()
        .unwrap()
        .decision
        .as_ref()
        .unwrap()
        .selected
        .as_ref()
        .unwrap()
        .action
        .next_location
        .clone();
    assert_ne!(hub_a, hub_b);
}

#[test]
fn an_unavailable_choice_changes_nothing() {
    let mut voyage = Voyage::new(start(0)).unwrap();
    let before = voyage.value().unwrap();
    let action = Action {
        next_location: "nowhere".into(),
        handling: justin_core::Handling::engines_on_bog(),
    };
    assert!(voyage.choose(action).is_err());
    let after = voyage.snapshot().unwrap();
    assert_eq!(before, after);
}

#[test]
fn a_non_selected_choice_is_value_priced_as_the_alternative_shown() {
    let mut voyage = Voyage::new(start(0)).unwrap();
    let initial = voyage.value().unwrap();
    let decision = initial
        .valuation
        .as_ref()
        .unwrap()
        .decision
        .as_ref()
        .unwrap();
    let alternative = decision
        .alternatives
        .iter()
        .find(|alternative| {
            alternative.action.next_location == "junction"
                && alternative.action.handling
                    != decision.selected.as_ref().unwrap().action.handling
        })
        .expect("a different handling to the diversion point");
    voyage.choose(alternative.action.clone()).unwrap();
    let at_departure = voyage.value().unwrap();
    let option = at_departure
        .valuation
        .as_ref()
        .unwrap()
        .option
        .as_ref()
        .unwrap();
    assert!(close(option.full, alternative.value, 1.0e-9));
}

#[test]
fn boil_off_value_is_the_revalued_difference_from_restoring_lost_material() {
    let mut voyage = Voyage::new(start(0)).unwrap();
    let initial = voyage.value().unwrap();
    assert!(close(
        initial.valuation.as_ref().unwrap().boil_off.difference,
        0.0,
        1.0e-9
    ));
    let selected = initial
        .valuation
        .unwrap()
        .decision
        .unwrap()
        .selected
        .unwrap();
    voyage.choose(selected.action).unwrap();
    voyage.advance(1).unwrap();
    let valued = voyage.value().unwrap();
    let valuation = valued.valuation.as_ref().unwrap();
    let option = valuation.option.as_ref().unwrap();
    let boil_off = &valuation.boil_off;
    assert!(boil_off.restored_extra_moles > 0.0);
    assert!(close(boil_off.current_value, option.full, 1.0e-12));
    assert!(close(
        boil_off.difference,
        boil_off.restored_value - boil_off.current_value,
        1.0e-12
    ));
    assert!(boil_off.difference > 0.0);
}
