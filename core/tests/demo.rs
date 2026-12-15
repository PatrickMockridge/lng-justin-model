use justin_core::{Voyage, VoyagePhase, VoyageStart};

const DEMO: &str = include_str!("../../cases/demo.json");

fn start(seed: u64) -> VoyageStart {
    let mut start: VoyageStart = serde_json::from_str(DEMO).expect("the demo case parses");
    start.seed = seed;
    start
}

fn close(a: f64, b: f64, tolerance: f64) -> bool {
    (a - b).abs() <= tolerance * a.abs().max(b.abs()).max(1.0)
}

#[test]
fn the_reference_case_matches_its_recorded_results() {
    let mut voyage = Voyage::new(start(0)).unwrap();
    let initial = voyage.value().unwrap();
    let valuation = initial.valuation.as_ref().unwrap();
    let option = valuation.option.as_ref().unwrap();
    let decision = valuation.decision.as_ref().unwrap();
    let selected = decision.selected.as_ref().unwrap();

    assert!(close(option.full, 45_085_135.8, 1.0e-4));
    assert!(close(option.flexibility, 11_229_032.4, 1.0e-4));
    assert!(close(option.best_single_hub, 33_856_103.4, 1.0e-4));
    assert_eq!(selected.action.next_location, "junction");

    let initial_moles = initial.cargo_moles;
    let days = 3.0;
    voyage.choose(selected.action.clone()).unwrap();
    let at_junction = voyage.advance(start(0).ship.substeps).unwrap();
    assert_eq!(at_junction.phase, VoyagePhase::Decision);
    assert_eq!(at_junction.revealed.as_ref().unwrap().node, 1);
    assert_eq!(at_junction.revealed.as_ref().unwrap().branch, 0);

    let ledger = at_junction.ledger.as_ref().unwrap();
    assert!(close(ledger.initial_moles, initial_moles, 1.0e-12));
    assert!(close(ledger.final_moles, at_junction.cargo_moles, 1.0e-12));
    assert!(ledger.energy_residual_j().abs() < 1.0e-3 * ledger.heat_in_j);
    let boil_off_percent_per_day = ledger.bog_generated_moles / initial_moles / days * 100.0;
    assert!(
        (0.10..=0.12).contains(&boil_off_percent_per_day),
        "boil-off was {boil_off_percent_per_day:.4}%/day"
    );

    let at_junction_value = voyage.value().unwrap();
    let junction_decision = at_junction_value
        .valuation
        .as_ref()
        .unwrap()
        .decision
        .as_ref()
        .unwrap();
    assert_eq!(
        junction_decision
            .selected
            .as_ref()
            .unwrap()
            .action
            .next_location,
        "hub_a"
    );
    assert!(close(
        at_junction_value
            .valuation
            .as_ref()
            .unwrap()
            .option
            .as_ref()
            .unwrap()
            .flexibility,
        0.0,
        1.0e-6
    ));
}

#[test]
fn the_other_seed_reveals_the_other_branch_and_chooses_the_other_hub() {
    let mut voyage = Voyage::new(start(1)).unwrap();
    let initial = voyage.value().unwrap();
    let selected = initial
        .valuation
        .as_ref()
        .unwrap()
        .decision
        .as_ref()
        .unwrap()
        .selected
        .clone()
        .unwrap();
    voyage.choose(selected.action).unwrap();
    let at_junction = voyage.advance(start(1).ship.substeps).unwrap();
    assert_eq!(at_junction.phase, VoyagePhase::Decision);
    assert_eq!(at_junction.revealed.as_ref().unwrap().node, 2);
    assert_eq!(at_junction.revealed.as_ref().unwrap().branch, 1);

    let valued = voyage.value().unwrap();
    let decision = valued
        .valuation
        .as_ref()
        .unwrap()
        .decision
        .as_ref()
        .unwrap();
    assert_eq!(
        decision.selected.as_ref().unwrap().action.next_location,
        "hub_b"
    );
}

#[test]
fn zero_spread_commits_directly_and_has_no_flexibility_value() {
    let mut start = start(0);
    start.market_controls.spread_per_j = 0.0;
    let mut voyage = Voyage::new(start).unwrap();
    let valued = voyage.value().unwrap();
    let option = valued.valuation.as_ref().unwrap().option.as_ref().unwrap();
    let decision = valued
        .valuation
        .as_ref()
        .unwrap()
        .decision
        .as_ref()
        .unwrap();
    assert!(close(option.full, 33_856_103.4, 1.0e-4));
    assert!(close(option.flexibility, 0.0, 1.0e-6));
    assert_eq!(
        decision.selected.as_ref().unwrap().action.next_location,
        "hub_a"
    );
}
