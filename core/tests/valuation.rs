use std::collections::{BTreeMap, BTreeSet};

use justin_core::{
    Branch, Cargo, Conditions, LngThermo, Market, MarketNode, Network, Ship, decide_at,
    operate_segment, option_value,
};

fn thermo() -> LngThermo {
    LngThermo::new().unwrap()
}

fn cargo(thermo: &LngThermo) -> Cargo {
    Cargo::from_composition(thermo, [0.92, 0.05, 0.02, 0.01], 4.0e9, 120_000.0).unwrap()
}

fn ship() -> Ship {
    Ship {
        tank_ua_w_per_k: 500.0,
        propulsion_power_w: 15.0e6,
        substeps: 4,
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
    let mut edges = BTreeMap::new();
    edges.insert(
        "origin".to_owned(),
        vec!["junction".into(), "hub_a".into(), "hub_b".into()],
    );
    edges.insert("junction".to_owned(), vec!["hub_a".into(), "hub_b".into()]);
    Network::new(locations, hubs, edges).unwrap()
}

fn market() -> Market {
    let prices = |a: f64, b: f64| {
        BTreeMap::from([
            ("hub_a".to_owned(), a * 1.0e-9),
            ("hub_b".to_owned(), b * 1.0e-9),
        ])
    };
    Market {
        nodes: vec![
            MarketNode {
                prices_per_j: prices(8.0, 8.0),
                fuel_price_per_j: 10.0e-9,
                discount_factor: 0.99,
                branches: vec![
                    Branch {
                        to: 1,
                        probability: 0.5,
                    },
                    Branch {
                        to: 2,
                        probability: 0.5,
                    },
                ],
            },
            MarketNode {
                prices_per_j: prices(12.0, 6.0),
                fuel_price_per_j: 10.0e-9,
                discount_factor: 0.99,
                branches: Vec::new(),
            },
            MarketNode {
                prices_per_j: prices(6.0, 12.0),
                fuel_price_per_j: 10.0e-9,
                discount_factor: 0.99,
                branches: Vec::new(),
            },
        ],
        root: 0,
    }
}

#[test]
fn the_ship_sails_to_the_junction_and_then_chooses_the_better_hub() {
    let thermo = thermo();
    let cargo = cargo(&thermo);
    let net = network();
    let market = market();
    let decision = decide_at(
        &thermo,
        &cargo,
        "origin",
        0,
        &market,
        &net,
        &ship(),
        &conditions(),
    )
    .unwrap();

    let selected = decision.selected.expect("a selected voyage");
    println!(
        "root value={:.3} M, selected={} with handling {:?}",
        decision.value / 1.0e6,
        selected.action.next_location,
        selected.action.handling
    );
    assert_eq!(selected.action.next_location, "junction");

    let (at_junction, _) = operate_segment(
        &thermo,
        &cargo,
        &ship(),
        &conditions(),
        selected.action.handling,
    )
    .unwrap();

    let high = decide_at(
        &thermo,
        &at_junction,
        "junction",
        1,
        &market,
        &net,
        &ship(),
        &conditions(),
    )
    .unwrap();
    let low = decide_at(
        &thermo,
        &at_junction,
        "junction",
        2,
        &market,
        &net,
        &ship(),
        &conditions(),
    )
    .unwrap();

    assert_eq!(high.selected.unwrap().action.next_location, "hub_a");
    assert_eq!(low.selected.unwrap().action.next_location, "hub_b");
}

#[test]
fn destination_flexibility_is_the_gap_to_the_best_single_hub() {
    let thermo = thermo();
    let cargo = cargo(&thermo);
    let value = option_value(
        &thermo,
        &cargo,
        "origin",
        0,
        &market(),
        &network(),
        &ship(),
        &conditions(),
    )
    .unwrap();

    println!(
        "full={:.3} M, single={:.3} M, flexibility={:.3} M, by hub={:?}",
        value.full / 1.0e6,
        value.best_single_hub / 1.0e6,
        value.flexibility / 1.0e6,
        value
            .by_hub
            .iter()
            .map(|(k, v)| (k.as_str(), v / 1.0e6))
            .collect::<Vec<_>>()
    );

    assert!(value.full >= value.best_single_hub - 1.0e-6);
    assert!(value.flexibility > 0.0);
    assert_eq!(value.by_hub.len(), 2);
    assert!((value.by_hub["hub_a"] - value.by_hub["hub_b"]).abs() < 1.0);
}

fn fork_network() -> Network {
    let locations: BTreeSet<String> = ["origin", "choose_a", "choose_b", "hub_a", "hub_b"]
        .into_iter()
        .map(str::to_owned)
        .collect();
    let hubs: BTreeSet<String> = ["hub_a", "hub_b"].into_iter().map(str::to_owned).collect();
    let mut edges = BTreeMap::new();
    edges.insert(
        "origin".to_owned(),
        vec!["choose_a".into(), "choose_b".into()],
    );
    edges.insert("choose_a".to_owned(), vec!["hub_a".into()]);
    edges.insert("choose_b".to_owned(), vec!["hub_b".into()]);
    Network::new(locations, hubs, edges).unwrap()
}

fn fork_market(branches: Vec<Branch>) -> Market {
    let prices = |a: f64, b: f64| {
        BTreeMap::from([
            ("hub_a".to_owned(), a * 1.0e-9),
            ("hub_b".to_owned(), b * 1.0e-9),
        ])
    };
    Market {
        nodes: vec![
            MarketNode {
                prices_per_j: prices(8.0, 8.0),
                fuel_price_per_j: 10.0e-9,
                discount_factor: 1.0,
                branches,
            },
            MarketNode {
                prices_per_j: prices(12.0, 6.0),
                fuel_price_per_j: 10.0e-9,
                discount_factor: 1.0,
                branches: Vec::new(),
            },
            MarketNode {
                prices_per_j: prices(6.0, 12.0),
                fuel_price_per_j: 10.0e-9,
                discount_factor: 1.0,
                branches: Vec::new(),
            },
        ],
        root: 0,
    }
}

#[test]
fn a_decision_does_not_use_the_branch_that_will_be_revealed_after_it() {
    use justin_core::value_of_cargo;

    let thermo = thermo();
    let cargo = cargo(&thermo);
    let net = fork_network();
    let ship = Ship {
        tank_ua_w_per_k: 500.0,
        propulsion_power_w: 15.0e6,
        substeps: 4,
        reliquefaction_capacity_mol_per_s: 0.0,
        reliquefaction_work_j_per_mol: 0.0,
        reliquefaction_efficiency: 0.0,
    };
    let conditions = conditions();

    let uncertain = fork_market(vec![
        Branch {
            to: 1,
            probability: 0.5,
        },
        Branch {
            to: 2,
            probability: 0.5,
        },
    ]);
    let known_high_a = fork_market(vec![Branch {
        to: 1,
        probability: 1.0,
    }]);
    let known_high_b = fork_market(vec![Branch {
        to: 2,
        probability: 1.0,
    }]);

    let actual = value_of_cargo(
        &thermo,
        &cargo,
        "origin",
        0,
        &uncertain,
        &net,
        &ship,
        &conditions,
    )
    .unwrap();
    let if_known_a = value_of_cargo(
        &thermo,
        &cargo,
        "origin",
        0,
        &known_high_a,
        &net,
        &ship,
        &conditions,
    )
    .unwrap();
    let if_known_b = value_of_cargo(
        &thermo,
        &cargo,
        "origin",
        0,
        &known_high_b,
        &net,
        &ship,
        &conditions,
    )
    .unwrap();
    let with_hindsight = 0.5 * if_known_a + 0.5 * if_known_b;

    println!(
        "without hindsight={:.3} M, with hindsight={:.3} M",
        actual / 1.0e6,
        with_hindsight / 1.0e6
    );
    assert!(actual < with_hindsight - 1.0e5);
}

#[test]
fn more_boil_off_with_no_use_for_it_lowers_cargo_value() {
    use justin_core::value_of_cargo;

    let thermo = thermo();
    let cargo = cargo(&thermo);
    let locations: BTreeSet<String> = ["origin", "hub_a"].into_iter().map(str::to_owned).collect();
    let hubs: BTreeSet<String> = ["hub_a"].into_iter().map(str::to_owned).collect();
    let mut edges = BTreeMap::new();
    edges.insert("origin".to_owned(), vec!["hub_a".into()]);
    let net = Network::new(locations, hubs, edges).unwrap();

    let prices = BTreeMap::from([("hub_a".to_owned(), 10.0e-9)]);
    let market = Market {
        nodes: vec![MarketNode {
            prices_per_j: prices,
            fuel_price_per_j: 0.0,
            discount_factor: 1.0,
            branches: Vec::new(),
        }],
        root: 0,
    };

    let value_at = |ua: f64| {
        let ship = Ship {
            tank_ua_w_per_k: ua,
            propulsion_power_w: 0.0,
            substeps: 4,
            reliquefaction_capacity_mol_per_s: 0.0,
            reliquefaction_work_j_per_mol: 0.0,
            reliquefaction_efficiency: 0.0,
        };
        value_of_cargo(
            &thermo,
            &cargo,
            "origin",
            0,
            &market,
            &net,
            &ship,
            &conditions(),
        )
        .unwrap()
    };

    let colder = value_at(400.0);
    let warmer = value_at(700.0);
    println!(
        "UA 400 value={:.3} M, UA 700 value={:.3} M",
        colder / 1.0e6,
        warmer / 1.0e6
    );
    assert!(warmer < colder);
}

#[test]
fn the_marginal_value_of_boil_off_is_the_value_of_the_vapour_it_removes() {
    use justin_core::{marginal_bog_value, value_of_cargo};

    let thermo = thermo();
    let cargo = cargo(&thermo);
    let pressure = cargo.pressure_pa();
    let vapour = thermo
        .bog_composition(pressure, &cargo.composition())
        .unwrap();
    let sum: f64 = vapour.iter().sum();
    let vapour = vapour.map(|value| value / sum);

    let locations: BTreeSet<String> = ["hub_a"].into_iter().map(str::to_owned).collect();
    let hubs = locations.clone();
    let net = Network::new(locations, hubs, BTreeMap::new()).unwrap();
    let price = 10.0e-9;
    let market = Market {
        nodes: vec![MarketNode {
            prices_per_j: BTreeMap::from([("hub_a".to_owned(), price)]),
            fuel_price_per_j: 0.0,
            discount_factor: 1.0,
            branches: Vec::new(),
        }],
        root: 0,
    };
    let ship = Ship {
        tank_ua_w_per_k: 0.0,
        propulsion_power_w: 0.0,
        substeps: 1,
        reliquefaction_capacity_mol_per_s: 0.0,
        reliquefaction_work_j_per_mol: 0.0,
        reliquefaction_efficiency: 0.0,
    };

    let actual = marginal_bog_value(
        &thermo,
        &cargo,
        "hub_a",
        0,
        &market,
        &net,
        &ship,
        &conditions(),
    )
    .unwrap();
    let expected = price
        * thermo
            .molar_calorific_value(&vapour, justin_core::EnergyBasis::Gross)
            .unwrap();

    println!("marginal={actual:e}, expected={expected:e} money/mol");
    assert!((actual - expected).abs() / expected < 1.0e-8);

    // At a hub the direct sale value must move by the same amount.
    let base = value_of_cargo(
        &thermo,
        &cargo,
        "hub_a",
        0,
        &market,
        &net,
        &ship,
        &conditions(),
    )
    .unwrap();
    let delta = 1000.0;
    let plus_moles = std::array::from_fn(|i| cargo.component_moles()[i] + delta * vapour[i]);
    let plus = Cargo::saturated_liquid(&thermo, plus_moles, pressure).unwrap();
    let plus_value = value_of_cargo(
        &thermo,
        &plus,
        "hub_a",
        0,
        &market,
        &net,
        &ship,
        &conditions(),
    )
    .unwrap();
    assert!((((plus_value - base) / delta) - actual).abs() / actual < 1.0e-4);
}
